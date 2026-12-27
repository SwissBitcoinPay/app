import { router, useGlobalSearchParams, usePathname, useRouter } from "expo-router";
import { CommonActions, StackActions } from "expo-router/react-navigation";
import { TabSlot, useTabsWithTriggers, type TabsSlotRenderOptions } from "expo-router/ui";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking, Platform, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming
} from "react-native-reanimated";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { NAV_EASING } from "@/components/ui/easing";
import { CARD_ADDING_PATH, CARDS_PATH } from "@/config/card";
import { addCardRequestOf } from "@/features/card/add-card-href";
import { useAppLockCovered } from "@/features/app-lock/AppLock";
import {
  FeaturePreviewsProvider,
  PreviewHost,
  useFeaturePreviews
} from "@/features/feature-previews/PreviewHost";
import { PreviewBlock } from "@/features/feature-previews/PreviewPhone";
import { NotificationsOffer } from "@/features/notification-offer/NotificationsOffer";
import {
  useNotificationArea,
  useOptionalNotifications
} from "@/features/notifications/NotificationsProvider";
import { CardValidationFrame } from "@/features/payment-link/CardValidationBanner";
import { RecoveryCheckFrame } from "@/features/recovery-check/RecoveryCheckBanner";
import { AutoSaleHost } from "@/features/sell/AutoSale";
import { useWhatsNewOnArrival } from "@/features/release-notes/useWhatsNewOnArrival";
import { WhatsNewSheet } from "@/features/release-notes/WhatsNewSheet";
import { ProfilesPanel } from "@/features/profiles/ProfilesPanel";
import { useCardOrganizer } from "@/features/profiles/CardOrganizer";
import { useProfilesHint } from "@/features/profiles/hint";
import { HINT_GAP, HintBubble } from "@/features/profiles/HintBubble";
import { ProfilesOpenerContext } from "@/features/profiles/opener";
import { subscribeReminderTaps } from "@/features/recovery-check/reminders";
import { useRecoveryReminders } from "@/features/recovery-check/useRecoveryReminders";
import { idleMs, reportActivity } from "@/lib/activity";
import { legacyCardLinkNumber, printedScanOf } from "@/lib/card/legacy-link";
import { addCardFrom } from "@/features/profiles/add";
import { RelaunchRefusedError } from "@/features/profiles/guards";
import { logFailure } from "@/lib/log/log";
import { launchedByRelaunch } from "@/lib/profiles/registry";
import type { AccountProfile } from "@/lib/terminal/model";
import { HEADER_HEIGHT } from "@/features/terminal/PosFrame";
import { gutter, makeStyles, motion } from "@/theme";

import { AUTO_LOCK_AFTER_MS, useAutoLock } from "./auto-lock";
import { DockAreaProvider, ShellMain } from "./dock-area";
import {
  CARD_HOLDER_DESTINATIONS,
  DESTINATIONS,
  DESTINATION_HREFS,
  MEMBER_DESTINATIONS,
  destinationOf,
  destinationsOf,
  homeOf,
  isFullScreenRoute,
  isMobileEdgeToEdgeRoute,
  isMobileFullScreenRoute,
  opensInTillMode,
  type Destination,
  type ShellKind
} from "./destinations";
import { HeaderNavigationContext } from "./header-navigation";
import { endLaunchUnlock, launchUnlockPending } from "./launch-unlock";
import { accountUnlocked, lockTerminal, useUnlock, useUnlocked } from "./lock";
import { MemberNavigation } from "./MemberNavigation";
import { MobileNavigation } from "./MobileNavigation";
import {
  Sidebar,
  SIDEBAR_BOTTOM,
  SIDEBAR_CARD_HEIGHT,
  SIDEBAR_CARD_MARK,
  SIDEBAR_INSET,
  SIDEBAR_WIDTH
} from "./Sidebar";
import { ShellUnlockContext } from "./unlock-context";

/** One tab per destination: each keeps its screen (the keypad's amount) while another shows. */
function triggersOf(destinations: readonly Destination[]) {
  return destinations.map((name) => ({
    type: "internal" as const,
    name,
    href: DESTINATION_HREFS[name]
  }));
}

const TRIGGERS = triggersOf(DESTINATIONS);
const MEMBER_TRIGGERS = triggersOf(MEMBER_DESTINATIONS);
const CARD_HOLDER_TRIGGERS = triggersOf(CARD_HOLDER_DESTINATIONS);

/** The link the app was opened with was taken already: a shell mounted again asks nothing. */
let launchLinkTaken = false;

/** Forgets the link the app was opened with was taken (tests: a new app each time). */
export function forgetLaunchLink(): void {
  launchLinkTaken = false;
}

/**
 * The paths of the codes a computer shows for the phone ("Add a card", AddCardDialog.tsx;
 * "Cards", OnPhoneSteps.tsx): their links ask the passkey at once in till mode, as the link
 * printed on a v2 card does (`https://sbpc.ch/<number>`, legacy-link.ts: "Cards" on that card),
 * a code too, on the card in its holder's hand. Any other link to a
 * destination locked then (a web page, another app, a checkout's return address) leads to the till,
 * nothing asked without a press in the app.
 */
const CODE_PATHS: readonly string[] = [CARDS_PATH, CARD_ADDING_PATH];

/**
 * The destination the link of a code leads to (CODE_PATHS, or a v2 card's printed link); null for
 * another or none.
 */
function codeDestination(url: string): Destination | null {
  if (legacyCardLinkNumber(url) !== null) return "cards";
  try {
    const { pathname } = new URL(url);
    return CODE_PATHS.includes(pathname) ? destinationOf(pathname) : null;
  } catch {
    return null;
  }
}

/**
 * Which request "Cards"' address makes (add-card-href.ts, a v2 card's printed link), each told
 * apart from the others; null for none. Untrusted: checked as "Cards" checks them.
 */
function requestKeyOf(
  add: string | string[] | undefined,
  printed: string | string[] | undefined,
  scan: string | string[] | undefined
): string | null {
  const request = addCardRequestOf(add);
  if (request !== null) return `add:${request}`;
  const link = printedScanOf(printed, scan);
  return link ? `printed:${link.number}:${link.scan}` : null;
}

const NONE_OPENED: ReadonlySet<string> = new Set();

/** What the side bar and the dock need from the app. */
export type NavigationProps = {
  /** A point of sale's navigation, a card's profile's, or a card holder's ("Cards", "Settings"). */
  kind: ShellKind;
  /** The destination shown, null on a route outside the navigation. */
  current: Destination | null;
  unlocked: boolean;
  unlocking: boolean;
  /** Web: the SDK is still loading, the unlock buttons wait for it (a spinner, no tap). */
  preparing: boolean;
  /**
   * The point of sale's invoice is the screen shown: the dock hides, and "Charge" shows no
   * dot of its invoice (only seen from another screen).
   */
  invoiceShown: boolean;
  /** A screen over the whole window (isFullScreenRoute): the dock hides, as for the invoice. */
  fullScreen: boolean;
  navigate: (destination: Destination) => void;
  /**
   * The system passkey prompt, directly. Once it opened the account, `destination` shows (the
   * side bar's locked row chosen); with none (the till's padlock), the screen shown stays.
   */
  unlock: (destination: Destination | null) => void;
  /** "Switch to till mode" ("Lock the app" on a card holder's device). */
  lock: () => void;
  /**
   * The profiles' list open (src/features/profiles/ProfilesPanel.tsx): above the dock on a phone
   * (from the window's bottom on a card's), beside the side bar on a computer. One for the shell: a
   * phone's "Settings" opens it too (ProfilesOpenerContext).
   */
  profilesOpen: boolean;
  /** Opens the profiles' list ("Settings", the chip, the side bar's block), or closes it. */
  onProfiles: (open: boolean) => void;
  /**
   * The navigation is calm enough for the hint "Your cards are here" (src/features/profiles/hint.ts):
   * nothing over it ("What's new", "Stay informed", the app's lock, the profiles' list), the
   * navigation shown (no invoice, no screen of the whole window).
   */
  hintAllowed: boolean;
};

/**
 * The navigation around the app's screens: the side bar on desktop, the
 * floating dock on a point of sale's phone; the profiles' list (src/features/profiles/) from the
 * side bar's block, or from "Settings" on a phone. Till mode first:
 * only the point of sale renders until the passkey opened this device's account (lock.ts), and
 * "Settings" as a reduced version (TILL_MODE_DESTINATIONS); again after a while without activity
 * (auto-lock.tsx). A card's profile (`kind` "card") and a card holder's device (CardHolderProfile)
 * have the card's page and "Settings", led to from each other's header on a phone (no dock:
 * header-navigation.tsx); the auto-lock locks them again. Locked, the card's page asks the passkey
 * (LockedCards.tsx), at once as the phone's app opens (launch-unlock.ts), and "Settings" shows
 * reduced; a link to another destination leads to the card's page.
 */
export function AppShell({ profile, kind }: { profile: AccountProfile; kind: ShellKind }) {
  // Left out of the React Compiler: `NavigationContent` (useTabsWithTriggers) hands the tabs'
  // state to `TabSlot`, and must be rendered again at every render of this component. Memoized,
  // its element stayed the same when nothing else in it changed (desktop, a screen pushed within
  // a tab: /pos → /pos/charge), and the screen shown never changed.
  "use no memo";
  const styles = useStyles();
  const desktop = useIsDesktop();
  const pathname = usePathname();
  const home = homeOf(kind);
  // A destination of another kind of device (a link, the browser's history) renders nothing while
  // it leads home (below): a card holder's device has no point of sale.
  const shown = destinationOf(pathname);
  const away = shown !== null && !destinationsOf(kind).includes(shown);
  const current = away ? null : shown;
  const unlocked = useUnlocked(profile.walletId);
  // The check of the 12 words told by the phone too, the app closed
  // (src/features/recovery-check/reminders.ts).
  useRecoveryReminders(unlocked);
  // The destinations shown since the last unlock (renderScreen): adjusted while rendering.
  const [opened, setOpened] = useState(NONE_OPENED);
  if (!unlocked) {
    if (opened.size > 0) setOpened(NONE_OPENED);
  } else if (current !== null && !opened.has(current)) {
    setOpened(new Set([...opened, current]));
  }
  const { unlock, unlocking, preparing } = useUnlock(profile);
  // The app's own lock, over everything (app-lock/): a code's link waits until it is lifted.
  const covered = useAppLockCovered();
  const fullScreen = isFullScreenRoute(pathname) || (!desktop && isMobileFullScreenRoute(pathname));
  // Desktop: the notifications centre on the content, beside the side bar.
  useNotificationArea(desktop && !fullScreen ? SIDEBAR_WIDTH : 0);
  const { NavigationContent, navigation } = useTabsWithTriggers({
    triggers: kind === "cardHolder" ? CARD_HOLDER_TRIGGERS : TRIGGERS,
    backBehavior: "history"
  });
  // Another destination: its tab as it was left (the point of sale's invoice included). Not
  // `router.navigate` nor `router.replace`: they open the tab's first screen on top of it, a second
  // keypad over the invoice, which stayed mounted below (its checks running, its sale's next
  // invoice requested).
  const show = (destination: Destination) => navigation.jumpTo(destination);

  // The destination to show once the passkey opened the account: the locked row chosen last while
  // it was asked. A destination chosen meanwhile ("Charge") drops it,
  // and so do a lock and leaving the app: no navigation from a shell no longer shown.
  const asked = useRef<Destination | null>(null);
  useEffect(
    () => () => {
      asked.current = null;
    },
    []
  );

  // Till mode: a locked destination (a link, the browser's history, a lock) leads to the till.
  // `usePathname` follows the navigation a render late: after a lock from another destination,
  // this runs once the till is shown already, where a `replace` would drop its invoice.
  const lockedAway = !unlocked && current !== null && !opensInTillMode(current, kind);
  useEffect(() => {
    if (lockedAway) navigation.jumpTo(home);
  }, [lockedAway, navigation, home]);
  // Not a destination of this device: home, in place of it (no tab of this navigation has it). By
  // this tree's router, not the global one: Expo Router 58's is unavailable until the first render
  // has finished, which a link opened at launch is part of.
  const treeRouter = useRouter();
  useEffect(() => {
    if (away) treeRouter.replace(DESTINATION_HREFS[home]);
  }, [away, home, treeRouter]);

  // "Settings" back to its first screen at once, before the account closes: what it opened on top
  // is guarded by the lock (Stack.Protected, its layout). Since Expo Router 58, a guarded screen
  // stays in its stack's history and, a render after the lock, redirects to that first screen:
  // "Settings" would show again instead of the till.
  const closeSettingsOnTop = () => {
    const settings = navigation.getState().routes.find((route) => route.name === "settings");
    const stack = settings?.state;
    if (stack?.key !== undefined && (stack.index ?? 0) > 0) {
      navigation.dispatchSync({ ...StackActions.popToTop(), target: stack.key });
    }
  };

  // Back to till mode: "Switch to till mode" (`lock`), or the auto-lock after a while without
  // activity (`idle`, told so in the journal: lockTerminal). Locked already, nothing to do: the
  // auto-lock, run a moment after a code's link locked for it (below), leaves the destination its
  // passkey is asked for.
  const lockNow = (idle: boolean) => {
    if (!accountUnlocked(profile.walletId)) return;
    asked.current = null;
    closeSettingsOnTop();
    lockTerminal({ idle }).catch((error: unknown) => {
      logFailure("Disconnecting the wallet failed", error);
    });
    if (current !== home) show(home);
  };
  const lock = () => lockNow(false);
  useAutoLock(unlocked, () => lockNow(true), kind !== "merchant");

  // A request of "Cards"' address in the app with the account closed (below), waiting for the
  // passkey's outcome; and the unlocks asked and not ended yet (`unlock` ends a second one at once,
  // false, while the first one's prompt is open).
  const requestWaiting = useRef(false);
  const unlocksRunning = useRef(0);

  // "Cards" back to its first screen, without what its address asked: its tab's state goes (the
  // screen is not mounted: nothing of it renders in till mode).
  const dropCardsRequest = () => {
    const state = navigation.getState();
    navigation.dispatch(
      CommonActions.reset({
        ...state,
        routes: state.routes.map((route) =>
          route.name === "cards" ? { key: route.key, name: route.name } : route
        )
      })
    );
  };

  // The system passkey prompt; once it opened the account, `destination` shows (null: the screen
  // shown stays). Another asked while the prompt is open: the last wins. Resolves with whether it
  // opened the account.
  const unlockTo = (destination: Destination | null): Promise<boolean> => {
    asked.current = destination;
    unlocksRunning.current += 1;
    return unlock().then((opened) => {
      unlocksRunning.current -= 1;
      const next = asked.current;
      if (opened && next !== null) {
        asked.current = null;
        // The account is open already (session.ts tells it before `openAccount` resolves): the
        // destination renders, and the till's redirect (`lockedAway`) does not send it back.
        show(next);
        // "Cards" takes the request of its address once shown (CardsScreen.tsx).
        if (next === "cards") requestWaiting.current = false;
      }
      // Refused, or another destination chosen meanwhile: the request goes, so that "Cards"
      // opens nothing by itself when shown later (another unlock, a card's profile).
      if (requestWaiting.current && unlocksRunning.current === 0) {
        requestWaiting.current = false;
        dropCardsRequest();
      }
      return opened;
    });
  };

  // A card holder's phone asks the passkey as the app opens, without a press (launch-unlock.ts),
  // once it is in front (the system's prompt needs it); such a device has no lock of the app's own
  // (AppLock.tsx). Refused, "Cards" stays locked, asked again at a press only. Not on the web
  // (never called there, below): browsers ask no passkey without a press.
  const takeLaunch = useRef<() => void>(() => undefined);
  useEffect(() => {
    takeLaunch.current = () => {
      if (!launchUnlockPending() || AppState.currentState !== "active") return;
      endLaunchUnlock();
      if (kind === "merchant" || accountUnlocked(profile.walletId)) return;
      // A code's link asked already keeps its destination (the last wins otherwise).
      unlockTo(asked.current);
    };
  });

  // The link of a computer's code (CODE_PATHS), the app opened with it or getting it, taken once the
  // app is in front (a system prompt needs it; the link comes before). The
  // account closed, or about to be (the auto-lock due: it locks first, as the auto-lock would), the
  // till shows (lockedAway) and the passkey is asked at once, as that destination's row asks it; it
  // shows once the account is open, the screen the link named in it. Refused: the till stays. The
  // account open, the router shows that screen, and the scan counts as activity. Phones and tablets
  // only: on the web, the page's own address, and browsers ask no passkey without a press.
  const linked = useRef<Destination | null>(null);
  const takeLink = useRef<() => void>(() => undefined);
  useEffect(() => {
    takeLink.current = () => {
      const destination = linked.current;
      // Under the app's lock (app-lock/), the passkey would meet the system's biometric prompt:
      // taken once it is lifted (below).
      if (destination === null || AppState.currentState !== "active" || covered) return;
      linked.current = null;
      if (accountUnlocked(profile.walletId)) {
        if (idleMs() < AUTO_LOCK_AFTER_MS) {
          reportActivity();
          return;
        }
        lockNow(true);
      }
      unlockTo(destination);
    };
  });
  useEffect(() => {
    if (!covered) takeLink.current();
  }, [covered]);

  // "Add a card" asked in the app ("Add a profile", or the launch in the account's profile it
  // reloaded in: addCardHref), or the card of a v2 card's printed link (that launch too:
  // printedCardHref), while the account is closed: the till shows (lockedAway), and the passkey is
  // asked at once, as for a code's link (above), then "Cards" takes the request. Refused: the till
  // stays, the request dropped (unlockTo). Phones and tablets only: browsers ask no passkey without
  // a press, and "Add a profile" opens its dialog over itself there.
  const params = useGlobalSearchParams<{
    add?: string | string[];
    printed?: string | string[];
    scan?: string | string[];
  }>();
  const cardsRequest =
    Platform.OS !== "web" && lockedAway && current === "cards"
      ? requestKeyOf(params.add, params.printed, params.scan)
      : null;
  const requestTaken = useRef<string | null>(null);
  useEffect(() => {
    if (cardsRequest === null || requestTaken.current === cardsRequest) return;
    requestTaken.current = cardsRequest;
    requestWaiting.current = true;
    linked.current = "cards";
    takeLink.current();
  }, [cardsRequest]);

  // A notification of the check of the 12 words tapped: "Check your 12 words" once the account is
  // open, the passkey asked at once as a code's link asks it
  // (above: "Settings", then the check over it). Refused, it waits for the next unlock of this
  // run: the owner tapped it.
  const checkTapped = useRef(false);
  const [checkTaps, setCheckTaps] = useState(0);
  useEffect(
    () =>
      subscribeReminderTaps(() => {
        checkTapped.current = true;
        setCheckTaps((taps) => taps + 1);
        linked.current = "settings";
        takeLink.current();
      }),
    []
  );
  useEffect(() => {
    if (!unlocked || !checkTapped.current) return;
    checkTapped.current = false;
    treeRouter.push("/settings/recovery-check");
  }, [unlocked, checkTaps, treeRouter]);

  useEffect(() => {
    if (Platform.OS === "web") return;
    takeLaunch.current();
    // The last link wins: another one (a payment link, a page) drops a code's still waiting.
    const received = (url: string | null | undefined) => {
      if (!url) return;
      linked.current = codeDestination(url);
      takeLink.current();
    };
    // The link the app's process was opened with: a reload of the app's own (relaunch.ts) hands
    // it over again, already taken by the run before.
    if (!launchLinkTaken && !launchedByRelaunch()) {
      launchLinkTaken = true;
      Linking.getInitialURL().then(received, (error: unknown) =>
        logFailure("Reading the app's link failed", error)
      );
    }
    const links = Linking.addEventListener("url", ({ url }) => received(url));
    const states = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        takeLaunch.current();
        takeLink.current();
      } else if (state === "background") {
        // Left before it was in front: no longer its launch.
        endLaunchUnlock();
      }
    });
    return () => {
      links.remove();
      states.remove();
    };
  }, []);

  const invoiceShown = pathname.startsWith("/pos/charge");
  // "What's new" by itself, once per device, as a merchant's device reaches the point of sale's
  // keypad, in till mode too: never over an invoice, under the app's lock, nor over "Stay
  // informed", which waits for it in turn (useWhatsNewOnArrival.ts). Never a card holder's.
  const [offerShown, setOfferShown] = useState(false);
  const whatsNew = useWhatsNewOnArrival(
    kind === "merchant" && pathname === DESTINATION_HREFS.pos && !covered && !offerShown
  );
  // The profiles' list, above the dock (a phone) or beside the side bar (a computer).
  const [profilesAsked, setProfilesAsked] = useState(false);
  // Hidden (a screen of the whole window, an invoice): closed, not opened again.
  if (profilesAsked && (fullScreen || invoiceShown)) setProfilesAsked(false);
  const profilesOpen = profilesAsked && !fullScreen && !invoiceShown;
  const opener = useMemo(
    () => ({ open: () => setProfilesAsked(true), shown: profilesOpen }),
    [profilesOpen]
  );
  // The feature previews stay over a screen of the whole window ("Try it" opens one): they keep
  // their place from one screen to the next.
  const previewsCalm =
    !whatsNew.visible &&
    !whatsNew.holding &&
    !offerShown &&
    !covered &&
    !invoiceShown &&
    !profilesOpen;
  const hintAllowed = previewsCalm && !fullScreen;
  const props: NavigationProps = {
    kind,
    current,
    unlocked,
    unlocking,
    preparing,
    invoiceShown,
    fullScreen,
    profilesOpen,
    onProfiles: setProfilesAsked,
    hintAllowed,
    navigate: (destination) => {
      asked.current = null;
      if (destination !== current) show(destination);
      // The destination shown, from a screen further in (the invoice of the point of sale): back
      // to its first one, as its own back button would. `navigate` would push another on top.
      else if (pathname !== DESTINATION_HREFS[destination])
        router.dismissTo(DESTINATION_HREFS[destination]);
    },
    // Another row clicked while the passkey is asked (its prompt already open): the last wins.
    unlock: unlockTo,
    lock
  };

  // A point of sale's phone has its dock; a card's, none: the headers lead from one destination to
  // the other (header-navigation.tsx), its profiles' list opens from "Settings". The contexts'
  // values stay the same (the latest functions behind them): new ones at each of this shell's
  // renders would render every screen reading them again.
  const docked = !desktop && kind === "merchant";
  const latest = useRef({ navigate: props.navigate, unlock: unlockTo });
  useEffect(() => {
    latest.current = { navigate: props.navigate, unlock: unlockTo };
  });
  const [headerNavigate] = useState(
    () => (destination: Destination) => latest.current.navigate(destination)
  );
  const shellUnlock = useMemo(
    () => ({
      unlock: (destination: Destination | null) => latest.current.unlock(destination),
      unlocking,
      preparing
    }),
    [unlocking, preparing]
  );
  const slot = away ? null : (
    <TabSlot
      style={styles.slot}
      // The screens are plain views (ScreenTransition), not react-native-screens' Screen.
      detachInactiveScreens={false}
      renderFn={(descriptor, options) =>
        renderScreen(descriptor.route.name, descriptor.render(), options, unlocked, kind, opened)
      }
    />
  );

  return (
    <NavigationContent>
      <ProfilesOpenerContext.Provider value={opener}>
        <ShellUnlockContext.Provider value={shellUnlock}>
          {/* One tree for both layouts: the screens keep their place when the window crosses the
          desktop width (resized, a tablet turned), so they are never mounted again (an invoice
          shown would be requested anew, and a payment of the first one never seen). */}
          {/* The previews of the new features (src/features/feature-previews/), once the
          navigation is calm: a merchant's in till mode too ("Try it" asks the passkey first), a
          card holder's unlocked only. */}
          <FeaturePreviewsProvider
            audience={kind === "merchant" ? "owner" : "cardHolder"}
            allowed={kind === "merchant" || unlocked}
            calm={previewsCalm}
            unlock={kind === "merchant" && !unlocked ? () => unlockTo(null) : null}
          >
            {/* Mobile: the dock floats over the bottom of the screens (dock-area.tsx). */}
            <DockAreaProvider docked={docked} hidden={invoiceShown || fullScreen}>
              <View style={desktop ? styles.desktop : styles.mobile}>
                {desktop && !fullScreen ? <Sidebar {...props} /> : null}
                <HeaderNavigationContext.Provider
                  value={!desktop && kind !== "merchant" ? headerNavigate : null}
                >
                  <ShellMain
                    style={styles.main}
                    toWindowEdge={!desktop && isMobileEdgeToEdgeRoute(pathname)}
                  >
                    {/* The check of the 12 words due: its banner over
                    every screen, the app unlocked only (never in till mode), not over the check's
                    own screens. */}
                    <RecoveryCheckFrame
                      shown={unlocked && !pathname.startsWith("/settings/recovery")}
                      onCheck={() => treeRouter.push("/settings/recovery-check")}
                    >
                      {/* A card payment of a payment link to validate, in till mode only. */}
                      <CardValidationFrame
                        locked={!unlocked}
                        unlocking={unlocking || preparing}
                        onUnlock={() => void unlockTo(null)}
                      >
                        {slot}
                      </CardValidationFrame>
                    </RecoveryCheckFrame>
                  </ShellMain>
                </HeaderNavigationContext.Provider>
                {docked ? <MobileNavigation {...props} /> : null}
                {!desktop && kind !== "merchant" ? (
                  <>
                    <SheetProfiles open={profilesOpen} onClose={() => setProfilesAsked(false)} />
                    <HeaderHint
                      allowed={hintAllowed && current === "cards"}
                      onOpen={() => setProfilesAsked(true)}
                    />
                  </>
                ) : null}
                {desktop ? (
                  <SidebarProfiles open={profilesOpen} onClose={() => setProfilesAsked(false)} />
                ) : null}
                {desktop && !fullScreen ? (
                  <SidebarHint allowed={hintAllowed} onOpen={() => setProfilesAsked(true)} />
                ) : null}
                <PreviewHost />
              </View>
            </DockAreaProvider>
          </FeaturePreviewsProvider>
          {/* "Stay informed", once the app is set up: the apps
            only, unlocked, never in till mode, before a customer, nor under the app's lock, nor
            while "What's new" opens by itself. */}
          <NotificationsOffer
            open={Platform.OS !== "web" && unlocked && !covered && !whatsNew.holding}
            onShownChange={setOfferShown}
          />
          {/* The split's sale made by itself: its message, and its question while unlocked. */}
          {kind === "merchant" ? <AutoSaleHost calm={unlocked && previewsCalm} /> : null}
          <WhatsNewSheet
            visible={whatsNew.visible}
            onClose={whatsNew.close}
            fresh={whatsNew.fresh}
          />
        </ShellUnlockContext.Provider>
      </ProfilesOpenerContext.Provider>
    </NavigationContent>
  );
}

/**
 * An employee's device (minimal navigation): "Charge", "My activity" and "Settings"
 * (MEMBER_DESTINATIONS), never locked: the device holds no passkey of the account, nor anything of
 * its wallet. The side bar on desktop, its own dock on mobile (MemberNavigation), neither over a
 * screen of the whole window (isFullScreenRoute). The same tabs as the owner's: each screen stays
 * mounted.
 */
export function MemberAppShell() {
  // As AppShell: left out of the React Compiler for `NavigationContent`.
  "use no memo";
  const styles = useStyles();
  const desktop = useIsDesktop();
  const pathname = usePathname();
  // Only this shell's destinations: an owner's one (a link, the browser's history) renders nothing
  // while MemberShell leads it to the point of sale (the side bar has no row for it).
  const shown = destinationOf(pathname);
  const away = shown !== null && !MEMBER_DESTINATIONS.includes(shown);
  const current = away ? null : shown;
  const fullScreen = isFullScreenRoute(pathname);
  useCardLinksElsewhere(shown === "cards" ? pathname : null);
  useNotificationArea(desktop && !fullScreen ? SIDEBAR_WIDTH : 0);
  const { NavigationContent, navigation } = useTabsWithTriggers({
    triggers: MEMBER_TRIGGERS,
    backBehavior: "history"
  });
  const invoiceShown = pathname.startsWith("/pos/charge");
  // The profiles' list, as the owner's shell's.
  const [profilesAsked, setProfilesAsked] = useState(false);
  if (profilesAsked && (fullScreen || invoiceShown)) setProfilesAsked(false);
  const profilesOpen = profilesAsked && !fullScreen && !invoiceShown;
  const opener = useMemo(
    () => ({ open: () => setProfilesAsked(true), shown: profilesOpen }),
    [profilesOpen]
  );
  const hintAllowed = !invoiceShown && !fullScreen && !profilesOpen;
  const props: NavigationProps = {
    kind: "merchant",
    current,
    unlocked: true,
    unlocking: false,
    preparing: false,
    invoiceShown,
    fullScreen,
    profilesOpen,
    onProfiles: setProfilesAsked,
    hintAllowed,
    navigate: (destination) => {
      if (destination !== current) navigation.jumpTo(destination);
      else if (pathname !== DESTINATION_HREFS[destination])
        router.dismissTo(DESTINATION_HREFS[destination]);
    },
    unlock: () => undefined,
    lock: () => undefined
  };
  return (
    <NavigationContent>
      <ProfilesOpenerContext.Provider value={opener}>
        <DockAreaProvider docked={!desktop} hidden={invoiceShown || fullScreen}>
          <View style={desktop ? styles.desktop : styles.mobile}>
            {desktop && !fullScreen ? <Sidebar {...props} member /> : null}
            <ShellMain style={styles.main}>
              {away ? null : (
                <TabSlot
                  style={styles.slot}
                  detachInactiveScreens={false}
                  renderFn={(descriptor, options) =>
                    renderScreen(descriptor.route.name, descriptor.render(), options, true)
                  }
                />
              )}
            </ShellMain>
            {desktop ? null : <MemberNavigation {...props} />}
            {desktop ? (
              <SidebarProfiles open={profilesOpen} onClose={() => setProfilesAsked(false)} />
            ) : null}
            {desktop && !fullScreen ? (
              <SidebarHint allowed={hintAllowed} onOpen={() => setProfilesAsked(true)} />
            ) : null}
          </View>
        </DockAreaProvider>
      </ProfilesOpenerContext.Provider>
    </NavigationContent>
  );
}

/**
 * A card's link while an employee's profile shows (a code of a computer's "Add a card", the link
 * printed on a v2 card): the account's cards are its slot's, the app goes there
 * (src/features/profiles/add.ts) and takes the link up once reloaded. Any other link to "Cards"
 * leads to the point of sale, as before.
 */
function useCardLinksElsewhere(path: string | null): void {
  const { t } = useTranslation();
  const notifications = useOptionalNotifications();
  const { printed, scan } = useGlobalSearchParams<{ printed?: string; scan?: string }>();
  const taken = useRef<string | null>(null);
  useEffect(() => {
    if (path === null) return;
    const link = printedScanOf(printed, scan);
    const key = link ? `${link.number}:${link.scan}` : path;
    if (taken.current === key) return;
    taken.current = key;
    const step = link
      ? ({ kind: "printedCard", number: link.number, scan: Number(link.scan) } as const)
      : path === CARD_ADDING_PATH
        ? ({ kind: "addCard" } as const)
        : null;
    if (!step) return;
    addCardFrom(step).catch((error: unknown) => {
      if (!(error instanceof RelaunchRefusedError)) {
        logFailure("Opening a card's link in the account's profile failed", error);
        return;
      }
      // A sale or a card's payment under way: the link waits for the user to open it again.
      notifications?.notify({
        tone: "warning",
        title: t(`profiles.refused.${error.reason}Title`),
        body: t(`profiles.refused.${error.reason}Body`),
        key: "profile-card-link"
      });
    });
  }, [path, printed, scan, notifications, t]);
}

/** The profiles' tile's width beside the side bar, and its gap to it. */
const SIDEBAR_PROFILES_WIDTH = 380;
const SIDEBAR_PROFILES_GAP = 12;

/**
 * The profiles' list beside the side bar (desktop), its bottom along the side bar's block that
 * opened it, without a scrim.
 */
function SidebarProfiles({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const organizer = useCardOrganizer();
  return (
    <>
      <ProfilesPanel
        open={open}
        placement={{
          kind: "sidebar",
          left: SIDEBAR_WIDTH + SIDEBAR_PROFILES_GAP,
          bottom: insets.bottom + 16,
          width: SIDEBAR_PROFILES_WIDTH
        }}
        onClose={onClose}
        onOrganize={organizer.organize}
        organizeLocked={organizer.locked}
      />
      {organizer.sheet}
    </>
  );
}

/**
 * The profiles' list of a card's phone (no dock), from the window's bottom: opened from
 * "Settings" (ShownProfileCard.tsx), the previews of the new features at its top, as the dock's
 * panels show them.
 */
function SheetProfiles({ open, onClose }: { open: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const organizer = useCardOrganizer();
  const previews = useFeaturePreviews();
  return (
    <>
      <ProfilesPanel
        open={open}
        placement={{ kind: "sheet", bottom: insets.bottom }}
        onClose={onClose}
        onOrganize={organizer.organize}
        organizeLocked={organizer.locked}
        top={<PreviewBlock previews={previews} open={open} onLeave={onClose} />}
      />
      {organizer.sheet}
    </>
  );
}

/**
 * The hint "Your cards are here" on a card's phone (src/features/profiles/hint.ts): its bubble
 * under the header's "Settings" (the card's page), its caret on its icon (the dot is the action's:
 * header-navigation.tsx); pressed, it opens the profiles' list.
 */
function HeaderHint({ allowed, onOpen }: { allowed: boolean; onOpen: () => void }) {
  const insets = useSafeAreaInsets();
  const hint = useProfilesHint(allowed);
  // The action's 44 pt target, centred in the header, pulled 12 pt past its edge (IconButton).
  return (
    <HintBubble
      visible={hint.bubble}
      anchor="right"
      below
      target={22}
      onPress={() => {
        hint.dismiss();
        onOpen();
      }}
      style={{ right: gutter - 12, top: insets.top + (HEADER_HEIGHT + 44) / 2 + HINT_GAP }}
    />
  );
}

/**
 * The hint "Your cards are here" on a computer (src/features/profiles/hint.ts): its bubble above
 * the side bar's block, its caret on the profile's mark (the dot is the block's: Sidebar.tsx), out
 * of the side bar's scroll view; pressed, it opens the profiles' list. Over the legal links: it is
 * not modal and leaves by itself.
 */
function SidebarHint({ allowed, onOpen }: { allowed: boolean; onOpen: () => void }) {
  const insets = useSafeAreaInsets();
  const hint = useProfilesHint(allowed);
  return (
    <HintBubble
      visible={hint.bubble}
      anchor="left"
      target={SIDEBAR_CARD_MARK}
      onPress={() => {
        hint.dismiss();
        onOpen();
      }}
      style={{
        left: SIDEBAR_INSET,
        bottom: insets.bottom + SIDEBAR_BOTTOM + SIDEBAR_CARD_HEIGHT + HINT_GAP
      }}
    />
  );
}

/**
 * Like expo-router's default tab slot: screens stay mounted once shown, hidden while another is.
 * In till mode, nothing of a locked destination renders (but those that open in it, `kind`'s), and
 * after an unlock it mounts once shown again (`opened`): mounting all of them at once would hold up
 * the one shown. Those that open in till mode stay mounted, the till with its invoice.
 */
function renderScreen(
  name: string,
  screen: ReactNode,
  { isFocused, loaded }: TabsSlotRenderOptions,
  unlocked: boolean,
  kind: ShellKind = "merchant",
  opened?: ReadonlySet<string>
) {
  const locks = !opensInTillMode(name, kind);
  if (!unlocked && locks) return null;
  const mounted = locks && opened ? opened.has(name) : loaded;
  if (!mounted && !isFocused) return null;
  return (
    <ScreenTransition key={name} focused={isFocused}>
      {screen}
    </ScreenTransition>
  );
}

/**
 * A destination's screen fades in, rising slightly, each time it is chosen (not at launch). With
 * Reduce Motion, it only fades.
 */
function ScreenTransition({ focused, children }: { focused: boolean; children: ReactNode }) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const shown = useSharedValue(1);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (!focused) return;
    shown.set(0);
    shown.set(
      withTiming(1, {
        duration: motion.navScreen,
        easing: NAV_EASING,
        reduceMotion: ReduceMotion.Never
      })
    );
  }, [focused, shown]);
  const style = useAnimatedStyle(
    () => ({
      opacity: shown.get(),
      transform: [{ translateY: reduceMotion ? 0 : (1 - shown.get()) * 10 }]
    }),
    [reduceMotion]
  );
  return (
    <Animated.View style={[styles.screen, focused ? styles.focused : styles.hidden, style]}>
      {children}
    </Animated.View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  desktop: { flex: 1, flexDirection: "row", backgroundColor: colors.background.app },
  mobile: { flex: 1, backgroundColor: colors.background.app },
  main: { flex: 1, minWidth: 0 },
  slot: { flex: 1 },
  screen: { flex: 1 },
  focused: { display: "flex" },
  hidden: { display: "none" }
}));
