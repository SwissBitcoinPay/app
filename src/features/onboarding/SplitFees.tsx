import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useWindowDimensions, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { SELL_TRANSFER_FEE } from "@/config/mtpelerin";
import { FeeDisc } from "@/features/fees/FeeDisc";
import { feeFreeUntilText, feeRateText, feeStarted } from "@/features/fees/terms";
import { fiatText, transferThresholdText } from "@/features/sell/parts";
import { formatPercent } from "@/lib/locale/format";
import { makeStyles, radius, sans, type } from "@/theme";
import type { PayoutCurrency } from "@/config/payout-currencies";

/**
 * Mt Pelerin's fees on the share sold: its own, set by Mt Pelerin and not sattle.me's,
 * shown as a range. A sale shows Mt Pelerin's exact fees before it is made (its estimate).
 */
export const MTPELERIN_FEE_RANGE_PERCENT = { min: 0.5, max: 1.3 } as const;

/** "0.5% to 1.3%": Mt Pelerin's range, in the device's locale. */
export function mtPelerinFeeRangeText(t: TFunction, languageTag: string): string {
  return t("split.feeRange", {
    min: formatPercent(MTPELERIN_FEE_RANGE_PERCENT.min, languageTag),
    max: formatPercent(MTPELERIN_FEE_RANGE_PERCENT.max, languageTag)
  });
}

/**
 * The fees card of "Split", under the bar: one row per share, each saying what it pays and on how
 * much of what is taken in. sattle.me's fee on the share kept in bitcoin (grey without one): before
 * it starts, its rate struck through, 0 % beside it in the green of "Free until …", under it. Then
 * Mt Pelerin's range on the share converted (grey without one), and how its transfers go under it.
 * The sign-up's split and the settings' share it.
 */
export function SplitFees({
  payoutCurrency,
  bitcoinPercent,
  languageTag
}: {
  payoutCurrency: PayoutCurrency;
  bitcoinPercent: number;
  languageTag: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const waived = !feeStarted("account");
  const fee = feeRateText("account", languageTag);
  const free = formatPercent(0, languageTag);
  const hasFiat = bitcoinPercent < 100;
  const hasBitcoin = bitcoinPercent > 0;
  return (
    <View style={styles.fees}>
      <FeeRow
        currency={null}
        title={t("split.sattleFee")}
        scope={t("split.sattleFeeScope", { bitcoin: formatPercent(bitcoinPercent, languageTag) })}
        promo={
          waived ? t("split.freeUntil", { date: feeFreeUntilText("account", languageTag) }) : null
        }
        rate={
          waived ? (
            // Read as one: "0 % instead of 1 %", not the two figures in a row.
            <View
              accessible
              accessibilityLabel={t("split.waivedRate", { free, fee })}
              style={styles.rates}
            >
              <Text singleLine style={[styles.rate, styles.struck]}>
                {fee}
              </Text>
              <Text singleLine style={[styles.rate, hasBitcoin ? styles.free : styles.muted]}>
                {free}
              </Text>
            </View>
          ) : (
            <Text singleLine style={[styles.rate, !hasBitcoin && styles.muted]}>
              {fee}
            </Text>
          )
        }
        muted={!hasBitcoin}
        testID="sattle-fee"
      />
      <View style={styles.divider} />
      <FeeRow
        currency={payoutCurrency}
        title={t("split.conversionFee")}
        scope={t("split.conversionFeeScope", {
          fiat: formatPercent(100 - bitcoinPercent, languageTag),
          currency: payoutCurrency
        })}
        // No share sold, no transfer: no note.
        note={hasFiat ? transferNoteText(t, payoutCurrency, languageTag) : null}
        rate={
          <Text singleLine style={[styles.rate, !hasFiat && styles.muted]}>
            {mtPelerinFeeRangeText(t, languageTag)}
          </Text>
        }
        muted={!hasFiat}
        testID="conversion-fee"
      />
    </View>
  );
}

/**
 * Under Mt Pelerin's fees, how its transfers go: free from the equivalent of 50 CHF, the threshold
 * of the grouped transfer (SPLIT_PAYOUT_THRESHOLD_CHF_MINOR) and of the transfer fee
 * (SELL_TRANSFER_FEE.belowChfMinor) alike; a smaller sale waits in the grouped transfer, or goes
 * at once for the fee: 1 of the payout currency where it is CHF, EUR or GBP, else "the equivalent
 * of" 1 CHF. Exact amounts, as "Sell" tells them before each sale (SalePage.tsx); no rate is read.
 */
function transferNoteText(t: TFunction, currency: PayoutCurrency, languageTag: string): string {
  const own = (SELL_TRANSFER_FEE.currencies as readonly string[]).includes(currency);
  const fee = own
    ? fiatText(SELL_TRANSFER_FEE.minor, currency, languageTag)
    : t("sell.sale.equivalentOf", {
        amount: fiatText(SELL_TRANSFER_FEE.minor, "CHF", languageTag)
      });
  return t("split.transferNote", {
    fee,
    threshold: transferThresholdText(t, currency, languageTag, SELL_TRANSFER_FEE.belowChfMinor)
  });
}

/** One fee: what it is on the left, its rate on the right and, under it, what it applies to. */
function FeeRow({
  currency,
  title,
  scope,
  note = null,
  promo = null,
  rate,
  muted = false,
  testID
}: {
  /** The share it is on: null for the one kept in bitcoin, else the payout currency. */
  currency: PayoutCurrency | null;
  title: string;
  scope: string;
  /** Under it, how Mt Pelerin's transfers go. */
  note?: string | null;
  /** "Free until 31 December 2026", under its scope. */
  promo?: string | null;
  rate: ReactNode;
  /** No share it applies to: grey. */
  muted?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const longestWord = Math.max(...title.split(/[\s-]/).map((word) => word.length));
  return (
    <View style={styles.fee} testID={testID}>
      <View style={muted && styles.faded}>
        <FeeDisc currency={currency} size={28} />
      </View>
      <View style={styles.body}>
        <View style={styles.texts}>
          <View style={styles.row}>
            <Text
              style={[
                styles.title,
                { flexBasis: longestWord * TITLE_LETTER_WIDTH * fontScale },
                muted && styles.muted
              ]}
            >
              {title}
            </Text>
            {rate}
          </View>
          <Text style={[styles.scope, styles.end]}>{scope}</Text>
          {promo === null ? null : (
            // The pill is a view: on iOS, a text whose line is shorter than its font's reaches
            // above and below its box (Text), which its own background would show.
            <View style={styles.promo}>
              <Text style={styles.promoText}>{promo}</Text>
            </View>
          )}
        </View>
        {note === null ? null : <Text style={styles.scope}>{note}</Text>}
      </View>
    </View>
  );
}

const RATE_SIZE = 17;

/**
 * At most, a letter's average width in a title's words: its longest word stays whole, the rate
 * going under the title when there is no room for both.
 */
const TITLE_LETTER_WIDTH = 9.2;

const useStyles = makeStyles(({ colors, shadow }) => ({
  fees: {
    marginTop: 16,
    paddingHorizontal: 16,
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    boxShadow: shadow.card
  },
  fee: { flexDirection: "row", gap: 12, paddingVertical: 14 },
  faded: { opacity: 0.45 },
  body: { flex: 1, minWidth: 0, gap: 8 },
  // Wraps on a small phone or with enlarged text (TITLE_LETTER_WIDTH).
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-start",
    justifyContent: "flex-end",
    columnGap: 12,
    rowGap: 3
  },
  // Under the texts, past the disc.
  divider: { height: 1, marginLeft: 40, backgroundColor: colors.border.faint },
  texts: { gap: 3 },
  title: {
    flexGrow: 1,
    flexShrink: 1,
    minWidth: 0,
    ...sans(700),
    fontSize: type.body,
    lineHeight: type.body * 1.3,
    color: colors.text.primary
  },
  scope: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.4,
    color: colors.text.secondary
  },
  end: { textAlign: "right" },
  // The waiver, a pill under the scope.
  promo: {
    alignSelf: "flex-start",
    marginTop: 3,
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: colors.success.bg
  },
  promoText: {
    ...sans(700),
    fontSize: type.caption,
    lineHeight: type.caption * 1.4,
    color: colors.success.fg
  },
  rates: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  rate: {
    ...sans(700),
    fontVariant: ["tabular-nums"],
    fontSize: RATE_SIZE,
    lineHeight: RATE_SIZE * 1.25,
    textAlign: "right",
    color: colors.text.primary
  },
  muted: { color: colors.text.secondary },
  // A waived fee: struck through and greyed, the rate that replaces it beside it.
  struck: { textDecorationLine: "line-through", color: colors.text.secondary },
  // What replaces it, in the green of its "Free until …".
  free: { color: colors.success.fg }
}));
