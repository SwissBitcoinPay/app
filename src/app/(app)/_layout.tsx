import { Redirect } from "expo-router";
import { View } from "react-native";

import { CardPayments } from "@/features/card/CardPayments";
import { useDeviceDomainSync } from "@/features/domain-proof/device-domain";
import { ActivityDetector } from "@/features/navigation/ActivityDetector";
import { AppShell } from "@/features/navigation/AppShell";
import { WebUpdateNotice } from "@/features/navigation/WebUpdateNotice";
import { NotificationsProvider } from "@/features/notifications/NotificationsProvider";
import { useAccountProfile } from "@/features/profiles/account-profile";
import { useCardSummaryKeeper, useProfileCards } from "@/features/profiles/card-summary";
import { useMembershipsKeeper } from "@/features/profiles/memberships";
import { shownCardOf, useShownLine } from "@/features/profiles/lines";
import { ProfileNotice } from "@/features/profiles/ProfileNotice";
import { SwitchingScreen } from "@/features/profiles/SwitchingScreen";
import { OwnerLinksFinalizer } from "@/features/payment-link/OwnerLinksFinalizer";
import { PendingLinksFinalizer } from "@/features/payment-link/PendingLinksFinalizer";
import { useRelaysMoveWatch } from "@/features/relays/moved-notice";
import { useRetiredRelaysRetry } from "@/features/relays/retired-relays";
import { useAccountDeletionWatch } from "@/features/settings/deleted-elsewhere";
import { MemberShell } from "@/features/team/MemberShell";
import { useTeamChannelsSync } from "@/features/team/useTeamSync";
import { TapToPayHost } from "@/features/tap-to-pay/TapToPayHost";
import { PosProvider } from "@/features/terminal/pos";
import { SalesFollower } from "@/features/terminal/SalesFollower";
import { useDeviceKindSync } from "@/features/terminal/device-kind";
import { useTerminalProfile } from "@/features/terminal/profile-cache";
import { activeSlot } from "@/lib/profiles/slots";
import {
  accountProfile,
  isCardHolderProfile,
  isMemberProfile,
  profileAccount,
  type AccountProfile,
  type CardHolderProfile,
  type OwnerTerminalProfile,
  type TerminalProfile
} from "@/lib/terminal/model";
import { useTheme } from "@/theme";

/**
 * The app of a prepared device: the point of sale and the other destinations, inside the
 * navigation (side bar on desktop, dock on mobile). Opens without a passkey
 * from the profile shown (activateTerminal, src/lib/profiles/), in till mode; without one, the
 * welcome screen. An employee's profile (src/features/team/) only has the point of sale and "My
 * activity"; a card of the account its page (the line shown, src/features/profiles/lines.ts); a
 * card holder's account (prepareCardHolder) only its card's page and "Settings". The account's
 * cards pay whatever profile shows (CardPayments).
 */
export default function AppLayout() {
  const { colors } = useTheme();
  const profile = useTerminalProfile();
  // The summary of the account's cards the profiles' list reads (card-summary.ts), kept in step
  // with them whatever screen shows them.
  useCardSummaryKeeper();
  if (profile === undefined)
    return <View style={{ flex: 1, backgroundColor: colors.background.app }} />;
  if (!profile) return <Redirect href="/" />;
  return (
    // The user's activity, for the auto-lock: every touch, the notifications' included.
    <ActivityDetector>
      {/* The notifications over the app's screens and its navigation. */}
      <NotificationsProvider>
        {/* Keyed: another account starts afresh. Not the currency ("Settings"): the provider
            starts its keypad and sale afresh itself, the navigation and the screens stay mounted
            (mounted again, the side bar's mark would slide back down from the top). */}
        <PosProvider key={profileAccount(profile)} profile={profile}>
          {isMemberProfile(profile) ? (
            <MemberShell />
          ) : isCardHolderProfile(profile) ? (
            <CardHolderShell profile={profile} />
          ) : (
            <OwnerShell profile={profile} />
          )}
        </PosProvider>
        {/* A tap of one of the account's cards at a point of sale: its payment, over the app,
            whatever profile shows (an employee's included). */}
        <AccountCardPayments profile={profile} />
        {/* Told once after a reload: removed from a team, or its profile opened elsewhere. */}
        <ProfileNotice />
        {/* The final versions of this device's payment links, once their sales are settled. */}
        <PendingLinksFinalizer />
        {/* The verdicts of the point of sale's on-chain sales left before them (sale-follow.ts),
            for the account's own sales: another account mounts it again. */}
        <SalesFollower key={`sales:${profileAccount(profile)}`} profile={profile} />
        {/* Stripe Terminal's SDK, while this device takes bank cards for the profile's account
            (src/features/tap-to-pay/): nothing of Stripe without a link. */}
        <TapToPayHost key={`tap-to-pay:${profileAccount(profile)}`} profile={profile} />
        {/* The web app deployed again while this page is open: "Update". */}
        <WebUpdateNotice />
        {/* A switch to another profile while the app reloads in its slot. */}
        <SwitchingScreen />
      </NotificationsProvider>
    </ActivityDetector>
  );
}

/**
 * The payments of the device's account's cards (CardPayments), mounted once: the account's profile
 * when it is the one shown, else read from its slot (an employee's profile shown). Nothing on a
 * device without an account.
 */
function AccountCardPayments({ profile }: { profile: TerminalProfile }) {
  const shown = accountProfile(profile);
  const other = useAccountProfile();
  const account: AccountProfile | null = shown ?? other ?? null;
  if (!account) return null;
  return (
    <CardPayments key={account.walletId} walletId={account.walletId} currency={account.currency} />
  );
}

/** The card of the line shown (shownCardOf), followed. */
function useShownCard(walletId: string): string | null {
  return shownCardOf(useShownLine(), activeSlot(), useProfileCards(), walletId);
}

function OwnerShell({ profile }: { profile: OwnerTerminalProfile }) {
  useTeamChannelsSync(profile.walletId);
  // Back in the foreground, the replacement of the relays sattle.me retired that waits is tried at
  // once (retired-relays.ts).
  useRetiredRelaysRetry();
  // The proof of the business's domain, which the point of sale shows by its QR code, in till mode
  // too.
  useDeviceDomainSync(profile.walletId);
  // A move of the account's relays made on another of the owner's devices, also in till mode.
  useRelaysMoveWatch(profile);
  // The account deleted on another of the owner's devices: this one forgets it.
  useAccountDeletionWatch(profile);
  // The device's employee's profiles kept with the account at each of its openings.
  useMembershipsKeeper(profile.walletId);
  // A card of the account shown: its page (a profile of its own), else the point of sale.
  const card = useShownCard(profile.walletId);
  return (
    <>
      <AppShell profile={profile} kind={card === null ? "merchant" : "card"} />
      {/* The final versions of the employees' payment links their devices did not publish. */}
      <OwnerLinksFinalizer
        walletId={profile.walletId}
        lightningAddress={profile.lightningAddress}
      />
    </>
  );
}

/**
 * A card holder's device: its card's page and "Settings" (AppShell), no team, no point of sale,
 * no wallet of the account's (src/features/account/main-wallet.ts). A tap of a card pays from the
 * card's own wallet (CardPayments, AppLayout).
 */
function CardHolderShell({ profile }: { profile: CardHolderProfile }) {
  // An account made a merchant's on another device ("Create my merchant profile").
  useDeviceKindSync(profile);
  // The account deleted on another of the owner's devices: this one forgets it.
  useAccountDeletionWatch(profile);
  // The device's employee's profiles kept with the account at each of its openings.
  useMembershipsKeeper(profile.walletId);
  return <AppShell profile={profile} kind="cardHolder" />;
}
