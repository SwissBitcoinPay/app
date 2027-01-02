import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { relativeDayLabel } from "@/features/table/period-label";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatPercent } from "@/lib/locale/format";
import { makeStyles, palette, radius, sans, useTheme } from "@/theme";

import type { Layout } from "../registry";
import {
  frameProgress,
  MiniList,
  MiniRow,
  MiniTitle,
  SceneFrame,
  SceneImage,
  Tap,
  useSceneClock,
  type SceneProps
} from "./Scene";

/** The bars of a day's hours, then of a year's months, in percent of the highest. */
const HOURS = [0, 12, 43, 28, 35, 26, 100, 82, 23, 32, 20, 0];
const MONTHS = [56, 77, 75, 79, 81, 84, 100, 89, 87, 82, 82, 79, 20];

const NAVIGATION = {
  desktop: [
    ["wallet", "wallet"],
    ["stats", "chart-simple"],
    ["articles", "tags"],
    ["employees", "users"]
  ],
  mobile: [
    ["stats", "chart-simple"],
    ["articles", "tags"],
    ["integrations", "plug"]
  ]
} as const;

const SHARES: readonly {
  network: "lightning" | "bitcoin" | "spark";
  icon: IconName;
  percent: number;
}[] = [
  { network: "lightning", icon: "bolt", percent: 82 },
  { network: "bitcoin", icon: "bitcoin", percent: 13 },
  { network: "spark", icon: "right-left", percent: 5 }
];

/*
 * "Statistics": its row chosen in the navigation, the day's total over its rising bars, the same
 * for a year, then the share of each means of payment. A phone's has no title, as its screen.
 */
export function SalesDashboardScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const styles = useStyles();
  const phone = layout === "mobile";
  const image = phone && styles.phoneImage;
  const today = relativeDayLabel(t, getDeviceLocale().languageTag, "today");
  const year = t("sales.periods.last365");
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={image}>
        <MiniList>
          {NAVIGATION[layout].map(([destination, icon], index, { length }) => (
            <MiniRow
              key={destination}
              icon={icon}
              title={t(`navigation.destinations.${destination}`)}
              active={destination === "stats"}
              chevron={!phone}
              compact={phone}
              last={index === length - 1}
            >
              {destination === "stats" ? (
                <Tap clock={clock} index={0} size={18} style={styles.tapRow} />
              ) : null}
            </MiniRow>
          ))}
        </MiniList>
      </SceneImage>
      <SceneImage clock={clock} index={1} style={image}>
        <Head layout={layout} period={today} />
        <Total
          clock={clock}
          index={1}
          layout={layout}
          total={t("featurePreviews.scenes.salesToday")}
          bars={HOURS}
        />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={image}>
        <Head layout={layout} period={year}>
          <Tap clock={clock} index={2} size={18} style={styles.tapPeriod} />
        </Head>
        <Total
          clock={clock}
          index={2}
          layout={layout}
          total={t("featurePreviews.scenes.salesYear")}
          bars={MONTHS}
        />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={image}>
        <Head layout={layout} period={year} />
        <MiniList>
          {SHARES.map((share, index) => (
            <Share key={share.network} {...share} clock={clock} first={index === 0} phone={phone} />
          ))}
        </MiniList>
      </SceneImage>
    </SceneFrame>
  );
}

/** The screen's title and its period; the period alone on a phone. `children`: drawn over it. */
function Head({
  layout,
  period,
  children
}: {
  layout: Layout;
  period: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.head, layout === "mobile" && styles.headPhone]}>
      {layout === "desktop" ? <MiniTitle>{t("navigation.destinations.stats")}</MiniTitle> : null}
      <View style={styles.period}>
        <Text numberOfLines={1} style={styles.periodName}>
          {period}
        </Text>
        <Icon name="chevron-down" size={5} color={colors.text.secondary} />
        {children}
      </View>
    </View>
  );
}

/** A total over its bars, which rise over the first half of image `index`. */
function Total({
  clock,
  index,
  layout,
  total,
  bars
}: {
  clock: SharedValue<number>;
  index: number;
  layout: Layout;
  total: string;
  bars: readonly number[];
}) {
  const styles = useStyles();
  const phone = layout === "mobile";
  const rising = useAnimatedStyle(() => ({
    transform: [{ scaleY: Math.min(1, frameProgress(clock.get(), index) * 2) }]
  }));
  return (
    <MiniList style={[styles.total, phone && styles.totalPhone]}>
      <Text numberOfLines={1} style={[styles.figure, phone && styles.figurePhone]}>
        {total}
      </Text>
      <Animated.View style={[styles.bars, phone && styles.barsPhone, rising]}>
        {bars.map((height, bar) => (
          <View key={bar} style={styles.column}>
            <View style={[styles.bar, { height: `${height}%` }, height === 0 && styles.barEmpty]} />
          </View>
        ))}
      </Animated.View>
    </MiniList>
  );
}

/** A means of payment and its share, which fills over the first half of the last image. */
function Share({
  clock,
  network,
  icon,
  percent,
  first,
  phone
}: (typeof SHARES)[number] & { clock: SharedValue<number>; first: boolean; phone: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const filling = useAnimatedStyle(() => ({
    transform: [{ scaleX: Math.min(1, frameProgress(clock.get(), 3) * 2) }]
  }));
  return (
    <View style={[styles.share, phone && styles.sharePhone, !first && styles.shareRule]}>
      {phone ? null : (
        <Icon name={icon} size={9} color={colors.text.secondary} style={styles.shareIcon} />
      )}
      <View style={styles.shareText}>
        <View style={styles.shareLine}>
          <Text numberOfLines={1} style={styles.shareName}>
            {t(`wallet.networks.${network}`)}
          </Text>
          <Text numberOfLines={1} style={styles.percent}>
            {formatPercent(percent, getDeviceLocale().languageTag)}
          </Text>
        </View>
        <View style={styles.track}>
          <Animated.View style={[styles.fill, { width: `${percent}%` }, filling]} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  phoneImage: { padding: 8 },
  tapRow: { right: 8, top: 1 },
  tapPeriod: { right: 6, top: -3 },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 15 },
  headPhone: { justifyContent: "center" },
  period: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    height: 15,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface
  },
  periodName: { ...sans(700), fontSize: 7, lineHeight: 10, color: colors.text.primary },
  total: { flex: 1, justifyContent: "space-between", paddingVertical: 7, paddingHorizontal: 8 },
  totalPhone: { paddingVertical: 6, paddingHorizontal: 5 },
  figure: {
    ...sans(700),
    fontSize: 13,
    lineHeight: 17,
    letterSpacing: -0.3,
    color: colors.text.primary
  },
  figurePhone: { fontSize: 8, lineHeight: 11 },
  bars: {
    flexDirection: "row",
    height: 66,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.subtle,
    transformOrigin: "bottom"
  },
  barsPhone: { height: 42 },
  column: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  bar: {
    width: "62%",
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    backgroundColor: palette.orange
  },
  barEmpty: { minHeight: 1.5, backgroundColor: colors.background.subtle },
  share: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 7
  },
  sharePhone: { minHeight: 25, paddingHorizontal: 5 },
  shareRule: { borderTopWidth: 1, borderTopColor: colors.border.faint },
  shareIcon: { width: 10, textAlign: "center" },
  shareText: { flex: 1, minWidth: 0, gap: 3 },
  shareLine: { flexDirection: "row", justifyContent: "space-between", gap: 2 },
  shareName: {
    ...sans(600),
    flexShrink: 1,
    fontSize: 8.5,
    lineHeight: 11,
    color: colors.text.primary
  },
  percent: { ...sans(500), fontSize: 7, lineHeight: 11, color: colors.text.secondary },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: colors.background.subtle
  },
  fill: { height: 4, borderRadius: 2, backgroundColor: palette.orange, transformOrigin: "left" }
}));
