import { Redirect } from "expo-router";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Arrival } from "@/components/ui/Arrival";
import { Button } from "@/components/ui/Button";
import { ColumnHeader } from "@/components/ui/ColumnHeader";
import { DiscreetProvider, Masked } from "@/components/ui/Discreet";
import { useLoadingScene, type LoadingSceneSpec } from "@/components/ui/LoadingScene";
import { TableCard, TableRow } from "@/components/ui/TableCard";
import { Text } from "@/components/ui/Text";
import { useTableView } from "@/components/ui/useTableView";
import { FEE_DAY_ANCHOR } from "@/config/fees";
import { unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import { useActivityFormat } from "@/features/activity/format";
import { MovementAmounts } from "@/features/activity/MovementList";
import { Failed, Waiting } from "@/features/activity/parts";
import { Frame, toWallet } from "@/features/invoices/InvoiceDetail";
import { useAmountUnit } from "@/features/settings/amount-unit";
import { usePosProfile } from "@/features/terminal/pos";
import { LIST_LIMIT } from "@/features/wallet/model";
import { followPaymentRates, knownPaymentRates } from "@/features/wallet/payment-rates";
import { useDiscreetChoice } from "@/features/wallet/useDiscreet";
import { usePaymentRates } from "@/features/wallet/usePaymentRates";
import { useWalletData } from "@/features/wallet/useWalletData";
import type { WalletPayment } from "@/lib/breez/types";
import { formatDateCapitalized } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import {
  control,
  gutter,
  makeStyles,
  radius,
  sans,
  space,
  stroke,
  TITLE_EM,
  tracking,
  type,
  useTheme
} from "@/theme";

import { feeMonths, feeReceiptsValue, type FeeMonth } from "./fee-receipts";

/** The transfers a month shows at first, and how many "Show more" adds to it. */
const MONTH_ROWS = 5;
const MORE_ROWS = 50;
const ROW_HEIGHT = 52;
const MONTH_TITLE = 19;

/**
 * "sattle.me fees", on sattle.me's own account alone (its icon on "Wallet"): the fees received, by
 * month, each with its transfers. The wallet is read as "Wallet" reads it (useWalletData), and shown
 * once synced with the network. "Earlier months" reads FEE_LIST_MONTHS more. Its amounts follow
 * "Currency shown first" and "Discreet", as chosen on "Wallet". On any other account, "Wallet".
 */
export function FeesReceivedScreen() {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const [listLimit, setListLimit] = useState(LIST_LIMIT);
  const wallet = useWalletData(listLimit);
  const { profile } = usePosProfile();
  const { hidden } = useDiscreetChoice();
  const data = wallet.connected && wallet.synced ? wallet.data : null;
  usePaymentRates(data, profile.currency);

  let failed: { message: string; onRetry: () => void; retrying?: boolean } | null = null;
  let waiting: LoadingSceneSpec | null = null;
  const message = t("wallet.feesReceived.failed");
  if (wallet.failure && !wallet.connected) {
    failed = { message: unlockFailureMessage(wallet.failure, t), onRetry: wallet.open };
  } else if (data === null) {
    if (wallet.syncFailed || (wallet.loadFailed && wallet.data === null)) {
      failed = { message, onRetry: wallet.reload };
    } else if (wallet.syncLate) {
      failed = { message, onRetry: wallet.retrySync, retrying: wallet.retryingSync };
    } else {
      waiting = {
        scene: "wallet",
        label: t("wallet.feesReceived.reading"),
        testID: "fees-received-loading"
      };
    }
  }
  const loading = useLoadingScene(waiting);
  if (data !== null && data.feeReceipts === null) return <Redirect href="/wallet" />;

  let body: ReactNode = null;
  if (failed) {
    body = (
      <View style={styles.failed}>
        <Failed
          desktop={desktop}
          {...failed}
          retryStyle={styles.retry}
          testID="fees-received-failed"
          retryTestID="fees-received-retry"
        />
      </View>
    );
  } else if (loading.scene) {
    body = <Waiting desktop={desktop} {...loading.scene} />;
  } else if (data?.feeReceipts) {
    const months = feeMonths(data.feeReceipts);
    // No fee is older than the fees' start.
    const older = !data.listedAll && data.since > FEE_DAY_ANCHOR;
    const content =
      months.length === 0 && !older ? (
        <View style={styles.empty}>
          <Text style={styles.emptyText} testID="fees-received-empty">
            {t("wallet.feesReceived.empty")}
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={desktop ? styles.desktopContent : styles.content}
          showsVerticalScrollIndicator={desktop}
          testID="fees-received"
        >
          {months.map((month) => (
            <Month key={month.key} month={month} desktop={desktop} />
          ))}
          {older ? (
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              loading={data.listLimit < listLimit}
              onPress={() => setListLimit(data.listLimit + LIST_LIMIT)}
              style={styles.older}
              testID="fees-received-older"
            >
              {t("wallet.feesReceived.older")}
            </Button>
          ) : null}
        </ScrollView>
      );
    body = (
      <Arrival fade={loading.waited} style={styles.flex}>
        {content}
      </Arrival>
    );
  }

  const title = t("activity.sources.fees");
  return (
    <DiscreetProvider value={{ hidden, label: t("wallet.hiddenAmount") }}>
      <Frame title={title} breadcrumb={title} onBack={toWallet} testID="fees-received">
        {body}
      </Frame>
    </DiscreetProvider>
  );
}

/** A month: its name and how many transfers, their total, then the newest ones, "Show more" under. */
function Month({ month, desktop }: { month: FeeMonth; desktop: boolean }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const format = useActivityFormat();
  const amounts = useAmounts();
  const [shown, setShown] = useState(MONTH_ROWS);
  const { payments, sats, key } = month;
  const total = amounts(payments, sats);
  const now = new Date();
  const rows = payments.slice(0, shown).map((payment, index) => {
    const testID = `fees-received-row-${payment.id}`;
    const content = (
      <>
        <Text numberOfLines={1} style={styles.stamp}>
          {format.stamp(payment, now)}
        </Text>
        <View style={styles.amounts}>
          <MovementAmounts
            {...amounts([payment], payment.amountSats)}
            color={colors.text.primary}
          />
        </View>
      </>
    );
    return desktop ? (
      <TableRow key={payment.id} height={ROW_HEIGHT} testID={testID}>
        {content}
      </TableRow>
    ) : (
      <View key={payment.id} style={[styles.row, index > 0 && styles.line]} testID={testID}>
        {content}
      </View>
    );
  });
  return (
    <View style={desktop ? styles.monthDesktop : styles.month} testID={`fees-received-${key}`}>
      <View style={styles.head}>
        <View style={styles.name}>
          <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
            {formatDateCapitalized(new Date(payments[0]!.timestamp * 1000), languageTag, {
              month: "long",
              year: "numeric"
            })}
          </Text>
          <Text numberOfLines={1} style={styles.detail}>
            {t("wallet.feesReceived.transfers", {
              count: payments.length,
              formatted: formatInteger(payments.length, languageTag)
            })}
          </Text>
        </View>
        <View style={styles.total} testID={`fees-received-${key}-total`}>
          <Masked color={colors.state.settled.fg}>
            <Text numberOfLines={1} style={[styles.title, styles.received]}>
              {total.primary}
            </Text>
          </Masked>
          {total.secondary ? (
            <Masked color={colors.text.secondary}>
              <Text numberOfLines={1} style={styles.detail}>
                {total.secondary}
              </Text>
            </Masked>
          ) : null}
        </View>
      </View>
      {desktop ? (
        <TableCard head={<Columns />}>{rows}</TableCard>
      ) : (
        <View style={styles.card}>{rows}</View>
      )}
      {shown < payments.length ? (
        <Button
          variant="secondary"
          size="sm"
          fullWidth={false}
          onPress={() => setShown((count) => count + MORE_ROWS)}
          style={styles.more}
          testID={`fees-received-${key}-more`}
        >
          {t("activity.showMore")}
        </Button>
      ) : null}
    </View>
  );
}

/** The table's head: names alone, the transfers stay the newest first. */
function Columns() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const date = { id: "date", label: t("walletExport.columns.dateAndTime") };
  const amount = { id: "amount", label: t("activity.columns.amount") };
  const table = useTableView([], [date, amount], languageTag);
  return (
    <>
      <ColumnHeader control={table.header(date)} style={styles.dateColumn} />
      <ColumnHeader control={table.header(amount)} align="end" />
    </>
  );
}

/**
 * What payments of `sats` in all write: their value when received, then their sats, in the order of
 * "Currency shown first"; their sats alone while a rate is missing.
 */
function useAmounts() {
  const { languageTag } = usePosProfile();
  const { worthText } = useActivityFormat();
  const unit = useAmountUnit();
  const rates = useSyncExternalStore(followPaymentRates, knownPaymentRates);
  return (payments: readonly WalletPayment[], sats: bigint) => {
    const inSats = `${formatInteger(sats, languageTag)} sats`;
    const value = feeReceiptsValue(payments, rates);
    if (value === null) return { primary: inSats };
    const inFiat = worthText(value, sats);
    return unit === "fiat"
      ? { primary: inFiat, secondary: inSats }
      : { primary: inSats, secondary: inFiat };
  };
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  flex: { flex: 1, minHeight: 0 },
  content: {
    paddingHorizontal: gutter,
    paddingTop: space[5],
    paddingBottom: space[9],
    gap: space[7]
  },
  desktopContent: { paddingHorizontal: space[11], paddingBottom: space[9] },
  failed: { flex: 1, paddingHorizontal: gutter },
  retry: { alignSelf: "center" },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: gutter },
  emptyText: { ...sans(500), fontSize: type.label, color: colors.text.secondary },
  month: { gap: space[4] },
  monthDesktop: { paddingTop: space[9], gap: space[5] },
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: space[5],
    paddingHorizontal: space[2]
  },
  name: { flexShrink: 1, minWidth: 0, gap: space[1] },
  total: { flexShrink: 0, alignItems: "flex-end", gap: space[1] },
  title: {
    ...sans(700),
    fontSize: MONTH_TITLE,
    letterSpacing: tracking(TITLE_EM, MONTH_TITLE),
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  received: { color: colors.state.settled.fg },
  detail: {
    ...sans(500),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  card: {
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    paddingHorizontal: space[6],
    boxShadow: shadow.card
  },
  row: {
    height: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: space[5]
  },
  line: { borderTopWidth: stroke.hairline, borderTopColor: colors.border.subtle },
  stamp: {
    ...sans(500),
    flex: 1,
    minWidth: 0,
    fontSize: type.label,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  amounts: { flexShrink: 0, alignItems: "flex-end", gap: 1 },
  // As tall as the head of a table whose names are buttons.
  dateColumn: { flex: 1, minHeight: control.min },
  more: { alignSelf: "center", marginTop: space[1] },
  older: { alignSelf: "center", marginTop: space[3] }
}));
