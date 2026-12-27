import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";
import { getFeeAddress } from "@/config/fees";
import { FeeDisc } from "@/features/fees/FeeDisc";
import { feeRateText, feeStartText, feeStarted } from "@/features/fees/terms";
import { mtPelerinFeeRangeText } from "@/features/onboarding/SplitFees";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import { usePosProfile } from "@/features/terminal/pos";
import { formatPercent } from "@/lib/locale/format";
import { makeStyles, sans, type } from "@/theme";

/**
 * What a payment received pays, under "Copy" and "Share": sattle.me's fee on the share kept in
 * bitcoin, Mt Pelerin's on the one converted; one of them alone when all goes there. Nothing in a
 * build that takes no fee.
 */
export function ReceiveFees() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const settings = useAccountSettings();
  if (getFeeAddress() === null || settings === null) return null;
  const { bitcoinPercent, payoutCurrency } = settings;
  const percent = (value: number) => formatPercent(value, languageTag);
  const kept =
    bitcoinPercent === 100
      ? t("wallet.fees.each")
      : t("split.sattleFeeScope", { bitcoin: percent(bitcoinPercent) });
  return (
    <View style={styles.box} testID="wallet-receive-fees">
      {bitcoinPercent > 0 ? (
        <Line
          currency={null}
          title={t("split.sattleFee")}
          scope={
            feeStarted("account")
              ? kept
              : t("wallet.fees.from", { scope: kept, date: feeStartText("account", languageTag) })
          }
          rate={feeRateText("account", languageTag)}
          testID="receive-sattle-fee"
        />
      ) : null}
      {bitcoinPercent < 100 ? (
        <Line
          currency={payoutCurrency}
          title={t("split.conversionFee")}
          scope={
            bitcoinPercent === 0
              ? t("wallet.fees.eachConverted", { currency: payoutCurrency })
              : t("split.conversionFeeScope", {
                  fiat: percent(100 - bitcoinPercent),
                  currency: payoutCurrency
                })
          }
          rate={mtPelerinFeeRangeText(t, languageTag)}
          testID="receive-conversion-fee"
        />
      ) : null}
    </View>
  );
}

function Line({
  currency,
  title,
  scope,
  rate,
  testID
}: {
  currency: string | null;
  title: string;
  scope: string;
  rate: string;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.line} testID={testID}>
      <FeeDisc currency={currency} size={24} />
      <View style={styles.texts}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.scope}>{scope}</Text>
      </View>
      <Text singleLine style={styles.title}>
        {rate}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  box: {
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.background.app
  },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  texts: { flex: 1, minWidth: 0 },
  title: {
    ...sans(700),
    fontSize: 13,
    lineHeight: 19,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  scope: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 18,
    color: colors.text.secondary
  }
}));
