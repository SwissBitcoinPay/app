import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import { outOfReach } from "@/components/ui/reach";
import { useEased } from "@/components/ui/useEased";
import { motion } from "@/theme";

/*
 * From a payment page's form to its sale's code: both are mounted, the sale over the form, and the
 * amount leads. The form's shrinks to the sale's place and size, its message turns into the sale's
 * note, the keypad and "Pay" sink, then the code, the wallet's button and the receipt rise. Only
 * transforms and opacities. With Reduce Motion, and when the sale shows no code to pay (an error,
 * a payment already), one fades into the other.
 */

/** The point of sale's figure on the keypad's screen (76) to the payer page's (52). */
const FIGURE_SCALE = 52 / 76;
/** The sats line under the figure, as much higher once it is smaller. */
const SATS_LIFT = 26;
const SINK = 26;
const RISE = 38;

/** Where each part of the sale starts. */
const PARTS = {
  amount: { delay: 0, duration: 0 },
  note: { delay: motion.sheetPageInDelay, duration: motion.sheetPageIn },
  code: { delay: 120, duration: motion.pagePart },
  wallet: { delay: 155, duration: motion.pagePart },
  receipt: { delay: 190, duration: motion.pagePart }
} as const;

export type PageMoves = {
  /** `form`: the sale is mounted unseen. `done`: the form is gone. */
  phase: "form" | "moving" | "done";
  /** The amount leads; otherwise a fade. */
  lead: boolean;
};

const MovesContext = createContext<PageMoves | null>(null);

/** The moves of a page whose sale shows a `code` to pay, or something else, once it does. */
export function usePageMoves(arrived: "code" | "other" | null): PageMoves {
  const reduceMotion = useReducedMotion();
  const [done, setDone] = useState(false);
  const lead = arrived === "code" && !reduceMotion;
  useEffect(() => {
    if (arrived === null) return;
    const last = lead ? PARTS.receipt : PARTS.note;
    const timer = setTimeout(() => setDone(true), last.delay + last.duration);
    return () => clearTimeout(timer);
  }, [arrived, lead]);
  const phase = arrived === null ? "form" : done ? "done" : "moving";
  return useMemo(() => ({ phase, lead }), [phase, lead]);
}

/** The form and, once made, its sale over it, which takes its place. */
export function PageStage({
  moves,
  form,
  sale
}: {
  moves: PageMoves;
  form: ReactNode;
  sale: ReactNode;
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
  const saleStyle = useAnimatedStyle(
    () => ({ opacity: lead ? 1 : shown ? arriving.get() : 0 }),
    [lead, shown]
  );
  return (
    <MovesContext value={moves}>
      <View style={styles.stage}>
        {phase !== "done" ? (
          <Animated.View style={[styles.form, formStyle]} {...outOfReach(shown)}>
            {form}
          </Animated.View>
        ) : null}
        {sale ? (
          <Animated.View
            style={[phase === "done" ? null : styles.over, saleStyle]}
            {...outOfReach(!shown)}
          >
            {sale}
          </Animated.View>
        ) : null}
      </View>
    </MovesContext>
  );
}

/** The form's amount, which shrinks to the sale's; `lift`: how much lower than it it stands. */
export function LeadingAmount({
  figure,
  line,
  lift
}: {
  figure: ReactNode;
  /** The sats, or what takes their place. */
  line: ReactNode;
  lift: number;
}) {
  const moves = use(MovesContext);
  const moved = useEased(moves?.lead ? 1 : 0, { duration: motion.pagePart });
  const figureStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: -lift * moved.get() },
      { scale: 1 - (1 - FIGURE_SCALE) * moved.get() }
    ]
  }));
  const lineStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -(SATS_LIFT + lift) * moved.get() }]
  }));
  return (
    <>
      <Animated.View style={[styles.figure, figureStyle]}>{figure}</Animated.View>
      <Animated.View style={[styles.line, lineStyle]}>{line}</Animated.View>
    </>
  );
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
    easing: move === "sink" ? Easing.in(Easing.ease) : Easing.out(Easing.ease)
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
  moves: { phase, lead },
  children
}: {
  part: keyof typeof PARTS;
  style?: StyleProp<ViewStyle>;
  moves: PageMoves;
  children: ReactNode;
}) {
  // The amount is the form's until the end.
  const hidden = part === "amount" ? lead && phase !== "done" : phase === "form";
  const come = useEased(hidden ? 0 : 1, PARTS[part]);
  const moved = useAnimatedStyle(() => {
    if (!lead) return { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] };
    if (part === "amount") {
      return { opacity: hidden ? 0 : 1, transform: [{ translateY: 0 }, { scale: 1 }] };
    }
    const rest = 1 - come.get();
    return {
      opacity: come.get(),
      transform: [
        { translateY: (part === "note" ? 18 : RISE) * rest },
        { scale: part === "note" ? 1 + 0.2 * rest : 1 }
      ]
    };
  }, [lead, hidden, part]);
  return <Animated.View style={[styles.part, style, moved]}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  stage: { flexGrow: 1 },
  form: { flexGrow: 1 },
  over: { position: "absolute", top: 0, left: 0, right: 0 },
  figure: { alignSelf: "stretch", transformOrigin: "top" },
  line: { alignSelf: "stretch", alignItems: "center", minHeight: 18, marginTop: 11 },
  part: { alignSelf: "stretch" }
});
