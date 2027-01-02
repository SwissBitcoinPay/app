import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  clamp,
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  type SharedValue
} from "react-native-reanimated";

import { Icon } from "@/components/ui/Icon";
import { usePulse } from "@/components/ui/pulse";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/components/ui/useEased";
import { INTEGRATION_LOT_SIZE, LOT_GAUGE_LOW } from "@/config/onchain";
import {
  control,
  makeStyles,
  motion,
  radius,
  sans,
  space,
  type,
  useTheme,
  type ThemeColors
} from "@/theme";

import type { AddressGaugeState } from "./useAddressGauges";

type Count = Extract<AddressGaugeState, { status: "read" }>;

const DIGIT_EASING = Easing.out(Easing.cubic);
/** A line of the gauge's texts: how far a digit rolls. */
const LINE = type.caption * 1.5;

/** The addresses of the lot counted, once full. */
function lotSize({ available, inUse, toRenew }: Count): number {
  return available + inUse + toRenew;
}

/** What a count says first: whether it is known to be current, being filled, then how low it is. */
export function gaugeLevel(gauge: Count): "stale" | "filling" | "empty" | "low" | "normal" {
  if (gauge.stale) return "stale";
  if (gauge.filling) return "filling";
  if (gauge.available === 0) return "empty";
  // A smaller lot (a payment page's) is low in the same proportion.
  const low = (LOT_GAUGE_LOW * lotSize(gauge)) / INTEGRATION_LOT_SIZE;
  return gauge.available < low ? "low" : "normal";
}

/** The colours of a count: its bar's, and its figure's. */
export function gaugeColors(gauge: Count, colors: ThemeColors): { fill: string; ink: string } {
  switch (gaugeLevel(gauge)) {
    case "stale":
      return { fill: colors.text.tertiary, ink: colors.text.secondary };
    case "filling":
      return { fill: colors.success.solid, ink: colors.text.primary };
    case "empty":
      return { fill: colors.danger.solid, ink: colors.danger.fg };
    case "low":
      return { fill: colors.background.accent, ink: colors.state.open.fg };
    case "normal":
      return { fill: colors.success.solid, ink: colors.success.fg };
  }
}

/**
 * "Integrations": how many of an integration's on-chain addresses its next orders can take, live, a
 * button that opens their detail (AddressGaugeSheet). On a phone, a strip under the integration's
 * name, what it says over the bar; in the desktop's table, a cell, what it says under it. Without
 * `onPress` (a payment page's, in a row that opens it, or in its panel), it only shows.
 */
export function AddressGauge({
  gauge,
  desktop,
  onPress,
  lightningOnly: lightningOnlyText,
  flush = false,
  testID
}: {
  gauge: AddressGaugeState;
  desktop: boolean;
  onPress?: () => void;
  /** What it says with no address available; what an integration's orders do by default. */
  lightningOnly?: string;
  /** The strip as wide as its parent, not under a row's name. */
  flush?: boolean;
  testID: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const count = gauge.status === "read" ? gauge : null;
  const level = count && gaugeLevel(count);
  const look = count && gaugeColors(count, colors);
  const figure =
    count && look ? (
      <View style={styles.figure}>
        {count.stale ? <Icon name="clock-regular" size={11} color={colors.text.secondary} /> : null}
        <View style={styles.digits}>
          <RollingNumber value={count.available} color={look.ink} />
          <Text style={styles.text}>{` / ${lotSize(count)}`}</Text>
        </View>
      </View>
    ) : gauge.status === "unread" ? (
      <View style={styles.figure}>
        <Icon name="triangle-exclamation" size={11} color={colors.warning.fg} />
        <Text style={[styles.text, styles.unread]}>{t("integrations.addresses.unread")}</Text>
      </View>
    ) : (
      <Text style={styles.text}>
        {t(
          gauge.status === "newer"
            ? "integrations.addresses.newer"
            : "integrations.addresses.reading"
        )}
      </Text>
    );
  const label = count
    ? t(
        count.stale
          ? "integrations.addresses.label.stale"
          : "integrations.addresses.label.available",
        { count: count.available, total: lotSize(count) }
      )
    : t(`integrations.addresses.label.${gauge.status as Exclude<typeof gauge.status, "read">}`);
  const lightningOnly =
    level === "empty" ? (lightningOnlyText ?? t("integrations.addresses.lightningOnly")) : null;

  if (desktop) {
    const note =
      level === "stale"
        ? t("integrations.addresses.staleShort")
        : level === "filling"
          ? t("integrations.addresses.fillingShort")
          : lightningOnly;
    return (
      <Frame
        label={note ? `${label}. ${note}` : label}
        onPress={onPress}
        style={styles.cell}
        testID={testID}
      >
        <View style={styles.cellLine}>
          <View style={styles.cellTrack}>
            <GaugeBar gauge={gauge} testID={`${testID}-bar`} />
          </View>
          {figure}
        </View>
        {note ? (
          <Text numberOfLines={2} style={[styles.text, level === "empty" && styles.alarm]}>
            {note}
          </Text>
        ) : null}
      </Frame>
    );
  }
  return (
    <>
      <Frame
        label={
          level === "filling" ? `${label}. ${t("integrations.addresses.fillingShort")}` : label
        }
        onPress={onPress}
        style={[styles.strip, flush && styles.flush]}
        testID={testID}
      >
        <View style={styles.stripLine}>
          <Text numberOfLines={1} style={[styles.text, styles.stripTitle]}>
            {t(
              level === null
                ? "integrations.addresses.title"
                : level === "stale"
                  ? "integrations.addresses.stale"
                  : level === "filling"
                    ? "integrations.addresses.filling"
                    : "integrations.addresses.available"
            )}
          </Text>
          {figure}
        </View>
        <GaugeBar gauge={gauge} testID={`${testID}-bar`} />
      </Frame>
      {lightningOnly ? (
        <Text style={[styles.text, styles.stripNote, flush && styles.flush]}>{lightningOnly}</Text>
      ) : null}
    </>
  );
}

/** The gauge's button, or its figure alone, read as one, without `onPress`. */
function Frame({
  label,
  onPress,
  style,
  testID,
  children
}: {
  label: string;
  onPress?: () => void;
  style: StyleProp<ViewStyle>;
  testID: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [style, pressed && styles.pressed]}
      testID={testID}
    >
      {children}
    </Pressable>
  ) : (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={style}
      testID={testID}
    >
      {children}
    </View>
  );
}

/** The bar's track: pulsing while the first read runs, an outline alone when nothing was read. */
function GaugeBar({ gauge, testID }: { gauge: AddressGaugeState; testID: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const pulse = usePulse(gauge.status === "reading");
  const pulseStyle = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  const width = useSharedValue(0);
  const known = gauge.status === "read";
  return (
    <Animated.View
      style={[styles.track, !known && gauge.status !== "reading" && styles.trackEmpty, pulseStyle]}
      onLayout={(event) => width.set(event.nativeEvent.layout.width)}
      testID={testID}
    >
      {known ? (
        <Fill
          share={gauge.available / lotSize(gauge)}
          color={gaugeColors(gauge, colors).fill}
          trackWidth={width}
          testID={`${testID}-fill`}
        />
      ) : null}
    </Animated.View>
  );
}

/** As wide as its track, slid out of it by what is missing. */
function Fill({
  share,
  color,
  trackWidth,
  testID
}: {
  share: number;
  color: string;
  trackWidth: SharedValue<number>;
  testID: string;
}) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const shown = useEased(share, { duration: motion.gauge, animate: !reduceMotion });
  const { from, progress, step } = useChange(color, color);
  const style = useAnimatedStyle(
    () => ({
      width: trackWidth.get(),
      backgroundColor: interpolateColor(progress.get() - step, [0, 1], [from, color]),
      transform: [{ translateX: (shown.get() - 1) * trackWidth.get() }]
    }),
    [from, color, step]
  );
  return <Animated.View style={[styles.fill, style]} testID={testID} />;
}

/**
 * The value before the last change of `key`, and how far that change is: `progress` goes from
 * `step` to `step` + 1. What shows first does not change: it is there.
 */
function useChange<T>(key: string, value: T, easing?: typeof DIGIT_EASING) {
  const [last, setLast] = useState({ key, value, from: value, count: 0 });
  if (last.key !== key) {
    setLast({ key, value, from: last.value, count: last.count + 1 });
  }
  const progress = useEased(last.count, { duration: motion.gauge, easing });
  return { from: last.from, progress, step: last.count - 1 };
}

/** A count whose digits roll to the next: up as it falls, down as it rises. */
function RollingNumber({ value, color }: { value: number; color: string }) {
  const styles = useStyles();
  const { from } = useChange(String(value), value);
  const lift = value === from ? 0 : value < from ? 1 : -1;
  const digits = Array.from(String(value));
  return (
    <View style={styles.digits}>
      {digits.map((digit, index) => (
        // By its place from the right: the units stay the units.
        <Digit key={digits.length - index} digit={digit} color={color} lift={lift} />
      ))}
    </View>
  );
}

function Digit({ digit, color, lift }: { digit: string; color: string; lift: number }) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const { from, progress, step } = useChange(`${digit}${color}`, { digit, color }, DIGIT_EASING);
  // A new colour alone fades in place, and everything does with Reduce Motion.
  const travel = reduceMotion || from.digit === digit ? 0 : lift * LINE;
  const entering = useAnimatedStyle(() => {
    const shown = clamp(progress.get() - step, 0, 1);
    return { opacity: shown, transform: [{ translateY: (1 - shown) * travel }] };
  }, [step, travel]);
  const leaving = useAnimatedStyle(() => {
    const shown = clamp(progress.get() - step, 0, 1);
    return { opacity: 1 - shown, transform: [{ translateY: -shown * travel }] };
  }, [step, travel]);
  return (
    <View style={styles.digit}>
      <Animated.View style={entering}>
        <Text style={[styles.text, styles.strong, { color }]}>{digit}</Text>
      </Animated.View>
      {step >= 0 ? (
        <Animated.View style={[styles.leaving, leaving]}>
          <Text style={[styles.text, styles.strong, { color: from.color }]}>{from.digit}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // Under the row of the integration's name, from where its texts start.
  strip: {
    minHeight: control.min,
    justifyContent: "center",
    gap: space[2],
    marginTop: -5,
    marginRight: space[5],
    marginBottom: 4,
    marginLeft: 52
  },
  stripLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[5]
  },
  stripTitle: { flexShrink: 1 },
  stripNote: {
    marginTop: -2,
    marginRight: space[5],
    marginBottom: 14,
    marginLeft: 52,
    color: colors.danger.fg
  },
  // In a panel, whose parts are already spaced.
  flush: { marginTop: 0, marginRight: 0, marginBottom: 0, marginLeft: 0 },
  cell: { minHeight: control.min, justifyContent: "center", gap: space[1] },
  cellLine: { flexDirection: "row", alignItems: "center", gap: space[5] },
  cellTrack: { width: 200, flexShrink: 1 },
  pressed: { opacity: 0.6 },
  text: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: LINE,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  strong: { ...sans(600) },
  alarm: { color: colors.danger.fg },
  unread: { color: colors.warning.fg },
  figure: { flexDirection: "row", flexShrink: 0, alignItems: "center", gap: 5 },
  digits: { flexDirection: "row" },
  digit: { overflow: "hidden" },
  leaving: { position: "absolute", top: 0, left: 0 },
  track: {
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.background.subtle,
    overflow: "hidden"
  },
  trackEmpty: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.border.subtle
  },
  fill: { height: 8, borderRadius: radius.pill }
}));
