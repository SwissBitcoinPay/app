import { useState, type ReactNode } from "react";
import { StyleSheet } from "react-native";
import Animated, {
  Easing,
  Keyframe,
  ReduceMotion,
  useReducedMotion
} from "react-native-reanimated";

import { motion, space } from "@/theme";

import { CODE_CHANGE_EASING } from "./easing";

/** CSS's `ease-out`: a label leaving. */
const LEAVE_EASING = Easing.bezier(0, 0, 0.58, 1);
/** How far a label moves as it gives way to the next (points). */
const RISE = 8;

/** A label's opacity, and its move, from one end to the other. */
function fade(
  from: number,
  to: number,
  offset: [number, number],
  easing: typeof CODE_CHANGE_EASING
) {
  return new Keyframe({
    from: { opacity: from, transform: [{ translateY: offset[0] }] },
    to: { opacity: to, transform: [{ translateY: offset[1] }], easing }
  }).reduceMotion(ReduceMotion.Never);
}

/**
 * What a button says (Button's `swap`): when `id` changes, what it said fades out and what it says
 * now fades in, just after. With `rise`, both move up on the way; with Reduce Motion, they only
 * fade. Shown first, it is there at once.
 */
export function LabelSwap({
  id,
  rise,
  children
}: {
  id: string;
  rise: boolean;
  children: ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const [said, setSaid] = useState({ id, changed: false });
  if (said.id !== id) setSaid({ id, changed: true });
  const offset = rise && !reduceMotion ? RISE : 0;
  return (
    <Animated.View
      key={id}
      style={styles.label}
      entering={
        said.changed
          ? fade(0, 1, [offset, 0], CODE_CHANGE_EASING)
              .duration(motion.labelIn)
              .delay(motion.labelInDelay)
          : undefined
      }
      exiting={fade(1, 0, [0, -offset], LEAVE_EASING).duration(motion.fast)}
    >
      {children}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  // As the button lays its label out without it (Button's `content`).
  label: { flexDirection: "row", alignItems: "center", gap: space[4], maxWidth: "100%" }
});
