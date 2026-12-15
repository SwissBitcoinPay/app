import { useRouter } from "expo-router";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import { useTranslation } from "react-i18next";
import {
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ViewInstance
} from "react-native";
import Animated, {
  clamp,
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion
} from "react-native-reanimated";
import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";

import { IconButton } from "@/components/ui/IconButton";
import { DIALOG_EASING, useOverlay } from "@/components/ui/overlay";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { appLockVisible } from "@/features/app-lock/useAppLockSwitch";
import { useInstallOffer } from "@/features/install/install-offer";
import { crashReportsVisible } from "@/features/support/useCrashReportsSwitch";
import type { MerchantSettings } from "@/lib/settings/merchant";
import type { TerminalProfile } from "@/lib/terminal/model";
import { makeStyles, motion, radius, sans, space, type, useTheme } from "@/theme";

import { SettingsCard, SettingsRow } from "../parts";
import { useOpenPayoutBank } from "../payout-draft";
import { MEMBER_ICONS, RUBRIC_ICONS } from "../rubrics";
import type { SettingFocus } from "./focus";
import {
  searchSettings,
  settingsIndex,
  type IndexedSetting,
  type SearchAudience,
  type SearchRubric,
  type SettingAnchor,
  type SettingMatch,
  type SettingsSubScreen
} from "./settings-index";

/*
 * "Search a setting", at the top of "Settings" (settings-index.ts). A phone: the field heads the
 * screen; as soon as something is typed, the list of the settings found takes the place of the
 * rubrics, and a result opens its page, scrolled to its setting, lit (focus.tsx), or its sub-screen;
 * "Back" leads back to the results. A computer: the field is at the title's right, the results
 * drop from it in a menu over the tabs; a result shows its tab, its setting lit, and empties the
 * field. In till mode, the settings that need the account are greyed and open nothing ("Help"
 * works). What is typed stays on this screen: never saved nor logged.
 */

/** Long enough for any setting's name. */
const QUERY_MAX_LENGTH = 40;

/** A computer's field and its menu. */
const DESKTOP_FIELD_WIDTH = 400;
/** Between the field and its menu (as Popover's). */
const MENU_GAP = space[2];
/** About seven rows: beyond, the menu scrolls. */
const MENU_MAX_HEIGHT = 480;
/** The menu keeps this far from the page's bottom edge. */
const MENU_MARGIN = space[5];

/** The phone: the list's fade in, after the rubrics' fade out (motion.sheetPageInDelay). */
const PHONE_LIST_IN = 200;

/** A setting's icon in the results: its rubric's. */
function rubricIcon(rubric: SearchRubric) {
  return rubric === "profile" ? MEMBER_ICONS.profile : RUBRIC_ICONS[rubric];
}

/** The search of a holder's settings: what is typed, and the settings found. */
export function useSettingsSearch(
  audience: SearchAudience,
  settings: MerchantSettings | null,
  profile: TerminalProfile | null
) {
  const { t } = useTranslation();
  const installOffered = useInstallOffer() !== null;
  // The same conditions as the blocks they lead to: a result never leads to a block not shown.
  const appLock = appLockVisible(profile);
  const crashReports = crashReportsVisible();
  const index = useMemo(
    () =>
      settingsIndex(t, {
        audience,
        settings,
        appLockVisible: appLock,
        crashReportsVisible: crashReports,
        installOffered
      }),
    [t, audience, settings, appLock, crashReports, installOffered]
  );
  const [query, setQuery] = useState("");
  const matches = useMemo(() => searchSettings(index, query), [index, query]);
  return { query, setQuery, matches, searching: query.trim() !== "" };
}

export type SettingsSearchState = ReturnType<typeof useSettingsSearch>;

/** What a page asks its settings to show: a block scrolled to and lit, a dialog opened. */
export type FocusRequest =
  { kind: "anchor"; anchor: SettingAnchor } | { kind: "dialog"; dialog: SettingsSubScreen };

/** The request of a page (null: none), each new one with a new nonce. */
export function useFocusRequest(): [SettingFocus | null, (request: FocusRequest | null) => void] {
  const [focus, setFocus] = useState<SettingFocus | null>(null);
  const nonce = useRef(0);
  const request = useCallback((next: FocusRequest | null) => {
    nonce.current += 1;
    setFocus(next === null ? null : { ...next, nonce: nonce.current });
  }, []);
  return [focus, request];
}

/**
 * A phone's page of each rubric (a computer shows it as a tab). An employee's "Account" has none:
 * its one setting ("Leave the business") is on "Settings" itself.
 */
const RUBRIC_PAGES = {
  identity: "/settings/identity",
  address: "/settings/address",
  billing: "/settings/billing",
  promotion: "/settings/promotion",
  display: "/settings/display",
  charging: "/settings/charging",
  payouts: "/settings/payouts",
  network: "/settings/network",
  security: "/settings/security",
  help: "/settings/help",
  account: "/settings/account",
  profile: "/settings/profile"
} as const satisfies Record<SearchRubric, string>;

/** Each sub-screen's page, but the bank account's (useOpenPayoutBank). */
const SUB_SCREEN_PAGES = {
  domain: "/settings/domain",
  split: "/settings/split",
  relays: "/settings/relays",
  node: "/settings/node"
} as const satisfies Record<Exclude<SettingsSubScreen, "bank">, string>;

/**
 * Opens a result's page or sub-screen; a block of "Settings" itself (`home`) is the screen's:
 * `onHome`, or on a computer `onTab`.
 */
function useOpenResult(settings: MerchantSettings | null) {
  const router = useRouter();
  const openBank = useOpenPayoutBank();
  return {
    page: (rubric: SearchRubric, anchor: SettingAnchor) => {
      router.push({ pathname: RUBRIC_PAGES[rubric], params: { focus: anchor } });
    },
    subScreen: (screen: SettingsSubScreen) => {
      if (screen !== "bank") router.push(SUB_SCREEN_PAGES[screen]);
      else if (settings) openBank(settings);
    }
  };
}

/**
 * A phone: a result chosen opens its rubric's page (its block lit there) or its sub-screen; a
 * block of "Settings" itself (`home`: "Log out", "Leave the business"…) is shown there instead,
 * the search emptied.
 */
export function usePhoneResult(
  settings: MerchantSettings | null,
  onHome: (anchor: SettingAnchor) => void
): (setting: IndexedSetting) => void {
  const open = useOpenResult(settings);
  return (setting) => {
    // A field focused would keep the keyboard over the page it opens.
    Keyboard.dismiss();
    const to = setting.to;
    if (to.kind === "anchor") open.page(setting.rubric, to.anchor);
    else if (to.kind === "screen") open.subScreen(to.screen);
    else onHome(to.anchor);
  };
}

/**
 * A computer: a result chosen shows its rubric's tab (`onTab`), its block lit, or its dialog
 * ("Nostr relays", "Bitcoin node", "Verified domain") opened; the split and the bank account open
 * their pages, as their rows do; "Log out" is lit at the title's right.
 */
export function useDesktopResult(
  settings: MerchantSettings | null,
  onTab: (rubric: SearchRubric) => void,
  request: (focus: FocusRequest) => void
): (setting: IndexedSetting) => void {
  const open = useOpenResult(settings);
  return (setting) => {
    const to = setting.to;
    if (to.kind === "screen" && (to.screen === "split" || to.screen === "bank")) {
      open.subScreen(to.screen);
      return;
    }
    if (to.kind === "home" && to.anchor === "logout") {
      request({ kind: "anchor", anchor: "logout" });
      return;
    }
    onTab(setting.rubric);
    request(
      to.kind === "screen"
        ? { kind: "dialog", dialog: to.screen }
        : { kind: "anchor", anchor: to.anchor }
    );
  };
}

/** The field: its magnifying glass, then what is typed, "Clear the search" once there is some. */
function SearchField({
  query,
  onChangeQuery,
  onFocus,
  onEscape
}: {
  query: string;
  onChangeQuery: (query: string) => void;
  onFocus?: () => void;
  onEscape?: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <TextField
      value={query}
      onChangeText={onChangeQuery}
      placeholder={t("settings.search.placeholder")}
      icon="magnifying-glass"
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      maxLength={QUERY_MAX_LENGTH}
      onFocus={onFocus}
      onKeyPress={(event) => {
        if (event.nativeEvent.key === "Escape") onEscape?.();
      }}
      trailing={
        query !== "" ? (
          <IconButton
            icon="circle-xmark"
            size={15}
            color={colors.text.tertiary}
            label={t("settings.search.clear")}
            onPress={() => onChangeQuery("")}
            overhang="right"
            testID="settings-search-clear"
          />
        ) : undefined
      }
      testID="settings-search"
    />
  );
}

/**
 * The settings found: their count, then a row each (its rubric's icon, its name with what matched
 * in umber, its path), greyed and opening nothing when `locked`; or "No setting found".
 * `card`: the rows in a card (a phone), else bare (a computer's menu is their card).
 */
function SearchResults({
  matches,
  locked,
  onSelect,
  card
}: {
  matches: readonly SettingMatch[];
  locked?: (setting: IndexedSetting) => boolean;
  onSelect: (setting: IndexedSetting) => void;
  card: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (matches.length === 0) {
    return (
      <Text style={[styles.empty, !card && styles.emptyMenu]} testID="settings-search-empty">
        {t("settings.search.empty")}
      </Text>
    );
  }
  const rows = matches.map(({ setting, highlights }, index) => (
    <SettingsRow
      key={setting.id}
      icon={rubricIcon(setting.rubric)}
      label={setting.title}
      highlights={highlights}
      caption={setting.path}
      onPress={() => onSelect(setting)}
      disabled={locked?.(setting) ?? false}
      separated={index < matches.length - 1}
      testID={`settings-search-result-${setting.id}`}
    />
  ));
  return (
    <View style={card ? styles.results : undefined} testID="settings-search-results">
      <Text
        accessibilityRole={card ? "header" : undefined}
        style={[styles.count, !card && styles.countMenu]}
        testID="settings-search-count"
      >
        {t("settings.search.count", { count: matches.length })}
      </Text>
      {card ? <SettingsCard>{rows}</SettingsCard> : rows}
    </View>
  );
}

/**
 * A phone: the rubrics fade out as the list of results fades in, a moment later; emptied, the list
 * fades out and the rubrics fade back in. Fades only: kept with Reduce Motion.
 */
function usePhoneMotion() {
  const ease = DIALOG_EASING.in;
  return {
    listIn: FadeIn.duration(PHONE_LIST_IN)
      .delay(motion.sheetPageInDelay)
      .easing(ease)
      .reduceMotion(ReduceMotion.Never),
    listOut: FadeOut.duration(motion.fast).easing(ease).reduceMotion(ReduceMotion.Never),
    homeIn: FadeIn.duration(PHONE_LIST_IN).easing(ease).reduceMotion(ReduceMotion.Never),
    homeOut: FadeOut.duration(motion.fast).easing(ease).reduceMotion(ReduceMotion.Never)
  };
}

/**
 * As high as the keyboard: the screen's scroll view, which does not follow it, scrolls the last
 * results out from under it.
 */
function KeyboardRoom() {
  const { height } = useReanimatedKeyboardAnimation();
  const style = useAnimatedStyle(() => ({ height: Math.max(0, -height.get()) }));
  return <Animated.View style={style} />;
}

/**
 * A phone's "Settings": the field first, then, once something is typed, the results in place of
 * the rest of the screen (`children`: the business, the rubrics, the footer).
 */
export function PhoneSettingsSearch({
  search,
  locked,
  onSelect,
  onSearch,
  children
}: {
  search: SettingsSearchState;
  locked?: (setting: IndexedSetting) => boolean;
  onSelect: (setting: IndexedSetting) => void;
  /**
   * A search starts (the field was empty): the screen forgets what a result lit on it, which
   * `children`, mounted again once the field is emptied, would light again.
   */
  onSearch?: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const fade = usePhoneMotion();
  return (
    <LayoutAnimationConfig skipEntering>
      <SearchField
        query={search.query}
        onChangeQuery={(query) => {
          if (!search.searching && query.trim() !== "") onSearch?.();
          search.setQuery(query);
        }}
      />
      {search.searching ? (
        <Animated.View key="results" entering={fade.listIn} exiting={fade.listOut}>
          <SearchResults matches={search.matches} locked={locked} onSelect={onSelect} card />
          <KeyboardRoom />
        </Animated.View>
      ) : (
        <Animated.View key="home" entering={fade.homeIn} exiting={fade.homeOut} style={styles.home}>
          {children}
        </Animated.View>
      )}
    </LayoutAnimationConfig>
  );
}

/**
 * A computer's search: its field (`field`, at the title's right: DesktopPage's `search`) and its
 * menu (`menu`, over the page: DesktopPage's `overlay`). The menu shows while something is typed,
 * from the field's focus or a keystroke; a click beside it or Escape closes it, the text kept.
 */
export function useDesktopSettingsSearch({
  search,
  locked,
  onSelect
}: {
  search: SettingsSearchState;
  locked?: (setting: IndexedSetting) => boolean;
  onSelect: (setting: IndexedSetting) => void;
}): { field: ReactNode; menu: ReactNode } {
  const styles = useStyles();
  const anchor = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  const visible = open && search.searching;
  // While it fades out, the menu keeps what it showed (the field emptied would say "No setting
  // found" meanwhile).
  const [shown, setShown] = useState(search.matches);
  if (visible && shown !== search.matches) setShown(search.matches);
  const choose = (setting: IndexedSetting) => {
    setOpen(false);
    search.setQuery("");
    onSelect(setting);
  };
  return {
    field: (
      <View ref={anchor} collapsable={false} style={styles.desktopField}>
        <SearchField
          query={search.query}
          onChangeQuery={(query) => {
            search.setQuery(query);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onEscape={() => setOpen(false)}
        />
      </View>
    ),
    menu: (
      <SearchMenu visible={visible} anchor={anchor} onClose={() => setOpen(false)}>
        <SearchResults matches={shown} locked={locked} onSelect={choose} card={false} />
      </SearchMenu>
    )
  };
}

type Box = { left: number; top: number; width: number; maxHeight: number };

/**
 * The menu under the field: Popover's panel (its surface, hairline and shadow; it fades in while
 * sliding 4 pt into place, in motion.popover; with Reduce Motion, it only fades), but not in a
 * Modal: the field keeps the keyboard's focus while the menu shows. Placed from the field's box in
 * the page, as wide as the field; transparent until measured. A layer under it, over the page's
 * column, closes it when pressed; the header (the field, the tabs) stays above that layer.
 */
function SearchMenu({
  visible,
  anchor,
  onClose,
  children
}: {
  visible: boolean;
  anchor: RefObject<ViewInstance | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const frame = useWindowDimensions();
  const layer = useRef<ViewInstance>(null);
  const [box, setBox] = useState<Box | null>(null);
  const { mounted, progress } = useOverlay(visible, DIALOG_EASING, box !== null, motion.popover);

  // Measured as it opens, as the window changes and as the page's layout does (`laidOut`): the
  // field does not move otherwise.
  const [laidOut, setLaidOut] = useState(0);
  useEffect(() => {
    const field = anchor.current;
    const page = layer.current;
    if (!visible || !field || !page) return;
    let active = true;
    page.measureInWindow((pageX, pageY, _pageWidth, pageHeight) => {
      field.measureInWindow((x, y, width, height) => {
        if (!active) return;
        const top = y - pageY + height + MENU_GAP;
        const next: Box = {
          left: x - pageX,
          top,
          width,
          maxHeight: Math.max(0, Math.min(MENU_MAX_HEIGHT, pageHeight - top - MENU_MARGIN))
        };
        setBox((last) =>
          last !== null &&
          last.left === next.left &&
          last.top === next.top &&
          last.width === next.width &&
          last.maxHeight === next.maxHeight
            ? last
            : next
        );
      });
    });
    return () => {
      active = false;
    };
  }, [visible, anchor, frame.width, frame.height, laidOut]);

  const panelStyle = useAnimatedStyle(() => {
    const shown = clamp(progress.get(), 0, 1);
    if (reduceMotion) return { opacity: shown };
    return { opacity: shown, transform: [{ translateY: (1 - shown) * -4 }] };
  }, [reduceMotion]);

  return (
    <>
      {/* Under the header (the field, the tabs: DesktopPage), over the column. */}
      {mounted && visible ? (
        <Pressable
          style={[StyleSheet.absoluteFill, styles.outside]}
          accessible={false}
          tabIndex={-1}
          onPress={onClose}
          testID="settings-search-outside"
        />
      ) : null}
      <View
        ref={layer}
        collapsable={false}
        onLayout={() => setLaidOut((count) => count + 1)}
        style={[StyleSheet.absoluteFill, styles.menuLayer]}
        pointerEvents="box-none"
      >
        {mounted ? (
          <Animated.View
            style={[
              styles.menu,
              box ?? styles.menuUnplaced,
              { pointerEvents: visible ? "auto" : "none" },
              panelStyle
            ]}
            testID="settings-search-menu"
          >
            <ScrollView style={styles.menuScroll} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          </Animated.View>
        ) : null}
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  // As the screen's body: its blocks 26 apart, the footer pushed to the bottom.
  home: { flexGrow: 1, gap: 26 },
  results: { gap: space[4] },
  count: {
    ...sans(600),
    paddingHorizontal: 4,
    fontSize: type.fieldLabel,
    color: colors.text.secondary
  },
  countMenu: { paddingTop: 10, paddingHorizontal: 20, paddingBottom: 4 },
  empty: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.prose,
    color: colors.text.secondary
  },
  emptyMenu: { paddingVertical: 14, paddingHorizontal: 20 },
  desktopField: { width: DESKTOP_FIELD_WIDTH, flexShrink: 1, minWidth: 220 },
  // Over the page's column, under its header (DesktopPage's, 2).
  outside: { zIndex: 1 },
  // Over the page's column and its header.
  menuLayer: { zIndex: 3 },
  menuScroll: { flexGrow: 0 },
  menu: {
    position: "absolute",
    zIndex: 1,
    paddingVertical: space[3],
    backgroundColor: colors.background.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    boxShadow: shadow.card,
    overflow: "hidden"
  },
  // Until measured: out of the way, transparent (its progress has not started).
  menuUnplaced: { top: 0, left: 0, width: DESKTOP_FIELD_WIDTH }
}));
