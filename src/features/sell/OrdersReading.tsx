import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Text } from "@/components/ui/Text";
import { pauseClock, PhaseFade } from "@/features/migration/TransferProgress";
import { usePosProfile } from "@/features/terminal/pos";
import { formatInteger, formatPercent } from "@/lib/locale/format";
import { mtpOrdersPace } from "@/lib/mtpelerin/orders-pace";
import type { PacePause } from "@/lib/onchain/pace";
import { makeStyles, sans, type } from "@/theme";

import type { SellFlow } from "./flow";
import { Waiting, busyText } from "./parts";
import { useSecondsLeft } from "./SalePage";

const subscribePause = (listener: () => void) => mtpOrdersPace.subscribe(listener);
const getPause = () => mtpOrdersPace.paused();

/**
 * The wait for every order of the period (useOrders `loading`): the usual one, or how far the
 * reading is once it is a long one (orders-book.ts), which goes on when the page is left.
 */
export function OrdersReading({ flow }: { flow: SellFlow }) {
  const { t } = useTranslation();
  const progress = useSyncExternalStore(
    flow.subscribeOrdersProgress,
    flow.ordersProgress,
    flow.ordersProgress
  );
  const pause = useSyncExternalStore(subscribePause, getPause, getPause);
  if (progress === null) return <Waiting label={busyText(t, "reading")} />;
  // Never 100 % while it reads.
  const percent = Math.min(99, Math.floor(progress.share * 100));
  return <ReadingBar percent={percent} count={progress.orders} pause={pause} />;
}

/** The share read, the sales read, and why it waits when Mt Pelerin asked to, or is silent. */
function ReadingBar({
  percent,
  count,
  pause
}: {
  percent: number;
  count: number;
  pause: PacePause | null;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const phase = pause ? "paused" : "reading";
  const reading = t("sell.limits.reading");
  const read = t("sell.limits.read", { count, formatted: formatInteger(count, languageTag) });
  const why = t(
    pause === null
      ? "sell.limits.readingLong"
      : pause.reason === "silent"
        ? "sell.limits.silentBody"
        : "sell.limits.pausedBody"
  );
  return (
    <View testID="sell-orders-reading">
      <View style={styles.line}>
        <PhaseFade phase={phase} style={styles.titled}>
          {pause ? <Resuming until={pause.until} /> : <Text style={styles.title}>{reading}</Text>}
        </PhaseFade>
        <Text style={styles.title}>{formatPercent(percent, languageTag)}</Text>
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityLabel={reading}
        accessibilityValue={{ min: 0, max: 100, now: percent }}
      >
        <View style={[styles.fill, { width: `${percent}%` }]} />
      </View>
      <PhaseFade phase={phase}>
        <Text style={styles.caption}>{`${read} ${why}`}</Text>
      </PhaseFade>
    </View>
  );
}

/** "Resuming in 0:12", until `until` (Unix ms). */
function Resuming({ until }: { until: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const seconds = useSecondsLeft(Math.ceil(until / 1000));
  return (
    <Text style={styles.title}>
      {t("migration.transfer.paused", { time: pauseClock(seconds * 1000) })}
    </Text>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  line: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  titled: { flexShrink: 1 },
  title: {
    ...sans(700),
    fontSize: 15,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  track: {
    marginTop: 8,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.background.subtle,
    overflow: "hidden"
  },
  fill: { height: "100%", borderRadius: 3, backgroundColor: colors.background.accent },
  caption: { ...sans(500), marginTop: 8, fontSize: type.caption, color: colors.text.secondary }
}));
