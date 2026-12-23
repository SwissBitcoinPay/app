import { useEffect, useState, type ReactNode, type Ref } from "react";
import { StyleSheet, View, type ViewInstance } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { lightTheme, makeStyles, motion, palette, qr, radius, ThemeContext } from "@/theme";

import { BlurredQr } from "./BlurredQr";
import { CODE_CHANGE_EASING, NAV_EASING } from "./easing";
import type { QrMark } from "./qr-modules";
import { QrPlate } from "./QrPlate";
import { outOfReach } from "./reach";
import { Spinner } from "./Spinner";

/**
 * Fades of the code's arrival, and of its blur once its payment is seen, kept with Reduce Motion
 * (only movement is dropped).
 */
const CODE_IN = {
  duration: motion.sheet,
  easing: Easing.out(Easing.cubic),
  reduceMotion: ReduceMotion.Never
};
const SPINNER_OUT = { duration: motion.fast, reduceMotion: ReduceMotion.Never };

/**
 * A change of code, 360 ms in all: the code left fades out, the new one fades in a little after,
 * then its mark pops in (QrMarkDisc). With Reduce Motion, one fades into the other.
 */
const CHANGE = { codeOut: 120, codeInDelay: 80, codeIn: 180 };

/** A notice's size as it starts to come in. */
const NOTICE_FROM = 0.96;

/** A code as drawn ("" for none): `id` tells apart those a change of `mark` put in place. */
type DrawnCode = { id: number; value: string; mark: QrMark | null };

/**
 * The place of a payment code's plate (the point of sale's invoice screen, the payer's page of a
 * payment link). Without a code (an invoice being created), a plate of the same size with a
 * spinner, shown at once (no delay); nothing jumps when the
 * code comes. The code's plate then fades in under it, as the spinner fades out (drawn after the
 * code, so that it stays over a blurred one). `blurred`, while a payment seen is being checked: the
 * code stays, a blurred copy fades in over it and the spinner over both; they fade out again if the
 * payment does not count. A code that arrives blurred (shown again once the next invoice was being
 * asked) comes with its blurred copy already over it: never seen sharp. `ended`, without a code:
 * drawn instead of the spinner, nothing being awaited in the plate itself (the point of sale's
 * request ended: charge.tsx). `notice`, with a code: drawn over the whole
 * plate, its code blurred under it, without the spinner (a card refused: charge.tsx); `blurred`
 * prevails, a payment seen being what matters then. `mark`: the one network the code carries
 * (QrPlate). Another one (the point of sale's choice of code) makes the code left give way to the
 * new one, the plate still; a new code of the same mark takes its place at once.
 */
export function CodePlate({
  value,
  size,
  mark = null,
  blurred = false,
  faded = false,
  ended,
  notice,
  testID,
  plateRef
}: {
  value: string | null;
  size: number;
  mark?: QrMark | null;
  blurred?: boolean;
  /** Its code's modules faded, its plate as it is (QrPlate's `faded`). */
  faded?: boolean;
  /** What the plate says without a code, in place of the spinner. */
  ended?: ReactNode;
  /** What covers the plate and its code, while it is not `blurred` (its own blur). */
  notice?: ReactNode;
  /** The plate's, with or without its code. */
  testID?: string;
  /** The plate itself, to measure where it is (the point of sale's paid arrival, PaidArrival.tsx). */
  plateRef?: Ref<ViewInstance>;
}) {
  const styles = useStyles();
  const still = useReducedMotion();
  const shown = value !== null;
  const veiled = shown && blurred;
  const noticed = shown && !blurred && notice !== undefined;
  const [drawn, setDrawn] = useState<DrawnCode>({ id: 0, value: value ?? "", mark });
  const [left, setLeft] = useState<DrawnCode | null>(null);
  if ((value ?? "") !== drawn.value || mark !== drawn.mark) {
    const changed = shown && drawn.value !== "" && mark !== drawn.mark;
    setLeft(changed ? drawn : null);
    setDrawn({ id: drawn.id + (changed ? 1 : 0), value: value ?? "", mark });
  }
  // Under the spinner, or under the notice.
  const covered = veiled || noticed;
  const closed = !shown && ended !== undefined;
  const waiting = (!shown && !closed) || veiled;
  // The spinner and the blurred copy outlive what they show by their fade.
  const [spinning, setSpinning] = useState(waiting);
  if (waiting && !spinning) setSpinning(true);
  // No code, and nothing to wait for: `ended` in its place at once, as the code left.
  if (closed && spinning) setSpinning(false);
  // So does the notice, by its own.
  const [lastNotice, setLastNotice] = useState(noticed ? notice : undefined);
  if (noticed && notice !== lastNotice) setLastNotice(notice);
  if (!shown && lastNotice !== undefined) setLastNotice(undefined);
  const [blurring, setBlurring] = useState(covered);
  if (covered && !blurring) setBlurring(true);
  // No code, nothing to blur.
  if (!shown && blurring) setBlurring(false);
  // Mounted with the code already there (the layout switched between mobile and desktop): shown
  // as it was, without fading in again.
  const spinnerOpacity = useSharedValue(waiting ? 1 : 0);
  const codeOpacity = useSharedValue(shown ? 1 : 0);
  const blurOpacity = useSharedValue(covered ? 1 : 0);

  useEffect(() => {
    if (!shown) {
      spinnerOpacity.set(1);
      codeOpacity.set(0);
      blurOpacity.set(0);
      return;
    }
    // Not fully shown yet: its blurred copy, inside it, would fade in with it and leave the sharp
    // code seen (and scannable) through it meanwhile.
    const arriving = codeOpacity.get() < 1;
    codeOpacity.set(withTiming(1, CODE_IN));
    if (covered) {
      blurOpacity.set(arriving ? 1 : withTiming(1, CODE_IN));
    } else {
      blurOpacity.set(
        withTiming(0, SPINNER_OUT, (finished) => {
          if (finished) scheduleOnRN(setBlurring, false);
        })
      );
    }
    if (veiled) {
      spinnerOpacity.set(withTiming(1, CODE_IN));
    } else {
      spinnerOpacity.set(
        withTiming(0, SPINNER_OUT, (finished) => {
          if (finished) scheduleOnRN(setSpinning, false);
        })
      );
    }
    return () => {
      cancelAnimation(codeOpacity);
      cancelAnimation(spinnerOpacity);
      cancelAnimation(blurOpacity);
    };
  }, [shown, veiled, covered, codeOpacity, spinnerOpacity, blurOpacity]);

  const spinnerStyle = useAnimatedStyle(() => ({ opacity: spinnerOpacity.get() }));
  const codeStyle = useAnimatedStyle(() => ({ opacity: codeOpacity.get() }));
  const blurStyle = useAnimatedStyle(() => ({ opacity: blurOpacity.get() }));
  const plate = size + qr.quietZone * 2;
  return (
    <View ref={plateRef} style={[styles.plate, { width: plate, height: plate }]} testID={testID}>
      {shown ? (
        // Blurred, the code is no longer offered: screen readers hear what the screen waits for, or
        // the notice.
        <Animated.View
          testID="qr-code"
          aria-hidden={covered}
          style={[StyleSheet.absoluteFill, codeStyle]}
        >
          <QrPlate
            key={drawn.id}
            value={value}
            size={size}
            faded={faded}
            mark={mark}
            markPops={left !== null && !still}
          />
          {left ? (
            <LeftCode key={left.id} code={left} size={size} onGone={() => setLeft(null)} />
          ) : null}
          {blurring ? (
            <Animated.View testID="qr-blurred" style={[StyleSheet.absoluteFill, blurStyle]}>
              <BlurredQr value={value} size={size} mark={mark} />
            </Animated.View>
          ) : null}
        </Animated.View>
      ) : null}
      {closed ? ended : null}
      {/* Over the code's white plate (QrPlate, the same in both themes): in the light theme. */}
      <ThemeContext value={lightTheme}>
        {lastNotice !== undefined ? (
          <NoticeFade shown={noticed} onGone={() => setLastNotice(undefined)}>
            {lastNotice}
          </NoticeFade>
        ) : null}
        {/* After the code: drawn over it while it is blurred. */}
        {spinning ? (
          <Animated.View style={spinnerStyle}>
            <Spinner testID="qr-spinner" />
          </Animated.View>
        ) : null}
      </ThemeContext>
    </View>
  );
}

/**
 * A notice over the whole plate: it comes in fading and growing into place (fading only with Reduce
 * Motion), and fades out once no longer `shown`, out of reach. `onGone`: it is gone.
 */
function NoticeFade({
  shown,
  onGone,
  children
}: {
  shown: boolean;
  onGone: () => void;
  children: ReactNode;
}) {
  const still = useReducedMotion();
  const opacity = useSharedValue(0);
  const scale = useSharedValue(still ? 1 : NOTICE_FROM);
  useEffect(() => {
    const fade = { duration: motion.fast, reduceMotion: ReduceMotion.Never };
    if (shown) {
      const arrival = still
        ? fade
        : { duration: motion.sheet, easing: NAV_EASING, reduceMotion: ReduceMotion.Never };
      opacity.set(withTiming(1, arrival));
      scale.set(withTiming(1, arrival));
      return;
    }
    opacity.set(
      withTiming(0, fade, (finished) => {
        if (finished) scheduleOnRN(onGone);
      })
    );
    // `onGone` is the plate's, the same at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, still, opacity, scale]);
  const style = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }]
  }));
  return (
    <Animated.View
      {...outOfReach(!shown)}
      style={[StyleSheet.absoluteFill, { pointerEvents: shown ? "auto" : "none" }, style]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * The code left by a change of code, over the new one: it fades out, and the white under it, which
 * holds the new code back, a little after. `onGone`: both are gone.
 */
function LeftCode({ code, size, onGone }: { code: DrawnCode; size: number; onGone: () => void }) {
  const styles = useStyles();
  const still = useReducedMotion();
  const codeOpacity = useSharedValue(1);
  const whiteOpacity = useSharedValue(still ? 0 : 1);
  useEffect(() => {
    const fade = (duration: number) => ({
      duration,
      easing: CODE_CHANGE_EASING,
      reduceMotion: ReduceMotion.Never
    });
    const gone = (finished?: boolean) => {
      "worklet";
      if (finished) scheduleOnRN(onGone);
    };
    if (still) {
      codeOpacity.set(withTiming(0, fade(motion.fast), gone));
    } else {
      codeOpacity.set(withTiming(0, fade(CHANGE.codeOut)));
      whiteOpacity.set(
        withDelay(CHANGE.codeInDelay, withTiming(0, fade(CHANGE.codeIn), gone), ReduceMotion.Never)
      );
    }
    return () => {
      cancelAnimation(codeOpacity);
      cancelAnimation(whiteOpacity);
    };
    // Once: each change of code mounts another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const codeStyle = useAnimatedStyle(() => ({ opacity: codeOpacity.get() }));
  const whiteStyle = useAnimatedStyle(() => ({ opacity: whiteOpacity.get() }));
  return (
    <View aria-hidden style={[StyleSheet.absoluteFill, styles.left]} testID="qr-left">
      <Animated.View style={[StyleSheet.absoluteFill, styles.white, whiteStyle]} />
      <Animated.View style={codeStyle}>
        <QrPlate value={code.value} size={size} mark={code.mark} />
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  plate: {
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    alignItems: "center",
    justifyContent: "center"
  },
  left: { pointerEvents: "none" },
  white: { backgroundColor: palette.white, borderRadius: radius.lg }
}));
