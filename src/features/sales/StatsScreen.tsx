import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type AnimatedStyle
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { DiscreetProvider, Masked } from "@/components/ui/Discreet";
import { NAV_EASING } from "@/components/ui/easing";
import { Icon, type IconName } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { useLoadingScene } from "@/components/ui/LoadingScene";
import { Text } from "@/components/ui/Text";
import { unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import { ByAvatar, Failed, SyncStatus, useBusinessFace, Waiting } from "@/features/activity/parts";
import { SOURCE_ICONS } from "@/features/activity/format";
import { IntegrationAvatar } from "@/features/integrations/IntegrationAvatar";
import { calendarDate } from "@/features/invoices/invoices";
import { DockScrollView } from "@/features/navigation/dock-area";
import { useAmountUnit } from "@/features/settings/amount-unit";
import { useDeviceBankCardLink } from "@/features/tap-to-pay/device-link";
import { PosFrame } from "@/features/terminal/PosFrame";
import { usePosProfile } from "@/features/terminal/pos";
import type { DayRange } from "@/features/wallet/export/period";
import { useDiscreetChoice } from "@/features/wallet/useDiscreet";
import type { CurrencyParts } from "@/lib/locale/currency";
import { formatInteger } from "@/lib/locale/format";
import { ownerProfile } from "@/lib/terminal/model";
import {
  gutter,
  makeStyles,
  motion,
  radius,
  sans,
  space,
  TITLE_EM,
  tracking,
  type,
  useTheme
} from "@/theme";

import { amountParts, cellText, daysText, partsText, readTime, salesCount } from "./format";
import { salesBuckets, type SalesPeriod } from "./period";
import { PeriodPicker } from "./PeriodPicker";
import { DISC, IconDisc, SalesBreakdown, type BreakdownRow } from "./SalesBreakdown";
import { SalesChart } from "./SalesChart";
import {
  summarize,
  type Origin,
  type PaymentMethod,
  type SalesSummary,
  type Seller,
  type Share
} from "./summary";
import { useSales, type SalesResult } from "./useSales";

/** How far the figures move as a period gives way to another. */
const FIGURE_SLIDE = 8;

/**
 * "Statistics", the owner's: what the business sold over a period (useSales), its total, its sales
 * over time, and the share of each means of payment, seller and origin. Amounts follow "Currency
 * shown first" and "Discreet", as chosen for "Wallet"; the chart and the percentages stay. The
 * sales paid by bank card are told apart, never in the total (summary.ts). The period is today each
 * time the app opens.
 */
export function StatsScreen() {
  const { profile } = usePosProfile();
  // What was read is an account's, in a currency: nothing of it stays for another.
  return <Statistics key={`${ownerProfile(profile)?.walletId}:${profile.currency}`} />;
}

/** This month's days: what "Specific dates" starts from. */
function thisMonth(today: Date): DayRange {
  return {
    first: calendarDate(new Date(today.getFullYear(), today.getMonth(), 1)),
    last: calendarDate(today)
  };
}

function Statistics() {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const insets = useSafeAreaInsets();
  const { profile, digits, languageTag } = usePosProfile();
  const { currency } = profile;
  const unit = useAmountUnit();
  const discreet = useDiscreetChoice();
  const link = useDeviceBankCardLink(profile);
  const [chosen, setChosen] = useState<{ period: SalesPeriod; custom: DayRange }>(() => ({
    period: "today",
    custom: thisMonth(new Date())
  }));
  const { period, custom } = chosen;
  const { view, days, refresh, cardRecords } = useSales(period, custom);
  const result = view.state === "ready" ? view.result : null;
  const shown = useMemo(
    () => result && { result, ...summaryOf(result, { currency, digits, unit }) },
    [result, currency, digits, unit]
  );

  const name = t("navigation.destinations.stats");
  const waiting =
    view.state === "opening" || view.state === "syncing" || view.state === "reading"
      ? {
          scene: "wallet" as const,
          label: t(
            view.state === "opening"
              ? "wallet.opening"
              : view.state === "syncing"
                ? "wallet.syncingWallet"
                : "sales.reading"
          ),
          testID: "stats-loading"
        }
      : null;
  const loading = useLoadingScene(waiting);

  const refreshing = view.state === "ready" && view.refreshing;
  const canRefresh = view.state === "ready" && !refreshing;
  const at = result && readTime(result.readAt, new Date(), languageTag);
  const updated = at && (
    <Text singleLine style={styles.caption} testID="stats-updated">
      {at.day === null
        ? t("sales.updatedAt", { time: at.time })
        : t("sales.updatedOn", { date: at.day, time: at.time })}
    </Text>
  );
  const status = refreshing ? <SyncStatus syncing compact={!desktop} /> : updated;

  let body: ReactNode = null;
  if (view.state === "failed") {
    const { failure } = view;
    body = (
      <View style={styles.failed}>
        <Failed
          desktop={desktop}
          message={
            failure === "unread" || failure === "receiving"
              ? t(`walletExport.errors.${failure}`)
              : unlockFailureMessage(failure, t)
          }
          onRetry={view.onRetry}
          retrying={view.retrying}
          retryStyle={styles.centred}
          testID="stats-failed"
          retryTestID="stats-retry"
        />
      </View>
    );
  } else if (loading.scene) {
    body = <Waiting desktop={desktop} {...loading.scene} />;
  } else if (view.state === "ready" && shown && at) {
    body = (
      <Results
        period={period === "custom" ? `${custom.first}_${custom.last}` : period}
        shown={shown}
        status={status}
        takesCards={cardRecords || !!link}
        notice={
          view.refreshFailed && !refreshing ? (
            <Callout
              tone="warning"
              alert
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  loading={view.retrying}
                  onPress={view.onRetry}
                  testID="stats-stale-retry"
                >
                  {t("wallet.retry")}
                </Button>
              }
              testID="stats-stale"
            >
              {t("sales.stale", { time: at.day === null ? at.time : `${at.day} ${at.time}` })}
            </Callout>
          ) : null
        }
        desktop={desktop}
      />
    );
  }

  const picker = (
    <PeriodPicker
      period={period}
      days={days}
      custom={custom}
      onChange={(next, range) => setChosen({ period: next, custom: range })}
      desktop={desktop}
    />
  );
  const refreshAction = {
    icon: "arrows-rotate",
    label: t("sales.refresh"),
    onPress: refresh,
    disabled: !canRefresh,
    testID: "stats-refresh"
  } as const;
  const discreetAction = {
    icon: discreet.hidden ? "eye-slash" : "eye",
    label: t("wallet.discreet"),
    onPress: discreet.toggle,
    checked: discreet.hidden,
    testID: "stats-discreet"
  } as const;
  return (
    <DiscreetProvider value={{ hidden: discreet.hidden, label: t("wallet.hiddenAmount") }}>
      {desktop ? (
        <View style={[styles.screen, { paddingTop: insets.top }]} testID="stats">
          <View style={styles.header}>
            <Text accessibilityRole="header" style={styles.title}>
              {name}
            </Text>
            <View style={styles.aside}>
              {status}
              <View style={styles.actions}>
                <IconButton {...refreshAction} size={17} />
                <IconButton {...discreetAction} size={17} />
              </View>
              {picker}
            </View>
          </View>
          {body}
        </View>
      ) : (
        <PosFrame title={picker} trailing={[refreshAction, discreetAction]} flush="mobile">
          <View style={styles.flex} testID="stats">
            {body}
          </View>
        </PosFrame>
      )}
    </DiscreetProvider>
  );
}

function summaryOf(
  { sales, cardSales, days }: SalesResult,
  options: { currency: string; digits: number; unit: SalesSummary["unit"] }
) {
  const buckets = salesBuckets(days);
  return { buckets, summary: summarize({ sales, cardSales, buckets, ...options }) };
}

type Shown = { result: SalesResult } & ReturnType<typeof summaryOf>;

/**
 * The change of period, in place: what shows goes (its bars down, its figures out), then `period`
 * comes (its bars up, its figures in, its shares from the former's), as the first one does. The
 * same period read again takes its place at once. With Reduce Motion, each period only fades in.
 */
function useSwap(period: string, shown: Shown) {
  const reduceMotion = useReducedMotion();
  const [stage, setStage] = useState<{ period: string; shown: Shown; before: Shown | null }>({
    period,
    shown,
    before: null
  });
  const leaving = stage.period !== period;
  if (!leaving && stage.shown !== shown) setStage({ ...stage, shown });
  const grown = useSharedValue(reduceMotion ? 1 : 0);
  const figure = useSharedValue(0);
  const slide = useSharedValue(reduceMotion ? 0 : FIGURE_SLIDE);

  useEffect(() => {
    if (!leaving) return;
    const next = () => setStage((last) => ({ period, shown, before: last.shown }));
    const out = { duration: motion.salesOut, reduceMotion: ReduceMotion.Never };
    if (!reduceMotion) {
      grown.set(withTiming(0, out));
      figure.set(withTiming(0, out));
      slide.set(withTiming(-FIGURE_SLIDE, out));
    }
    const timer = setTimeout(next, reduceMotion ? 0 : motion.salesOut);
    return () => clearTimeout(timer);
  }, [leaving, period, shown, reduceMotion, grown, figure, slide]);

  const arrived = stage.period;
  useEffect(() => {
    // Also once the period leaving is chosen again before it is gone.
    if (leaving) return;
    const fade = {
      duration: reduceMotion ? motion.loadingArrival : motion.salesFigures,
      easing: Easing.out(Easing.cubic),
      reduceMotion: ReduceMotion.Never
    };
    figure.set(0);
    figure.set(withTiming(1, fade));
    if (reduceMotion) return;
    slide.set(FIGURE_SLIDE);
    slide.set(withTiming(0, fade));
    grown.set(0);
    grown.set(
      withTiming(1, {
        duration: motion.salesBars,
        easing: NAV_EASING,
        reduceMotion: ReduceMotion.Never
      })
    );
  }, [arrived, leaving, reduceMotion, grown, figure, slide]);

  const figures = useAnimatedStyle(() => ({
    opacity: figure.get(),
    transform: [{ translateY: slide.get() }]
  }));
  return { ...stage, leaving, grown, figures };
}

function Results({
  period,
  shown: latest,
  status,
  takesCards,
  notice,
  desktop
}: {
  period: string;
  shown: Shown;
  /** When they were read, or that they are being read again. */
  status: ReactNode;
  takesCards: boolean;
  notice: ReactNode;
  desktop: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const { languageTag } = usePosProfile();
  const business = useBusinessFace();
  const swap = useSwap(period, latest);
  const { shown, before, leaving, grown, figures } = swap;
  const { summary, buckets, result } = shown;
  // The cell chosen, of the period it was chosen in.
  const [picked, setPicked] = useState<{ period: string; index: number } | null>(null);
  const selected = picked?.period === swap.period && !leaving ? picked.index : null;
  const select = (index: number | null) =>
    setPicked(index === null ? null : { period: swap.period, index });

  const parts = (amount: bigint) => amountParts(amount, summary.unit, summary, languageTag);
  const sats = (amount: bigint) => amountParts(amount, "sats", summary, languageTag);
  const inSats = summary.unit === "sats";
  const count = (value: number) => formatInteger(value, languageTag);

  const cards =
    summary.cardApart || (summary.cardUnknown && takesCards) ? (
      <Tile
        label={summary.cardApart ? t("sales.cardApart") : t("activity.bankCard.label")}
        figures={figures}
        testID="stats-cards"
      >
        {summary.cardApart ? (
          summary.cardApart.sums.map((sum, index, { length }) => (
            <View key={sum.currency} style={styles.figureLine}>
              <Figure
                parts={amountParts(sum.minor, "fiat", sum, languageTag)}
                style={styles.figure}
              />
              {index === length - 1 ? (
                <Text numberOfLines={1} style={[styles.unit, styles.beside]}>
                  {salesCount(t, summary.cardApart!.count, languageTag)}
                </Text>
              ) : null}
            </View>
          ))
        ) : (
          <Text style={styles.cardUnknown}>{t("sales.cardUnknown")}</Text>
        )}
      </Tile>
    ) : null;

  if (summary.count === 0) {
    return (
      <View style={[styles.empty, desktop && styles.emptyDesktop]}>
        {notice}
        <View style={styles.emptyCentre}>
          <View style={styles.emptyTexts}>
            <Text style={styles.emptyText} testID="stats-empty">
              {t("sales.empty")}
            </Text>
            {desktop ? null : status}
          </View>
          {cards ? <View style={styles.emptyCards}>{cards}</View> : null}
        </View>
      </View>
    );
  }

  const received = !inSats ? (
    <Tile label={t("sales.received")} figures={figures} testID="stats-received">
      <Figure parts={sats(summary.totalSats)} small style={styles.figure} />
    </Tile>
  ) : summary.totalMinor !== null ? (
    <Tile
      label={t("sales.value", { currency: summary.currency })}
      figures={figures}
      testID="stats-received"
    >
      <Figure
        parts={amountParts(summary.totalMinor, "fiat", summary, languageTag)}
        style={styles.figure}
      />
    </Tile>
  ) : null;
  const counted = (
    <Tile label={t("sales.count")} figures={figures} testID="stats-count">
      <Text numberOfLines={1} style={styles.figure}>
        {count(summary.count)}
      </Text>
    </Tile>
  );
  const unvalued = summary.unvalued ? (
    <View style={styles.note} testID="stats-unvalued">
      <Icon name="circle-exclamation" size={13} color={colors.text.secondary} />
      <Text style={[styles.caption, styles.noteText]}>
        {t("sales.unvalued", {
          count: summary.unvalued.count,
          formatted: count(summary.unvalued.count)
        })}
      </Text>
    </View>
  ) : null;
  const chart = (
    <SalesChart
      summary={summary}
      unit={buckets.unit}
      grown={grown}
      figures={figures}
      desktop={desktop}
      selected={selected}
      onSelect={select}
    />
  );

  const rows = <Key,>(
    shares: readonly Share<Key>[],
    former: readonly Share<Key>[] | undefined,
    describe: (key: Key) => Pick<BreakdownRow, "id" | "disc" | "name">
  ): BreakdownRow[] =>
    shares.map(({ key, amount, percent }) => {
      const row = describe(key);
      const old = former?.find((share) => describe(share.key).id === row.id);
      return {
        ...row,
        amount: partsText(parts(amount)),
        percent,
        share: shareOf(amount, summary),
        before: old && before ? shareOf(old.amount, before.summary) : 0
      };
    });
  const methodRow = (method: PaymentMethod) => ({
    id: method,
    disc: <IconDisc icon={METHOD_ICONS[method]} />,
    name: method === "other" ? t("sales.other") : t(`wallet.networks.${method}`)
  });
  const sellerRow = (seller: Seller) => {
    switch (seller.kind) {
      case "you":
      case "member":
        return {
          id: seller.kind === "you" ? "you" : `member:${seller.id}`,
          disc: <ByAvatar by={seller} business={business} size={DISC} />,
          name: seller.kind === "you" ? t("activity.you") : seller.name
        };
      case "integrations":
        return {
          id: "integrations",
          disc: <IntegrationAvatar size={DISC} />,
          name: t("navigation.destinations.integrations")
        };
      case "none":
        return {
          id: "none",
          disc: (
            <View style={styles.nobody}>
              <Text style={styles.nobodyText}>–</Text>
            </View>
          ),
          name: t("sales.nobody")
        };
    }
  };
  const originRow = (origin: Origin) => {
    if (origin.kind !== "integration") {
      return {
        id: origin.kind,
        disc: <IconDisc icon={SOURCE_ICONS[origin.kind]} />,
        name:
          origin.kind === "pos"
            ? t("activity.sources.pos")
            : origin.kind === "link"
              ? t("sales.invoices")
              : t("paymentPages.title")
      };
    }
    return {
      id: `integration:${origin.by?.id ?? ""}`,
      disc: <IntegrationAvatar size={DISC} platform={origin.by?.platform} />,
      name: origin.by?.name ?? t("activity.sources.integration")
    };
  };
  const old = before?.summary;
  const breakdowns = [
    {
      id: "methods",
      title: t("sales.methods"),
      rows: rows(summary.methods, old?.methods, methodRow)
    },
    // One seller, or one origin: the total already tells it.
    {
      id: "sellers",
      title: t("sales.sellers"),
      rows: rows(summary.sellers, old?.sellers, sellerRow)
    },
    {
      id: "origins",
      title: t("sales.origins"),
      rows: rows(summary.origins, old?.origins, originRow)
    }
  ]
    .filter(({ id, rows: listed }) => id === "methods" || listed.length > 1)
    .map(({ id, ...breakdown }) => (
      <View key={id} style={desktop && styles.tileFill}>
        <SalesBreakdown
          {...breakdown}
          grown={grown}
          leaving={leaving}
          figures={figures}
          testID={`stats-${id}`}
        />
      </View>
    ));

  // A touch beside the bars lets go of the one chosen.
  const beside = {
    accessible: false,
    tabIndex: -1,
    onPress: () => select(null),
    style: styles.stack,
    testID: "stats-beside"
  } as const;
  if (desktop) {
    return (
      <ScrollView contentContainerStyle={styles.desktopContent} testID="stats-results">
        <Pressable {...beside}>
          {notice}
          {unvalued}
          <View style={styles.tiles}>
            <Tile label={t("sales.total")} figures={figures} testID="stats-total">
              <Figure parts={parts(summary.total)} small={inSats} style={styles.figure} />
            </Tile>
            {counted}
            {received}
            {cards}
          </View>
          <View style={[styles.card, styles.chartCard]}>{chart}</View>
          <View style={styles.tiles}>{breakdowns}</View>
        </Pressable>
      </ScrollView>
    );
  }

  const cell = selected === null ? null : (summary.cells[selected] ?? null);
  return (
    <DockScrollView
      style={styles.flex}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      testID="stats-results"
    >
      <Pressable {...beside}>
        {notice}
        {unvalued}
        <View style={[styles.card, styles.hero]} testID="stats-total">
          <View style={styles.heroHead}>
            <Text numberOfLines={1} style={styles.label}>
              {cell ? cellText(t, cell, buckets.unit, languageTag) : t("sales.total")}
            </Text>
            {status}
          </View>
          <Animated.View style={[styles.start, figures]}>
            <Figure parts={parts(cell?.amount ?? summary.total)} small style={styles.heroFigure} />
          </Animated.View>
          <Text numberOfLines={1} style={[styles.caption, styles.heroDays]}>
            {cell ? salesCount(t, cell.count, languageTag) : daysText(t, result.days, languageTag)}
          </Text>
          {chart}
        </View>
        <View style={styles.tiles}>
          {counted}
          {received ? <View style={styles.wide}>{received}</View> : null}
        </View>
        {cards ? <View style={styles.tiles}>{cards}</View> : null}
        {breakdowns}
      </Pressable>
    </DockScrollView>
  );
}

/** `amount` in percent of the total, to two decimals: a bar's length, never written. */
function shareOf(amount: bigint, { total }: SalesSummary): number {
  return total === 0n ? 0 : Number((amount * 10_000n) / total) / 100;
}

const METHOD_ICONS: Record<PaymentMethod, IconName> = {
  lightning: "bolt",
  bitcoin: "bitcoin",
  spark: "right-left",
  other: "ellipsis"
};

function Tile({
  label,
  figures,
  children,
  testID
}: {
  label: string;
  figures: AnimatedStyle<ViewStyle>;
  children: ReactNode;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.card, styles.tile]} testID={testID}>
      <Text numberOfLines={1} style={styles.label}>
        {label}
      </Text>
      <Animated.View style={figures}>{children}</Animated.View>
    </View>
  );
}

/** An amount, masked by "Discreet"; `small`: its currency smaller and grey. */
function Figure({
  parts,
  small = false,
  style
}: {
  parts: CurrencyParts;
  small?: boolean;
  style: { fontSize?: number };
}) {
  const styles = useStyles();
  const unit = small && [styles.unit, style.fontSize === HERO_FIGURE && styles.heroUnit];
  return (
    <Masked style={styles.start}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={style}>
        {parts.before ? <Text style={unit}>{parts.before}</Text> : null}
        {parts.figure}
        {parts.after ? <Text style={unit}>{parts.after}</Text> : null}
      </Text>
    </Masked>
  );
}

const HERO_FIGURE = 32;

const useStyles = makeStyles(({ colors, shadow }) => ({
  flex: { flex: 1, minHeight: 0 },
  screen: { flex: 1, backgroundColor: colors.background.app },
  // As the other destinations' (src/features/activity/views.tsx).
  header: {
    height: 108,
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 22,
    paddingTop: 30,
    paddingHorizontal: 38,
    paddingBottom: 22,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.subtle
  },
  title: {
    ...sans(700),
    fontSize: 26,
    letterSpacing: tracking(TITLE_EM, 26),
    color: colors.text.primary
  },
  // Its 44 px controls centred on the title's line.
  aside: {
    height: 44,
    marginBottom: -3,
    flexDirection: "row",
    alignItems: "center",
    gap: space[5]
  },
  actions: { flexDirection: "row", gap: space[1] },
  caption: {
    ...sans(500),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  failed: { flex: 1, paddingHorizontal: gutter },
  centred: { alignSelf: "center" },
  empty: { flex: 1, padding: gutter },
  emptyDesktop: { paddingHorizontal: space[11] },
  emptyCentre: { flex: 1, alignItems: "center", justifyContent: "center", gap: space[8] },
  emptyTexts: { alignItems: "center", gap: space[2] },
  emptyText: { ...sans(600), fontSize: type.label, color: colors.text.secondary },
  emptyCards: { flexDirection: "row", width: 280, maxWidth: "100%" },
  desktopContent: {
    paddingTop: space[8],
    paddingHorizontal: space[11],
    paddingBottom: space[9]
  },
  content: { paddingTop: space[2], paddingHorizontal: gutter, paddingBottom: space[7] },
  stack: { gap: 14, cursor: "auto" },
  card: {
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card
  },
  chartCard: { padding: space[7] },
  tiles: { flexDirection: "row", gap: 14 },
  tileFill: { flex: 1, minWidth: 0 },
  wide: { flex: 1.3, minWidth: 0, flexDirection: "row" },
  tile: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
    paddingVertical: 16,
    paddingHorizontal: 18
  },
  label: {
    ...sans(600),
    flexShrink: 1,
    fontSize: type.fieldLabel,
    color: colors.text.secondary
  },
  start: { alignSelf: "flex-start", maxWidth: "100%" },
  figureLine: {
    flexDirection: "row",
    alignItems: "flex-end",
    flexWrap: "wrap",
    columnGap: space[2]
  },
  figure: {
    ...sans(700),
    fontSize: 20,
    lineHeight: 30,
    letterSpacing: tracking(TITLE_EM, 20),
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  unit: { ...sans(600), fontSize: 13, letterSpacing: 0, color: colors.text.secondary },
  // On the baseline of the 20 px figure it follows.
  beside: { lineHeight: 24 },
  cardUnknown: {
    ...sans(500),
    fontSize: 13,
    lineHeight: 30,
    color: colors.text.secondary
  },
  note: { flexDirection: "row", alignItems: "center", gap: space[4], paddingHorizontal: space[2] },
  noteText: { flex: 1, minWidth: 0 },
  hero: { paddingVertical: 16, paddingHorizontal: 18 },
  heroHead: {
    minHeight: 26,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[5]
  },
  heroFigure: {
    ...sans(700),
    fontSize: HERO_FIGURE,
    lineHeight: 42,
    letterSpacing: -1,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  heroUnit: { fontSize: 15 },
  heroDays: { marginBottom: 14 },
  nobody: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  },
  nobodyText: { ...sans(700), fontSize: type.body, color: colors.text.primary }
}));
