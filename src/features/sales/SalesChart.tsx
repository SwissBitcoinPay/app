import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  type AnimatedStyle,
  type SharedValue
} from "react-native-reanimated";

import { Masked, spokenAmount, useDiscreet } from "@/components/ui/Discreet";
import { Text } from "@/components/ui/Text";
import { usePosProfile } from "@/features/terminal/pos";
import { formatSignedFiat } from "@/features/wallet/model";
import { formatInteger } from "@/lib/locale/format";
import { makeStyles, radius, sans, space, stroke, type, useTheme } from "@/theme";

import { AXIS_STEPS, axisStep, labelStep } from "./axis";
import { amountParts, axisText, cellText, partsText, salesCount } from "./format";
import type { SalesSummary } from "./summary";

const HEIGHT = { phone: 132, desktop: 240 };
/** A cell without a sale, and the least a cell with one shows. */
const MIN_BAR = 3;
const AXIS_LINE = 16;
const LABEL_WIDTH = 72;
/** Between a bar and its tooltip; how far the tooltip may pass over the chart (its card's padding). */
const TIP_GAP = space[4];
const TIP_OVER = space[7];

/**
 * The sales over the period, a bar a cell (salesBuckets), rising together with `grown` (0 to 1). A
 * cell chosen (`selected`: pointed at on a computer, touched on a phone) keeps its colour while the
 * others pale; on a computer, its amount shows over it (on a phone, the total's card tells it).
 */
export function SalesChart({
  summary,
  unit,
  grown,
  figures,
  desktop,
  selected,
  onSelect
}: {
  summary: SalesSummary;
  /** What each cell covers. */
  unit: Parameters<typeof axisText>[1];
  grown: SharedValue<number>;
  /** Of the axes' texts, as the screen's other figures. */
  figures: AnimatedStyle<ViewStyle>;
  desktop: boolean;
  selected: number | null;
  onSelect: (index: number | null) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const discreet = useDiscreet();
  const [plotWidth, setPlotWidth] = useState(0);
  const { cells, digits } = summary;
  const height = desktop ? HEIGHT.desktop : HEIGHT.phone;
  let max = 0n;
  for (const { amount } of cells) if (amount > max) max = amount;
  const step = axisStep(max);
  const top = step * BigInt(AXIS_STEPS);
  const barHeight = (amount: bigint) =>
    amount === 0n
      ? MIN_BAR
      : Math.max(MIN_BAR, (Number((amount * 10_000n) / top) / 10_000) * height);

  // Whole units of the currency when every step is one: "150", else "0.25".
  const scale = 10n ** BigInt(digits);
  const whole = summary.unit === "sats" ? 1n : step % scale === 0n ? scale : null;
  const axisFigure = (value: bigint) =>
    whole === null
      ? formatSignedFiat(value, digits, languageTag, "")
      : formatInteger(value / whole, languageTag);
  const every = labelStep(unit, cells.length, desktop);

  const rising = useAnimatedStyle(() => ({ transform: [{ scaleY: grown.get() }] }));

  return (
    <View style={styles.chart} accessibilityLabel={t("sales.chart")} testID="stats-chart">
      <Animated.View style={[styles.scale, { height: height + AXIS_LINE }, figures]}>
        {Array.from({ length: AXIS_STEPS + 1 }, (_, index) => {
          const value = step * BigInt(AXIS_STEPS - index);
          const figure = (
            <Text key={index} singleLine style={styles.axis}>
              {value === 0n ? "0" : axisFigure(value)}
            </Text>
          );
          return value === 0n ? figure : <Masked key={index}>{figure}</Masked>;
        })}
      </Animated.View>
      <View style={styles.plot}>
        <View
          style={{ height }}
          onLayout={({ nativeEvent }) => setPlotWidth(nativeEvent.layout.width)}
        >
          {Array.from({ length: AXIS_STEPS }, (_, index) => (
            <View key={index} style={[styles.line, { top: (height * index) / AXIS_STEPS }]} />
          ))}
          <Animated.View style={[styles.bars, rising]}>
            {cells.map((cell, index) => {
              const amount = partsText(
                amountParts(cell.amount, summary.unit, summary, languageTag)
              );
              const chosen = selected === index;
              return (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  accessibilityState={{ selected: chosen }}
                  accessibilityLabel={t("sales.bar", {
                    date: cellText(t, cell, unit, languageTag),
                    amount: spokenAmount(discreet, amount),
                    sales: salesCount(t, cell.count, languageTag)
                  })}
                  onPress={() => onSelect(chosen && !desktop ? null : index)}
                  onHoverIn={desktop ? () => onSelect(index) : undefined}
                  onHoverOut={desktop ? () => onSelect(null) : undefined}
                  style={styles.column}
                  testID={`stats-bar-${index}`}
                >
                  <View
                    style={[
                      styles.bar,
                      { height: barHeight(cell.amount) },
                      cell.amount === 0n && styles.barEmpty,
                      selected !== null && !chosen && styles.barPale
                    ]}
                  />
                </Pressable>
              );
            })}
          </Animated.View>
          {desktop && selected !== null && cells[selected] ? (
            <Tooltip
              // Measured for each cell: its words' width places it.
              key={selected}
              title={cellText(t, cells[selected], unit, languageTag)}
              amount={partsText(
                amountParts(cells[selected].amount, summary.unit, summary, languageTag)
              )}
              count={salesCount(t, cells[selected].count, languageTag)}
              centre={((selected + 0.5) / cells.length) * plotWidth}
              width={plotWidth}
              bottom={barHeight(cells[selected].amount) + TIP_GAP}
              height={height}
            />
          ) : null}
        </View>
        <Animated.View style={[styles.labels, figures]}>
          {cells.map((cell, index) =>
            index % every === 0 ? (
              <Text
                key={index}
                singleLine
                style={[
                  styles.axis,
                  styles.label,
                  { left: `${((index + 0.5) / cells.length) * 100}%` }
                ]}
              >
                {axisText(cell, unit, languageTag)}
              </Text>
            ) : null
          )}
        </Animated.View>
      </View>
    </View>
  );
}

/** A cell's date, amount and count over its bar, kept within the chart; out of the pointer's way. */
function Tooltip({
  title,
  amount,
  count,
  centre,
  width,
  bottom,
  height
}: {
  title: string;
  amount: string;
  count: string;
  centre: number;
  width: number;
  bottom: number;
  height: number;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const place = size
    ? {
        left: Math.max(0, Math.min(centre - size.width / 2, width - size.width)),
        bottom: Math.min(bottom, height + TIP_OVER - size.height)
      }
    : styles.unplaced;
  return (
    <View
      style={[styles.tip, place]}
      onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}
      // The bar's name tells it.
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="stats-tooltip"
    >
      <Text singleLine style={styles.tipText}>
        {title}
      </Text>
      <Masked color={colors.text.primary} style={styles.tipAmountBox}>
        <Text singleLine style={styles.tipAmount}>
          {amount}
        </Text>
      </Masked>
      <Text singleLine style={styles.tipText}>
        {count}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  chart: { flexDirection: "row", gap: 10 },
  // Each figure centred on its line: half of it above the chart, half of it below.
  scale: {
    marginTop: -AXIS_LINE / 2,
    justifyContent: "space-between",
    alignItems: "flex-end"
  },
  axis: {
    ...sans(500),
    fontSize: type.overline,
    lineHeight: AXIS_LINE,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  plot: { flex: 1, minWidth: 0 },
  line: {
    position: "absolute",
    left: 0,
    right: 0,
    height: stroke.hairline,
    backgroundColor: colors.border.faint
  },
  bars: {
    flex: 1,
    flexDirection: "row",
    borderBottomWidth: stroke.hairline,
    borderBottomColor: colors.border.subtle,
    transformOrigin: "bottom"
  },
  column: { flex: 1, height: "100%", alignItems: "center", justifyContent: "flex-end" },
  bar: {
    width: "62%",
    maxWidth: 22,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: colors.background.accent
  },
  barEmpty: {
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    backgroundColor: colors.background.subtle
  },
  barPale: { opacity: 0.45 },
  labels: { height: 15, marginTop: space[2] },
  label: {
    position: "absolute",
    width: LABEL_WIDTH,
    marginLeft: -LABEL_WIDTH / 2,
    textAlign: "center"
  },
  tip: {
    position: "absolute",
    paddingVertical: space[4],
    paddingHorizontal: space[5],
    borderRadius: radius.sm,
    borderWidth: stroke.hairline,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card,
    pointerEvents: "none"
  },
  // Measured before it shows.
  unplaced: { left: 0, bottom: 0, opacity: 0 },
  tipText: {
    ...sans(500),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  tipAmountBox: { alignSelf: "flex-start" },
  tipAmount: {
    ...sans(700),
    fontSize: type.body,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  }
}));
