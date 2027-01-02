import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import type { SymbolMoves } from "@/components/ui/AnimatedAmount";
import { outOfReach } from "@/components/ui/reach";
import { useEased } from "@/components/ui/useEased";
import { motion } from "@/theme";

/*
 * From a payment page's form to its sale's code: both are mounted, the sale over the form, and the
 * amount leads. The form's shrinks to the sale's place and size, its message turns into the sale's
 * note, the keypad and "Pay" sink, then the code, the wallet's button and the receipt rise. Only
 * transforms and opacities. With Reduce Motion, and when the sale shows no code to pay (an error,
 * a payment already), one fades into the other. The point of sale's keypad gives way to its charge
 * screen with the same moves (src/features/terminal/KeypadEntry.tsx).
 */

/** The point of sale's figure on the keypad's screen (76) to the payer page's (52). */
const FIGURE_SCALE = 52 / 76;
/** The sats line under the figure, as much higher once it is smaller. */
const SATS_LIFT = 26;
const SINK = 26;
const RISE = 38;
// One of each: `useEased` starts again when its easing changes, at each render made then.
const EASE_IN = Easing.in(Easing.ease);
const EASE_OUT = Easing.out(Easing.ease);

/** Where each part of the sale starts (the point of sale's ways to pay: `wallet`; its last line:
 *  `receipt`). */
const PARTS = {
  amount: { delay: 0, duration: 0 },
  note: { delay: motion.sheetPageInDelay, duration: motion.sheetPageIn },
  code: { delay: 120, duration: motion.pagePart },
  wallet: { delay: 155, duration: motion.pagePart },
  receipt: { delay: 190, duration: motion.pagePart }
} as const;
/** The sale's amount over the form's, once that one is at its place (`crossfade`). */
const CROSSFADE = { delay: motion.pagePart, duration: motion.fast };

export type PageMoves = {
  /** `form`: the sale is mounted unseen. `done`: the form is gone. */
  phase: "form" | "moving" | "done";
  /** The amount leads; otherwise a fade. */
  lead: boolean;
  /** The sale's amount fades in over the form's; otherwise it takes its place at the end. */
  crossfade: boolean;
};

const MovesContext = createContext<PageMoves | null>(null);

/**
 * The moves of a page whose sale shows a `code` to pay, or something else, once it does. `over`:
 * none, or no more: the sale at once, for good.
 */
export function usePageMoves(
  arrived: "code" | "other" | null,
  { over = false, crossfade = false }: { over?: boolean; crossfade?: boolean } = {}
): PageMoves {
  const reduceMotion = useReducedMotion();
  const [done, setDone] = useState(over);
  if (over && !done) setDone(true);
  const lead = arrived === "code" && !reduceMotion;
  useEffect(() => {
    if (arrived === null || done) return;
    const last = lead ? PARTS.receipt : PARTS.note;
    const timer = setTimeout(() => setDone(true), last.delay + last.duration);
    return () => clearTimeout(timer);
  }, [arrived, lead, done]);
  const phase = done ? "done" : arrived === null ? "form" : "moving";
  return useMemo(() => ({ phase, lead, crossfade }), [phase, lead, crossfade]);
}

/**
 * The form and, once made, its sale over it, which takes its place. `fill`: both as tall as the
 * stage, which takes its parent's height (a sale that scrolls by itself), and the sale the screen's
 * content from the start, for screen readers.
 */
export function PageStage({
  moves,
  form,
  sale,
  fill = false
}: {
  moves: PageMoves;
  form: ReactNode;
  sale: ReactNode;
  fill?: boolean;
}) {
  const { phase, lead } = moves;
  const leaving = useEased(phase !== "form" && !lead ? 0 : 1, {
    duration: motion.sheetPageOut,
    easing: Easing.linear
  });
  const shown = phase !== "form";
  const arriving = useEased(shown && !lead ? 1 : 0, {
    duration: motion.sheetPageIn,
    delay: motion.sheetPageInDelay,
    easing: Easing.linear
  });
  const formStyle = useAnimatedStyle(() => ({ opacity: leaving.get() }));
  const still = lead || phase === "done";
  const saleStyle = useAnimatedStyle(
    () => ({ opacity: still ? 1 : shown ? arriving.get() : 0 }),
    [still, shown]
  );
  return (
    <MovesContext value={moves}>
      <View style={fill ? styles.fill : styles.stage}>
        {phase !== "done" ? (
          <Animated.View
            style={[fill ? StyleSheet.absoluteFill : styles.form, formStyle]}
            {...outOfReach(shown)}
          >
            {form}
          </Animated.View>
        ) : null}
        {sale ? (
          <Animated.View
            style={[fill ? styles.fill : phase === "done" ? null : styles.over, saleStyle]}
            {...outOfReach(!shown && !fill)}
          >
            {sale}
          </Animated.View>
        ) : null}
      </View>
    </MovesContext>
  );
}

/** Where the form's amount goes, from its own place. */
export type AmountPath = {
  /** How much lower than the sale's figure the form's stands (points). */
  lift: number;
  /** As `lift`, of the line under the figure. */
  lineLift?: number;
  /** The sale's figure, to the form's. */
  scale?: number;
  /** How far on its left the form's figure stands, once as small (points). */
  dx?: number;
};

/** The form's amount, which shrinks to the sale's. */
export function LeadingAmount({
  figure,
  line,
  lift,
  lineLift = SATS_LIFT + lift,
  scale = FIGURE_SCALE,
  dx = 0
}: AmountPath & {
  figure: ReactNode;
  /** The sats, or what takes their place. */
  line: ReactNode;
}) {
  const moves = use(MovesContext);
  const moved = useEased(moves?.lead ? 1 : 0, { duration: motion.pagePart });
  // Under the sale's, which is nearly whole before this one fades: the amount never pales.
  const covered = useEased(moves?.lead && moves.crossfade ? 1 : 0, {
    ...CROSSFADE,
    easing: EASE_IN
  });
  const figureStyle = useAnimatedStyle(() => ({
    opacity: 1 - covered.get(),
    transform: [
      { translateX: dx * moved.get() },
      { translateY: -lift * moved.get() },
      { scale: 1 - (1 - scale) * moved.get() }
    ]
  }));
  const lineStyle = useAnimatedStyle(() => ({
    opacity: 1 - covered.get(),
    transform: [{ translateY: -lineLift * moved.get() }]
  }));
  return (
    <>
      <Animated.View style={[styles.figure, figureStyle]}>{figure}</Animated.View>
      <Animated.View style={[styles.line, lineStyle]}>{line}</Animated.View>
    </>
  );
}

/** Where the symbol of the form's figure goes, in that figure, as the whole of it shrinks. */
export type SymbolPath = { dx: number; dy: number; scale: number };

/**
 * The moves of the currency beside the form's figure (AmountBlock), to the sale's: not as small as
 * the figure gets, nor as far from it once without the chevron of its button, which fades.
 */
export function useLeadingSymbol({ dx, dy, scale }: SymbolPath): SymbolMoves {
  const lead = use(MovesContext)?.lead ? 1 : 0;
  const moved = useEased(lead, { duration: motion.pagePart });
  const left = useEased(lead, { duration: motion.fast, easing: EASE_OUT });
  const symbol = useAnimatedStyle(() => ({
    transform: [
      { translateX: dx * moved.get() },
      { translateY: dy * moved.get() },
      { scale: 1 - (1 - scale) * moved.get() }
    ]
  }));
  const chevron = useAnimatedStyle(() => ({ opacity: 1 - left.get() }));
  return { symbol, chevron };
}

/** A part of the form that gives way: it fades where it is, or sinks as it does. */
export function Leaving({
  move,
  delay = 0,
  style,
  children
}: {
  move: "fade" | "sink";
  delay?: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const moves = use(MovesContext);
  const left = useEased(moves?.lead ? 1 : 0, {
    duration: move === "sink" ? motion.pagePartOut : motion.fast,
    delay,
    easing: move === "sink" ? EASE_IN : EASE_OUT
  });
  const moved = useAnimatedStyle(() => ({
    opacity: 1 - left.get(),
    transform: [{ translateY: move === "sink" ? SINK * left.get() : 0 }]
  }));
  return <Animated.View style={[style, moved]}>{children}</Animated.View>;
}

/**
 * A part of the sale on a payment page's screen, which comes in its turn. On any other payer's
 * page: `children` as they are, in a view of `style` when it is given.
 */
export function Arriving({
  part,
  style,
  children
}: {
  part: keyof typeof PARTS;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const moves = use(MovesContext);
  if (moves === null) return style ? <View style={style}>{children}</View> : children;
  return (
    <ArrivingPart part={part} style={style} moves={moves}>
      {children}
    </ArrivingPart>
  );
}

function ArrivingPart({
  part,
  style,
  moves: { phase, lead, crossfade },
  children
}: {
  part: keyof typeof PARTS;
  style?: StyleProp<ViewStyle>;
  moves: PageMoves;
  children: ReactNode;
}) {
  const amount = part === "amount";
  // The amount is the form's until the end, or until it is at its place (`crossfade`).
  const hidden = amount && !crossfade ? lead && phase !== "done" : phase === "form";
  const come = useEased(hidden ? 0 : 1, amount && crossfade ? CROSSFADE : PARTS[part]);
  const still = !lead || phase === "done";
  const moved = useAnimatedStyle(() => {
    if (still) return { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] };
    if (amount) {
      const opacity = crossfade ? come.get() : 0;
      return { opacity, transform: [{ translateY: 0 }, { scale: 1 }] };
    }
    const rest = 1 - come.get();
    return {
      opacity: come.get(),
      transform: [
        { translateY: (part === "note" ? 18 : RISE) * rest },
        { scale: part === "note" ? 1 + 0.2 * rest : 1 }
      ]
    };
  }, [still, amount, crossfade, part]);
  return <Animated.View style={[styles.part, style, moved]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  stage: { flexGrow: 1 },
  fill: { flex: 1 },
  form: { flexGrow: 1 },
  over: { position: "absolute", top: 0, left: 0, right: 0 },
  figure: { alignSelf: "stretch", transformOrigin: "top" },
  line: { alignSelf: "stretch", alignItems: "center", minHeight: 18, marginTop: 11 },
  part: { alignSelf: "stretch" }
});
