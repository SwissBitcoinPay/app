import type { TFunction } from "i18next";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming
} from "react-native-reanimated";

import { SHEET_EASING } from "@/components/ui/easing";
import { Icon } from "@/components/ui/Icon";
import { withPulse } from "@/components/ui/pulse";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatInteger } from "@/lib/locale/format";
import type { PacePause } from "@/lib/onchain/pace";
import { makeStyles, motion, radius, sans, space, tracked, type, useTheme } from "@/theme";

import type { LegacyTransferPhase } from "./useLegacyTransfer";

/*
 * A transfer of the v2 wallet while it runs (useLegacyTransfer's `running`): its look reads the
 * wallet's addresses, or waits a pause (the explorer refused, or is silent: transfer.ts), then goes
 * on by itself. How many addresses are left is not known until the end (the gap of unused ones), so
 * the bar never says a share while it reads: a segment crosses it. During a pause it fills up to the
 * pause's end. "Wallet" and "Type my 12 words" show it in a box of the warning's tone
 * (TransferProgress); the migration's last screen, as its step (end-steps.tsx, MigrationTimeline).
 */

type Running = Extract<LegacyTransferPhase, { phase: "running" }>;

/** "m:ss" of the time left, rounded up: "0:40" until 39 s are left; never negative. */
export function pauseClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * What a transfer running says: reading, its title alone, then past LONG_TRANSFER_MS how many
 * addresses it read and that it may take minutes; paused, when it goes on and why.
 */
export function transferProgressText(
  t: TFunction,
  state: Running,
  languageTag: string
): { title: string; caption?: string } {
  if (state.pause) {
    return {
      title: t("migration.transfer.paused", { time: pauseClock(state.pause.until - state.now) }),
      caption: t(
        state.pause.reason === "silent"
          ? "migration.transfer.silentBody"
          : "migration.transfer.pausedBody"
      )
    };
  }
  const title = t("migration.transfer.running");
  if (!state.long) return { title };
  const long = t("migration.transfer.runningLong");
  if (state.read === 0) return { title, caption: long };
  const read = t("migration.transfer.read", {
    count: state.read,
    formatted: formatInteger(state.read, languageTag)
  });
  return { title, caption: `${read} ${long}` };
}

/** A pause as screen readers are told it: seconds waited of the pause's. */
export function pauseValue(
  pause: PacePause | null,
  now: number
): { min: number; max: number; now: number } | undefined {
  if (!pause) return undefined;
  const max = Math.round((pause.until - pause.since) / 1000);
  return { min: 0, max, now: Math.min(max, Math.max(0, Math.round((now - pause.since) / 1000))) };
}

/** The share of `pause` gone at `now`, 0 to 1. */
function waited(pause: Pick<PacePause, "since" | "until">, now: number): number {
  const length = pause.until - pause.since;
  return length > 0 ? Math.min(1, Math.max(0, (now - pause.since) / length)) : 1;
}

// The panels' fades (Sheet's pages): kept with Reduce Motion, which drops movement, not fades.
const FADE_OUT = {
  duration: motion.sheetPageOut,
  easing: SHEET_EASING.out,
  reduceMotion: ReduceMotion.Never
};
const FADE_IN = {
  duration: motion.sheetPageIn,
  easing: SHEET_EASING.in,
  reduceMotion: ReduceMotion.Never
};

/** An opacity to `shown`: out at once, in a little after (once what it replaces went). */
function fadeTo(shown: boolean): number {
  return shown
    ? withDelay(motion.sheetPageInDelay, withTiming(1, FADE_IN), ReduceMotion.Never)
    : withTiming(0, FADE_OUT);
}

/**
 * `children` of `phase` (reading, paused): at a change, what shows fades out, then the new phase's
 * content takes its place (and its height) unseen, and fades in a little after. Within a phase,
 * its content changes in place (the time left, the addresses read).
 */
export function PhaseFade({
  phase,
  style,
  children
}: {
  phase: string;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const [shown, setShown] = useState({ phase, children });
  if (phase === shown.phase && children !== shown.children) setShown({ phase, children });
  const latest = useRef({ phase, children });
  useLayoutEffect(() => {
    latest.current = { phase, children };
  });
  const opacity = useSharedValue(1);
  // Fading out towards another phase.
  const leaving = useRef(false);

  useEffect(() => {
    if (phase === shown.phase) {
      // Back to the phase shown before it went: it fades in again.
      if (leaving.current) opacity.set(withTiming(1, FADE_IN));
      leaving.current = false;
      return;
    }
    leaving.current = true;
    opacity.set(fadeTo(false));
    const timer = setTimeout(() => {
      leaving.current = false;
      setShown(latest.current);
      opacity.set(fadeTo(true));
    }, motion.sheetPageOut);
    return () => clearTimeout(timer);
  }, [phase, shown.phase, opacity]);

  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View style={[style, fade]}>{shown.children}</Animated.View>;
}

/** The segment's share of the track while the look reads. */
const SEGMENT = 0.28;
/** One crossing of the segment, from just before the track to just past it. */
const CROSSING_MS = 1_100;
const CROSSING_EASING = Easing.bezier(0.4, 0, 0.2, 1);

/**
 * The bar of a transfer running, orange on `track`: reading, a segment crossing it again and again
 * (Reduce Motion: the whole bar pulses, still); paused, filled with the share of the pause gone,
 * up to its end (Reduce Motion: second by second, at each `now`). Each fades into the other.
 * Decorative: its owner tells screen readers the pause (pauseValue).
 */
export function TransferBar({
  pause,
  now,
  track
}: {
  pause: PacePause | null;
  now: number;
  track: string;
}) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const paused = pause !== null;
  const width = useSharedValue(0);
  const crossing = useSharedValue(0);
  const pulse = useSharedValue(1);
  const reading = useSharedValue(paused ? 0 : 1);
  const waiting = useSharedValue(paused ? 1 : 0);
  const filled = useSharedValue(pause ? waited(pause, now) : 0);

  useEffect(() => {
    reading.set(fadeTo(!paused));
    waiting.set(fadeTo(paused));
    if (paused) return;
    if (reduceMotion) {
      pulse.set(withPulse());
      return () => cancelAnimation(pulse);
    }
    crossing.set(0);
    crossing.set(withRepeat(withTiming(1, { duration: CROSSING_MS, easing: CROSSING_EASING }), -1));
    return () => cancelAnimation(crossing);
  }, [paused, reduceMotion, reading, waiting, pulse, crossing]);

  // Paused: from the share gone to the end, at the clock's pace.
  const since = pause?.since;
  const until = pause?.until;
  useEffect(() => {
    if (since === undefined || until === undefined || reduceMotion) return;
    const at = Date.now();
    filled.set(waited({ since, until }, at));
    filled.set(
      withTiming(1, {
        duration: Math.max(0, until - at),
        easing: Easing.linear,
        reduceMotion: ReduceMotion.Never
      })
    );
    return () => cancelAnimation(filled);
  }, [since, until, reduceMotion, filled]);
  useEffect(() => {
    if (since !== undefined && until !== undefined && reduceMotion) {
      filled.set(waited({ since, until }, now));
    }
  }, [since, until, now, reduceMotion, filled]);

  const segment = useAnimatedStyle(() => {
    const full = width.get();
    if (reduceMotion) return { width: full, opacity: reading.get() * pulse.get() };
    const length = full * SEGMENT;
    return {
      width: length,
      opacity: reading.get(),
      // From its own length before the track to 3.6 lengths after its start: just past the end.
      transform: [{ translateX: length * (4.6 * crossing.get() - 1) }]
    };
  });
  const fill = useAnimatedStyle(() => {
    const full = width.get();
    return {
      width: full,
      opacity: waiting.get(),
      transform: [{ translateX: -(1 - filled.get()) * full }]
    };
  });

  return (
    <View
      aria-hidden
      style={[styles.track, { backgroundColor: track }]}
      onLayout={(event) => width.set(event.nativeEvent.layout.width)}
    >
      <Animated.View style={[styles.fill, segment]} />
      <Animated.View style={[styles.fill, fill]} />
    </View>
  );
}

const DISC = 30;

/**
 * "Wallet" and "Type my 12 words": a transfer running, in a box of the warning's tone (it only
 * needs time): a disc (the Spinner while it reads, a clock in a dashed ring while paused), its
 * title, its bar, then what it says (transferProgressText). One progress bar for screen readers:
 * a pause counted, the reading not.
 */
export function TransferProgress({ state, testID }: { state: Running; testID?: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const { title, caption } = transferProgressText(t, state, languageTag);
  const tone = colors.warning;
  // The tone's ink at 20 %, as the Callout's rule.
  const rail = tone.fg + "33";
  const phase = state.pause ? "paused" : "reading";
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={caption ? `${title}. ${caption}` : title}
      accessibilityValue={pauseValue(state.pause, state.now)}
      style={[styles.box, { backgroundColor: tone.bg }]}
      testID={testID}
    >
      <PhaseFade phase={phase}>
        {state.pause ? (
          <View
            style={[styles.ring, { borderColor: tone.solid }]}
            testID={testID && `${testID}-paused`}
          >
            <Icon name="clock-regular" size={13} color={tone.fg} />
          </View>
        ) : (
          <Spinner size={DISC} rail={rail} />
        )}
      </PhaseFade>
      <View style={styles.body}>
        <PhaseFade phase={phase}>
          <Text style={[styles.title, { color: tone.fg }]}>{title}</Text>
        </PhaseFade>
        <View style={styles.spaced}>
          <TransferBar pause={state.pause} now={state.now} track={rail} />
        </View>
        <PhaseFade phase={phase}>
          {caption ? (
            <Text
              style={[styles.caption, styles.spaced, { color: tone.fg }]}
              testID={testID && `${testID}-caption`}
            >
              {caption}
            </Text>
          ) : null}
        </PhaseFade>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  box: {
    alignSelf: "stretch",
    flexDirection: "row",
    gap: 14,
    borderRadius: radius.md,
    padding: space[6]
  },
  ring: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    borderWidth: 2,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center"
  },
  body: { flex: 1, minWidth: 0, paddingTop: 4 },
  spaced: { marginTop: 8 },
  title: {
    ...sans(700),
    fontSize: type.action,
    letterSpacing: tracked.action,
    lineHeight: 22
  },
  caption: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    lineHeight: type.label * 1.45
  },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    borderRadius: 3,
    backgroundColor: colors.background.accent
  }
}));
