import { router, useIsFocused, usePathname } from "expo-router";
import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

import {
  WalletFollowArt,
  WalletReceiveArt,
  WalletTakeArt
} from "@/components/illustrations/wallet";
import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { AmountBlock } from "@/components/ui/AmountBlock";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { useLoadingScene, type LoadingSceneSpec } from "@/components/ui/LoadingScene";
import { DiscreetProvider, Masked, spokenAmount, useDiscreet } from "@/components/ui/Discreet";
import { FADE_EASING } from "@/components/ui/Fold";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { outOfReach } from "@/components/ui/reach";
import { StepGuide } from "@/components/ui/StepGuide";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/components/ui/useEased";
import type { ActivitySearch } from "@/features/activity/ActivitySearch";
import { useActivityFormat, type ActivityFormat } from "@/features/activity/format";
import { OWNER_FOLLOW_UPS, type ActivityItem } from "@/features/activity/model";
import { Failed, SectionTitle, Waiting } from "@/features/activity/parts";
import { parseSearch } from "@/features/activity/search";
import { useOwnerActivity } from "@/features/activity/useActivity";
import { DesktopActivity, MobileActivity } from "@/features/activity/views";
import { unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import { isAccountWalletOpen } from "@/features/account/wallet-access";
import { guideStep } from "@/features/empty-states/guide";
import { AssistantAlertDialog } from "@/features/invoices/AssistantAlertDialog";
import { useBankReleaseNotice } from "@/features/migration/useBankReleaseNotice";
import { useLegacyWalletNotice } from "@/features/migration/useLegacyWalletNotice";
import { destinationOf } from "@/features/navigation/destinations";
import { usePushOnce } from "@/features/navigation/push-once";
import { useAmountUnit } from "@/features/settings/amount-unit";
import type { AmountUnit } from "@/features/settings/amount-unit-format";
import { currencyPattern, withCurrency } from "@/lib/locale/currency";
import type { MtpSaleRecord } from "@/lib/mtpelerin/sale-record";
import { PosFrame } from "@/features/terminal/PosFrame";
import { usePosProfile } from "@/features/terminal/pos";
import { SELL_MIN_BALANCE_SATS } from "@/config/mtpelerin";
import { noteWalletKept } from "@/features/recovery-check/holdings";
import { saleOrderTarget } from "@/features/sell/sale-detail";
import { SellSheet } from "@/features/sell/SellSheet";
import { useSplitSale } from "@/features/sell/SplitSale";
import { MAX_DEPOSIT_CLAIM_FEE_SATS } from "@/lib/breez/config";
import { formatInteger } from "@/lib/locale/format";
import { ownerProfile } from "@/lib/terminal/model";
import { makeStyles, motion, palette, sans, space, tracked, type, useTheme } from "@/theme";

import { ExportSheet } from "./export/ExportSheet";
import { LIST_LIMIT, pendingBalanceSats, SEARCH_STEP } from "./model";
import { refreshReceiveOnchain } from "./receive/onchain-receive";
import { ReceiveSheet } from "./receive/ReceiveSheet";
import { SendSheet } from "./send/SendSheet";
import { useDiscreetChoice } from "./useDiscreet";
import { usePaymentRates } from "./usePaymentRates";
import { useWalletSends } from "./useWalletSends";
import type { WalletData } from "./useWalletData";

/**
 * "Wallet", the owner's (its activity merged into it): the balance and "Send", "To follow up"
 * (payment links open or underpaid, transfers being confirmed), then everything the business took
 * and moved: the point of sale's sales and its payment links, by whom, and the wallet's transfers
 * (src/features/activity/), by day as a card's history (each day's net). A state of "To follow up"
 * chosen keeps the list to its rows. Francs first, sats second, unless this device chose the sats
 * first ("Currency shown first"). "Send" opens SendSheet, at a balance of 0 sats too: an
 * LNURL-withdraw read there is received (a voucher). Until the wallet synced with the network
 * (useWalletData), the screen says it is syncing (SyncStatus) over this device's copy of the
 * wallet, and past a minute that it may be incomplete (SyncLateNotice).
 * "Discreet" masks the screen's amounts (Masked), in francs and in sats:
 * the balance, "To follow up" and the movements, their details included; not "Send", where the
 * merchant types and checks an amount, but for the amount of "Payment received" once a withdrawal
 * it read came (a notification, over any screen). Remembered on the device (useDiscreetChoice),
 * for this screen only. The QR icon before "Balance" (on a desktop, before "Discreet") opens
 * ReceiveSheet (src/features/wallet/receive/): the owner's Lightning address as this device's point
 * of sale holds it, or its bitcoin address (taken at the first arrival here, a new one at an arrival
 * after it was paid, its payments listed: onchain-receive.ts), or its Spark address, its code,
 * "Copy" and "Share"; never masked by "Discreet". Only with an owner's profile (ownerProfile): an
 * employee's or a card holder's device has none. "Export" opens ExportSheet (src/features/wallet/export/):
 * the transactions done of a period, as a PDF or a CSV, once the wallet synced with the network;
 * "Discreet" leaves the file alone, which the merchant asks for. While it shows the wallet, it
 * records the price of bitcoin at each of its payments done (usePaymentRates), which the export
 * tells. On sattle.me's own account alone, the coins icon beside "Discreet" opens the fees received
 * (FeesReceivedScreen), which its list leaves out. "Sell" opens SellSheet (src/features/sell/), Mt
 * Pelerin's sale to the bank. The list holds the newest LIST_LIMIT movements, the history copied
 * from the v2 account among them; "Show more" under it adds LIST_LIMIT more. The magnifying glass
 * beside "Export" searches them all (useWalletSearch): the list then goes on by itself to the
 * wallet's first movement.
 */
export function WalletScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  // What the list holds without a search.
  const [ownLimit, setOwnLimit] = useState(LIST_LIMIT);
  const search = useWalletSearch();
  // How far a search went: the next one starts there, its sales already read.
  const [searchLimit, setSearchLimit] = useState(LIST_LIMIT);
  const listLimit = search.parsed === null ? ownLimit : Math.max(ownLimit, searchLimit);
  const activity = useOwnerActivity(listLimit, ownLimit);
  const { wallet, items, exportSources, listedFrom, more, loadingMore, refreshAcceptances } =
    activity;
  const { profile, languageTag } = usePosProfile();
  const format = useActivityFormat();
  const name = t("navigation.destinations.wallet");
  // The data effect clears it a render after the wallet disconnects: never shown meanwhile.
  const read = wallet.connected ? wallet.data : null;
  // Before the first sync, a device without any of the wallet in its storage (its first visit, or
  // its storage cleared) reads a balance of 0 and no payment: shown, the wallet would look empty
  // until the sync. The screen waits for the sync instead.
  const blank =
    read !== null && !wallet.synced && read.balanceSats === 0n && read.payments.length === 0;
  const data = blank ? null : read;
  const syncing = !wallet.synced;
  // Past its wait, no sync that reached the network yet: what shows may be incomplete.
  const syncNotice =
    data && wallet.syncLate && syncing ? (
      <SyncLateNotice retrying={wallet.retryingSync} onRetry={wallet.retrySync} />
    ) : null;
  // The v2 wallet (Swiss Bitcoin Pay) still on this phone: what its service paid it since the
  // migration, to move here (src/features/migration/).
  const legacyNotice = useLegacyWalletNotice({
    enabled: data !== null,
    currency: profile.currency,
    openWallet: async () => {
      await wallet.open();
      return isAccountWalletOpen();
    }
  });
  // The bank account to configure once the v2 IBAN is free (the migration started in bitcoin
  // meanwhile, src/features/migration/bank-release.ts).
  const bankNotice = useBankReleaseNotice({ enabled: data !== null });
  // "Sell": Mt Pelerin buys the sats, wires francs; every step in its panel (SellSheet), which goes
  // with the wallet too.
  const [selling, setSelling] = useState(false);
  if (selling && !wallet.connected) setSelling(false);
  // A sale of the list followed ("Track the sale"): "Sell" opens on its order's progress. Null: on
  // the sale.
  const [sellOrder, setSellOrder] = useState<{ orderId: string; fromMs: number } | null>(null);
  // The split's sale (src/features/sell/SplitSale.tsx): the share to convert that waits for it, once
  // the wallet's data shows, synced (a receipt the device does not hold yet would not be counted).
  const split = useSplitSale({
    data: wallet.synced ? data : null,
    openWallet: async () => wallet.open(),
    onSold: wallet.refresh,
    openSell: () => {
      setSellOrder(null);
      setSelling(true);
    }
  });
  // What the wallet keeps, for the check of the recovery phrase (holdings.ts): what it may send once
  // synced, the share still to sell left out, once that share is known.
  const kept = wallet.synced && read !== null && read.pending !== null ? read.sendableSats : null;
  useEffect(() => {
    if (kept !== null) noteWalletKept(kept);
  }, [kept]);
  const notices = [syncNotice, split.notice, legacyNotice, bankNotice].filter(
    (shown) => shown !== null
  );
  const notice =
    notices.length > 1 ? (
      <View style={styles.notices}>
        {syncNotice}
        {split.notice}
        {legacyNotice}
        {bankNotice}
      </View>
    ) : (
      (notices[0] ?? null)
    );
  // The price of bitcoin at each payment done, recorded once (payment-rates.ts): "Export" reads it.
  // Once the wallet is synced, its payments read then.
  usePaymentRates(wallet.synced ? read : null, profile.currency);
  // Each payment it sent, published as soon as it is done (wallet-sends.ts): the assistants allowed
  // to export the transactions read them.
  useWalletSends(wallet.synced ? read : null);
  const [sending, setSending] = useState(false);
  // "Receive": the owner's Lightning address, the one the point of sale's payments go to. Read on
  // the device: no network asked.
  const owner = ownerProfile(profile);
  const address = owner?.lightningAddress ?? null;
  const [receiving, setReceiving] = useState(false);
  // At each arrival on the wallet (its data shown): "Receive"'s bitcoin address taken the first
  // time, read again the next ones, a new one once it was paid (onchain-receive.ts).
  const focused = useIsFocused();
  const arrivedWallet = focused && data !== null && owner ? owner.walletId : null;
  useEffect(() => {
    if (arrivedWallet !== null) void refreshReceiveOnchain(arrivedWallet);
  }, [arrivedWallet]);
  const discreet = useDiscreetChoice();
  const mode = { hidden: discreet.hidden, label: t("wallet.hiddenAmount") };
  const discreetToggle = <DiscreetToggle {...discreet} overhang={!desktop} />;
  // Its icon alone, named "Receive": on mobile on the left edge of "Balance", "Discreet"'s mirror.
  const receiveButton =
    address !== null ? (
      <IconButton
        icon="qrcode"
        label={t("wallet.receive.title")}
        overhang={desktop ? undefined : "left"}
        onPress={() => setReceiving(true)}
        testID="wallet-receive-open"
      />
    ) : null;
  // "Export" (as v2's export of the dashboard's activity): its sheet.
  const [exporting, setExporting] = useState(false);
  // The wallet closed (screen left, till mode): "Send", "Receive" and "Export" do not come back
  // with it.
  if (sending && !wallet.connected) setSending(false);
  if (receiving && !wallet.connected) setReceiving(false);
  if (exporting && !wallet.connected) setExporting(false);
  const openSend = () => setSending(true);
  // Once the wallet synced with the network (useWalletData): the export reads its payments of the
  // period, newer ones included.
  const canExport = !syncing && exportSources !== null;
  const openExport = () => setExporting(true);
  // The screens it opens go on top of it (stack): one per tap, while it is the screen shown.
  const open = usePushOnce();
  // sattle.me's own account: the fees received (FeesReceivedScreen). No icon on any other.
  const feesButton = data?.feeReceipts ? (
    <IconButton
      icon="coins"
      label={t("activity.sources.fees")}
      onPress={() => open(() => router.push("/wallet/fees"))}
      testID="wallet-fees-open"
    />
  ) : null;
  // "New invoice".
  const openNewInvoice = () => open(() => router.push("/wallet/invoice/new"));
  const openSell = () => {
    setSellOrder(null);
    setSelling(true);
  };
  const followSale = (sale: MtpSaleRecord) => {
    setSellOrder(saleOrderTarget(sale));
    setSelling(true);
  };
  // Under its label while grayed: "from 10 sats", the threshold in the device's digits.
  const sellFrom = t("wallet.sellFrom", {
    amount: formatInteger(SELL_MIN_BALANCE_SATS, languageTag)
  });
  // An invoice's row: a draft goes on in the wizard, a sent one shows its details.
  const openInvoice = (item: ActivityItem): boolean => {
    const { invoice } = item;
    if (!invoice) return false;
    // A draft too: its details offer to finish it or to remove it.
    open(() => router.push({ pathname: "/wallet/invoice/[id]", params: { id: invoice.id } }));
    return true;
  };
  // Only over the wallet's data: they go with the wallet (screen left, till mode).
  const sheet = (
    <>
      <SendSheet
        visible={sending && data !== null}
        onClose={() => setSending(false)}
        balanceSats={data?.sendableSats ?? 0n}
        onSent={wallet.refresh}
        hidden={discreet.hidden}
      />
      {owner ? (
        <ReceiveSheet
          visible={receiving && data !== null}
          onClose={() => setReceiving(false)}
          address={owner.lightningAddress}
          walletId={owner.walletId}
          hidden={discreet.hidden}
        />
      ) : null}
      <ExportSheet
        visible={exporting && data !== null}
        onClose={() => setExporting(false)}
        sources={exportSources}
      />
      <SellSheet
        visible={selling && data !== null}
        onClose={() => setSelling(false)}
        openWallet={async () => wallet.open()}
        onSold={wallet.refresh}
        order={sellOrder}
      />
      {split.sheet}
      {/* An assistant abusing the business's numbers or flooding it with invoices
          (src/features/invoices/assistant-alerts.ts). */}
      <AssistantAlertDialog />
    </>
  );

  let body: ReactNode = null;
  // What the screen waits for: its loading scene (useLoadingScene), which fades out once read.
  let waiting: LoadingSceneSpec | null = null;
  if (!wallet.connected) {
    // Connecting (no passkey: the open account's seed), or "Try again" after a failure.
    if (wallet.failure) {
      body = (
        <Failed
          desktop={desktop}
          message={unlockFailureMessage(wallet.failure, t)}
          onRetry={wallet.open}
          testID="wallet-open-failed"
          retryTestID="wallet-open-retry"
        />
      );
    } else {
      waiting = { scene: "wallet", label: t("wallet.opening"), testID: "wallet-opening" };
    }
  } else if (!data) {
    // A blank storage waits for the sync. When the read after it failed (a storage error), the
    // screen says so with "Try again"; the read is also tried again on its own meanwhile. Past its
    // wait without a sync that reached the network, it says so too, "Try again" syncing.
    if ((!read && wallet.loadFailed) || (blank && wallet.syncFailed)) {
      body = <Failed desktop={desktop} message={t("wallet.loadFailed")} onRetry={wallet.reload} />;
    } else if (blank && wallet.syncLate) {
      body = (
        <Failed
          desktop={desktop}
          message={t("wallet.syncLateBlank")}
          onRetry={wallet.retrySync}
          retrying={wallet.retryingSync}
          testID="wallet-sync-late"
          retryTestID="wallet-sync-retry"
        />
      );
    } else {
      waiting = { scene: "wallet", label: t("wallet.syncingWallet"), testID: "wallet-loading" };
    }
  } else if (!items) {
    // The registry and the employees' records, read once before the list shows: its rows would
    // otherwise regroup under a finger.
    waiting = { scene: "wallet", label: t("activity.reading"), testID: "activity-reading" };
  }
  const loading = useLoadingScene(waiting);
  // The scene in one place, waiting and leaving: the same scene that fades out.
  if (body === null && loading.scene) body = <Waiting desktop={desktop} {...loading.scene} />;
  const waited = loading.waited;
  const shown = body === null && data !== null ? items : null;
  // Asked again while its rows are read: nothing more (the button waits meanwhile).
  const showMore =
    shown && more
      ? {
          loading: loadingMore,
          onPress: () => {
            if (!loadingMore) setOwnLimit((limit) => limit + LIST_LIMIT);
          }
        }
      : null;
  // A search goes on into the older movements, a step once the one before shows.
  if (search.parsed !== null && shown && more && !loadingMore) {
    setSearchLimit(listLimit + SEARCH_STEP);
  }
  const searchReading =
    more || loadingMore || activity.naming || (syncing && !wallet.syncLate) || !shown;
  const activitySearch: ActivitySearch = {
    ...search,
    // A read of the wallet failed: what is missing waits for the next one.
    status:
      wallet.loadFailed || (!searchReading && (syncing || activity.unread))
        ? "incomplete"
        : searchReading
          ? "searching"
          : "complete",
    searchOnly: activity.searchOnly
  };
  // "Export", its icon alone at the right of "Transactions" on a phone, or on a narrow desktop.
  const exportIcon = (
    <IconButton
      icon="download"
      label={t("walletExport.title")}
      overhang={desktop ? undefined : "right"}
      disabled={!canExport}
      onPress={openExport}
      testID="wallet-export-open"
    />
  );

  if (desktop) {
    return (
      <>
        <DiscreetProvider value={mode}>
          <DesktopActivity
            arrival={waited}
            title={name}
            aside={
              data ? (
                <DesktopBalance
                  data={data}
                  fading={split.kept}
                  onSend={openSend}
                  toggle={discreetToggle}
                  receive={receiveButton}
                  fees={feesButton}
                />
              ) : null
            }
            waiting={split.waiting}
            notice={notice}
            search={activitySearch}
            exportAction={(compact) =>
              compact ? (
                exportIcon
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  icon="download"
                  fullWidth={false}
                  disabled={!canExport}
                  onPress={openExport}
                  testID="wallet-export-open"
                >
                  {t("walletExport.open")}
                </Button>
              )
            }
            listAction={
              // At the right of "All transactions", small, after "Export".
              <View style={styles.listActions}>
                <Button
                  variant="secondary"
                  size="sm"
                  icon="landmark"
                  fullWidth={false}
                  disabled={!canSell(data)}
                  caption={data && !canSell(data) ? sellFrom : undefined}
                  onPress={openSell}
                  testID="wallet-sell"
                >
                  {t("wallet.sell")}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon="plus"
                  fullWidth={false}
                  onPress={openNewInvoice}
                  testID="wallet-new-invoice"
                >
                  {t("invoices.newInvoice")}
                </Button>
              </View>
            }
            items={shown}
            states={OWNER_FOLLOW_UPS}
            rootTitle={t("activity.allMovements")}
            showBy
            syncing={syncing}
            format={format}
            onOpen={openInvoice}
            emptyGuide={<WalletGuide desktop />}
            more={showMore}
            onAccepted={refreshAcceptances}
            onFollowSale={followSale}
          >
            {body}
          </DesktopActivity>
        </DiscreetProvider>
        {sheet}
      </>
    );
  }
  return (
    <>
      <PosFrame title={name} desktopTitle={name}>
        {shown && data ? (
          <DiscreetProvider value={mode}>
            <MobileActivity
              arrival={waited}
              items={shown}
              states={OWNER_FOLLOW_UPS}
              rootTitle={t("activity.movements")}
              showBy
              syncing={syncing}
              format={format}
              onOpen={openInvoice}
              onAccepted={refreshAcceptances}
              onFollowSale={followSale}
              emptyGuide={<WalletGuide desktop={false} />}
              // The days' nets once synced with the network: before, newer payments may come, a day
              // shown in part.
              listedFrom={syncing ? null : listedFrom}
              more={showMore}
              top={
                <>
                  <MobileBalance
                    data={data}
                    fading={split.kept}
                    toggle={discreetToggle}
                    receive={receiveButton}
                    fees={feesButton}
                  />
                  {split.waiting}
                  {notice ? <View style={styles.mobileNotice}>{notice}</View> : null}
                </>
              }
              search={activitySearch}
              // An icon as "Discreet": the footer's two buttons are the screen's actions.
              listAction={exportIcon}
              footer={
                <View style={styles.footer}>
                  {/* "Sell" beside "Invoice" (one word: half the width): grayed under
                      SELL_MIN_BALANCE_SATS, "from 10 sats" in it. */}
                  <View style={styles.footerRow}>
                    <Button
                      variant="secondary"
                      size="md"
                      icon="plus"
                      onPress={openNewInvoice}
                      fullWidth={false}
                      style={styles.footerHalf}
                      testID="wallet-new-invoice"
                    >
                      {t("invoices.newInvoiceShort")}
                    </Button>
                    <Button
                      variant="secondary"
                      size="md"
                      icon="landmark"
                      disabled={!canSell(data)}
                      caption={data && !canSell(data) ? sellFrom : undefined}
                      onPress={openSell}
                      fullWidth={false}
                      style={styles.footerHalf}
                      testID="wallet-sell"
                    >
                      {t("wallet.sell")}
                    </Button>
                  </View>
                  <Button icon="paper-plane" onPress={openSend} testID="wallet-send">
                    {t("wallet.send")}
                  </Button>
                </View>
              }
            />
          </DiscreetProvider>
        ) : (
          body
        )}
      </PosFrame>
      {sheet}
    </>
  );
}

/**
 * The search of the movements (activity/search.ts): its field, open or not, and what is looked for
 * (`parsed`), a moment behind what is typed so that typing stays fluid, but null at once when
 * emptied. Kept while a screen of "Wallet" shows over it (an invoice), cleared on another
 * destination. Never saved nor logged, and no read depends on it.
 */
function useWalletSearch(): Omit<ActivitySearch, "status" | "searchOnly"> {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const parsed = useMemo(() => parseSearch(deferred), [deferred]);
  const left = destinationOf(usePathname()) !== "wallet";
  if (left && (open || query !== "")) {
    setOpen(false);
    setQuery("");
  }
  return {
    open,
    query,
    onChangeQuery: setQuery,
    onOpen: () => setOpen(true),
    onClose: () => {
      setQuery("");
      setOpen(false);
    },
    parsed: query.trim() === "" ? null : parsed
  };
}

/**
 * Past WALLET_SYNC_LATE_MS without a sync that reached the network (useWalletData): the balance and
 * the movements shown are this device's, maybe incomplete: a warning Callout, "Try again" under it,
 * secondary ("Send" is the screen's filled button), waiting while the sync it asked for runs.
 */
function SyncLateNotice({ retrying, onRetry }: { retrying: boolean; onRetry: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.syncLate}>
      <Callout tone="warning" testID="wallet-sync-late">
        {t("wallet.syncLate")}
      </Callout>
      <Button
        variant="secondary"
        size="sm"
        fullWidth={false}
        loading={retrying}
        onPress={onRetry}
        testID="wallet-sync-retry"
      >
        {t("wallet.retry")}
      </Button>
    </View>
  );
}

/**
 * The owner's list without a movement (synced with the network): how movements come, in three steps
 * under the list's title; on a phone, under the balance, its drawings smaller; on a desktop, in the
 * table's card, side by side once they fit.
 */
function WalletGuide({ desktop }: { desktop: boolean }) {
  const { t } = useTranslation();
  return (
    <StepGuide
      lead={t("wallet.guide.lead")}
      label={t("wallet.guide.label")}
      steps={[
        guideStep(t, "wallet.guide.take", WalletTakeArt),
        guideStep(t, "wallet.guide.receive", WalletReceiveArt),
        guideStep(t, "wallet.guide.follow", WalletFollowArt)
      ]}
      wide={desktop}
      bare={desktop}
      compact={!desktop}
      testID="wallet-empty"
    />
  );
}

/** "Sell" from SELL_MIN_BALANCE_SATS: a sale and its fees. */
function canSell(data: WalletData | null): boolean {
  return data !== null && data.sendableSats >= SELL_MIN_BALANCE_SATS;
}

/**
 * "Discreet": masks the screen's amounts, or shows them again. Its icon alone: the eye while they
 * show, the eye struck through while they are masked; for screen readers, a switch named
 * "Discreet". On mobile its 44 px target overhangs the gutter, its glyph on the content's edge.
 */
function DiscreetToggle({
  hidden,
  toggle,
  overhang
}: {
  hidden: boolean;
  toggle: () => void;
  overhang: boolean;
}) {
  const { t } = useTranslation();
  return (
    <IconButton
      icon={hidden ? "eye-slash" : "eye"}
      label={t("wallet.discreet")}
      checked={hidden}
      overhang={overhang ? "right" : undefined}
      onPress={toggle}
      testID="wallet-discreet"
    />
  );
}

/**
 * Mobile: "Balance", a section's title, centred, with "Receive" on the row's left edge and
 * "Discreet" on its right edge, above the balance, centred: its two amounts in the order "Currency
 * shown first" chooses (balanceAmounts), the first large (AmountBlock), the other under it
 * (SmallAmount), both in Plus Jakarta Sans (not JetBrains Mono, as SatsAmount writes sats).
 * Without a rate, its sats alone, large.
 */
function MobileBalance({
  data,
  fading,
  toggle,
  receive,
  fees
}: {
  data: WalletData;
  /** Its amounts fade to the new ones (BalanceFade). */
  fading: boolean;
  toggle: ReactNode;
  /** "Receive" (null: no owner's address on this device). */
  receive: ReactNode;
  /** The fees received (null: not sattle.me's own account). */
  fees: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const format = useActivityFormat();
  const { languageTag } = usePosProfile();
  const unit = useAmountUnit();
  return (
    <View style={styles.balance} testID="wallet-balance">
      <View style={styles.balanceHead}>
        {receive ? <View style={styles.balanceReceive}>{receive}</View> : null}
        <SectionTitle>{t("wallet.balance")}</SectionTitle>
        <View style={styles.balanceToggle}>
          {fees}
          {toggle}
        </View>
      </View>
      <BalanceFade sats={data.sendableSats} fading={fading}>
        {(sats) => {
          const { first, second } = balanceAmounts(sats, unit, format, languageTag);
          return (
            <View style={styles.balanceAmounts}>
              <AmountBlock amount={first.figure} currency={first.unit} languageTag={languageTag} />
              {second ? (
                <SmallAmount
                  amount={second}
                  languageTag={languageTag}
                  testID="wallet-balance-second"
                />
              ) : null}
            </View>
          );
        }}
      </BalanceFade>
      <PendingBalance data={data} format={format} centered />
    </View>
  );
}

/**
 * The balance drawn for `sats`. While `fading` (the share kept in bitcoin joins it), a new balance
 * fades in as the one before goes; any other change shows at once.
 */
function BalanceFade({
  sats,
  fading,
  children
}: {
  sats: bigint;
  fading: boolean;
  children: (sats: bigint) => ReactNode;
}) {
  const [shown, setShown] = useState<{ sats: bigint; before: bigint | null }>({
    sats,
    before: null
  });
  if (shown.sats !== sats) setShown({ sats, before: fading ? shown.sats : null });
  const { before } = shown;
  if (before === null) return children(sats);
  return (
    <View key={String(sats)}>
      <Fading to={1} duration={motion.balanceIn} delay={motion.balanceInDelay}>
        {children(sats)}
      </Fading>
      <View style={StyleSheet.absoluteFill} {...outOfReach(true)}>
        <Fading to={0} duration={motion.balanceOut}>
          {children(before)}
        </Fading>
      </View>
    </View>
  );
}

/** Its content fading in (`to` 1) or out (0) once it is there. */
function Fading({
  to,
  duration,
  delay = 0,
  children
}: {
  to: 0 | 1;
  duration: number;
  delay?: number;
  children: ReactNode;
}) {
  const [there, setThere] = useState(false);
  const opacity = useEased(there ? to : 1 - to, { duration, delay, easing: FADE_EASING });
  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View style={animated} onLayout={() => setThere(true)}>
      {children}
    </Animated.View>
  );
}

/**
 * An amount written as its figure and its unit, on the side the device locale writes it:
 * "0.61" "CHF", "911" "sats" (withCurrency).
 */
type BalanceAmount = { figure: string; unit: string; sats: boolean };

/**
 * The balance's amounts, in the order "Currency shown first" chooses (settings/amount-unit.ts, the
 * display currency by default): its value at the current rate, and its sats, in the device's digits
 * as the movements write them ("911 sats"). Without a rate, its sats alone.
 */
function balanceAmounts(
  sats: bigint,
  unit: AmountUnit,
  format: ActivityFormat,
  languageTag: string
): { first: BalanceAmount; second: BalanceAmount | null } {
  const inSats: BalanceAmount = {
    figure: formatInteger(sats, languageTag),
    unit: "sats",
    sats: true
  };
  const figure = format.fiatFigure(sats);
  if (figure === null) return { first: inSats, second: null };
  const inFiat: BalanceAmount = { figure, unit: format.currency, sats: false };
  return unit === "sats" ? { first: inSats, second: inFiat } : { first: inFiat, second: inSats };
}

/**
 * The balance's second amount, under the first: its figure in ink, its unit in grey, as the first
 * one's, on the side the locale writes it; its sats after the bitcoin sign (orange: a fill), as
 * they were. Read as one amount; its figure masked in the discreet mode (Masked), the unit staying.
 */
function SmallAmount({
  amount,
  languageTag,
  testID
}: {
  amount: BalanceAmount;
  languageTag: string;
  testID: string;
}) {
  const styles = useStyles();
  const discreet = useDiscreet();
  const { symbol, position } = currencyPattern(amount.unit, languageTag);
  const unit = (
    <Text numberOfLines={1} style={styles.smallUnit}>
      {symbol}
    </Text>
  );
  return (
    <View
      style={styles.smallAmount}
      accessible
      accessibilityLabel={spokenAmount(
        discreet,
        withCurrency(amount.figure, amount.unit, languageTag)
      )}
      testID={testID}
    >
      {amount.sats ? <Icon name="bitcoin" size={type.sats + 3.5} color={palette.orange} /> : null}
      {position === "before" ? unit : null}
      <Masked>
        <Text numberOfLines={1} style={styles.smallFigure}>
          {amount.figure}
        </Text>
      </Masked>
      {position === "after" ? unit : null}
    </View>
  );
}

/**
 * Desktop: "Receive" and "Discreet" side by side, then the balance on the header's right, then
 * "Send", the screen's one primary. "New invoice" is at the right of "All transactions". The
 * balance's amounts as on a phone (balanceAmounts): the one "Currency shown first" chooses on top,
 * the other after "Balance", both in Plus Jakarta Sans.
 */
function DesktopBalance({
  data,
  fading,
  onSend,
  toggle,
  receive,
  fees
}: {
  data: WalletData;
  /** Its amounts fade to the new ones (BalanceFade). */
  fading: boolean;
  onSend: () => void;
  toggle: ReactNode;
  /** "Receive" (null: no owner's address on this device). */
  receive: ReactNode;
  /** The fees received (null: not sattle.me's own account). */
  fees: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const format = useActivityFormat();
  const { languageTag } = usePosProfile();
  const unit = useAmountUnit();
  return (
    <View style={styles.aside}>
      <View style={styles.asideIcons}>
        {receive}
        {fees}
        {toggle}
      </View>
      <View style={styles.desktopBalance} testID="wallet-balance">
        <BalanceFade sats={data.sendableSats} fading={fading}>
          {(sats) => {
            const { first, second } = balanceAmounts(sats, unit, format, languageTag);
            return (
              <View style={styles.desktopBalanceAmounts}>
                <Masked>
                  <Text numberOfLines={1} style={styles.desktopBalanceFirst}>
                    {withCurrency(first.figure, first.unit, languageTag)}
                  </Text>
                </Masked>
                <View style={styles.desktopBalanceLine}>
                  <Text style={styles.desktopBalanceLabel}>{t("wallet.balance")}</Text>
                  {second ? (
                    <Masked color={colors.text.secondary}>
                      <Text
                        numberOfLines={1}
                        style={styles.desktopBalanceSecond}
                        testID="wallet-balance-second"
                      >
                        {withCurrency(second.figure, second.unit, languageTag)}
                      </Text>
                    </Masked>
                  ) : null}
                </View>
              </View>
            );
          }}
        </BalanceFade>
        <PendingBalance data={data} format={format} compact />
      </View>
      <Button
        variant="primary"
        size="md"
        icon="paper-plane"
        fullWidth={false}
        style={styles.send}
        onPress={onSend}
        testID="wallet-send"
      >
        {t("wallet.send")}
      </Button>
    </View>
  );
}

/**
 * Under the balance: the least the balance will gain from what the wallet received on-chain,
 * confirmed, but has not credited yet (pendingBalanceSats: net of the most each claim may take), in
 * the warning's ochre after a clock, as only time is needed: "at least +1.41 CHF not in balance
 * yet", in sats without a rate. Nothing while there is none, or while the deposits are not read.
 * Read as one sentence; its amount masked in the discreet mode, as the balance.
 */
function PendingBalance({
  data,
  format,
  compact = false,
  centered = false
}: {
  data: WalletData;
  format: ActivityFormat;
  compact?: boolean;
  /** Under the balance centred (mobile): centred as it is. */
  centered?: boolean;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const discreet = useDiscreet();
  const sats = pendingBalanceSats(data.deposits, MAX_DEPOSIT_CLAIM_FEE_SATS, data.feeOnNext);
  if (sats === null || sats === 0n) return null;
  // A minimum: its francs rounded down, never above what it is worth at today's rate.
  const amount = format.fiat(sats, "+", "down") ?? `+${formatInteger(sats, languageTag)} sats`;
  const atLeast = t("wallet.atLeast");
  const label = t("activity.pendingCredit.awaiting");
  const textStyle = [styles.pendingText, compact && styles.pendingTextCompact];
  return (
    <View
      style={[styles.pending, centered && styles.pendingCentered]}
      accessible
      accessibilityLabel={`${atLeast} ${spokenAmount(discreet, amount)} ${label}`}
      testID="wallet-pending-balance"
    >
      <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon name="clock-regular" size={compact ? 11 : 14} color={colors.warning.fg} />
      </View>
      <Text numberOfLines={1} style={textStyle}>
        {atLeast}
      </Text>
      <Masked color={colors.warning.fg}>
        <Text numberOfLines={1} style={textStyle}>
          {amount}
        </Text>
      </Masked>
      <Text numberOfLines={1} style={[textStyle, styles.shrink]}>
        {label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  balance: { gap: 10, paddingTop: 6 },
  // "Balance" centred on the column's width, as the amounts under it.
  balanceHead: { alignItems: "center" },
  // "Receive" out of the flow, on the left edge: "Discreet"'s mirror.
  balanceReceive: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    marginVertical: -12,
    justifyContent: "center"
  },
  // "Discreet" out of the flow, on the right edge, so it does not push "Balance" off the centre.
  // Its 44 px target taller than "Balance", centred on it: the row keeps the title's height.
  balanceToggle: {
    position: "absolute",
    top: 0,
    bottom: 0,
    right: 0,
    marginVertical: -12,
    flexDirection: "row",
    alignItems: "center",
    gap: space[2]
  },
  // Centred: the first amount over the second, AmountBlock's gap.
  balanceAmounts: { alignItems: "center", gap: 11 },
  smallAmount: { flexDirection: "row", alignItems: "center", gap: space[4], maxWidth: "100%" },
  smallFigure: {
    ...sans(700),
    fontSize: type.sats,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  smallUnit: { ...sans(600), fontSize: type.sats - 1, color: colors.text.secondary },
  aside: { flexDirection: "row", alignItems: "center", gap: 26 },
  // "Receive" and "Discreet", together before the balance.
  asideIcons: { flexDirection: "row", alignItems: "center", gap: space[2] },
  footer: { gap: 10 },
  footerRow: { flexDirection: "row", gap: 10 },
  footerHalf: { flex: 1 },
  syncLate: { gap: 10, alignItems: "flex-start" },
  notices: { gap: 16 },
  // Under the balance, as "To follow up"'s title is (views.tsx).
  mobileNotice: { paddingTop: 26 },
  listActions: { flexDirection: "row", alignItems: "center", gap: 10 },
  desktopBalance: { alignItems: "flex-end", gap: 4 },
  desktopBalanceAmounts: { alignItems: "flex-end", gap: 4 },
  desktopBalanceFirst: {
    ...sans(700),
    fontSize: 24,
    lineHeight: 24,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  desktopBalanceLine: { flexDirection: "row", alignItems: "baseline", gap: 8 },
  desktopBalanceLabel: { ...sans(500), fontSize: 13, color: colors.text.secondary },
  desktopBalanceSecond: {
    ...sans(600),
    fontSize: 13,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  send: { minWidth: 176 },
  pending: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 },
  pendingCentered: { justifyContent: "center" },
  pendingText: {
    ...sans(600),
    fontSize: type.label,
    letterSpacing: tracked.label,
    fontVariant: ["tabular-nums"],
    color: colors.warning.fg
  },
  pendingTextCompact: { fontSize: 12 },
  shrink: { flexShrink: 1, minWidth: 0 }
}));
