import { useState, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  type SharedValue
} from "react-native-reanimated";

import { motion } from "@/theme";

import { outOfReach } from "./reach";
import { useEased } from "./useEased";

/** The ease of the folds (cubic-bezier(0.2, 0, 0, 1)) and of the fades. */
export const FOLD_EASING = Easing.bezier(0.2, 0, 0, 1);
export const FADE_EASING = Easing.ease;

/** A fold's height (or width) easing to `target`; at once when `animate` is false. */
export function useFolded(target: number, animate: boolean): SharedValue<number> {
  return useEased(target, { duration: motion.activityFold, easing: FOLD_EASING, animate });
}

/** A fade of what folds, of titles and states (motion.activityFade). */
export function useFade(shown: boolean): SharedValue<number> {
  return useEased(shown ? 1 : 0, { duration: motion.activityFade, easing: FADE_EASING });
}

/**
 * Its content folds in or out (as `grid-template-rows` 0fr ↔ 1fr, 260 ms, and a 200 ms fade): its
 * height follows, at once with Reduce Motion, where only the fade stays. Folded, it is out of reach
 * of screen readers, the keyboard and touches. `enter` (a row arrived live, arrivals.ts; a relay
 * added): mounted folded, it folds in once its content is measured; within reach meanwhile, as
 * what it holds is there. Its height changes frame by frame, never by a scale: what holds it
 * follows, without a layout transition of its own.
 */
export function Fold({
  open,
  enter = false,
  children,
  style
}: {
  open: boolean;
  enter?: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = useReducedMotion();
  const [height, setHeight] = useState<number | null>(null);
  // Read at its mount only: a row already shown never folds in again.
  const [entering, setEntering] = useState(enter);
  const shown = open && !entering;
  const unfolded = useFolded(shown ? 1 : 0, !reduceMotion);
  const opacity = useFade(shown);
  const animated = useAnimatedStyle(
    () =>
      height === null
        ? { opacity: opacity.get() }
        : { opacity: opacity.get(), height: unfolded.get() * height },
    [height]
  );
  return (
    <Animated.View
      style={[
        styles.fold,
        height === null && !shown && styles.folded,
        { pointerEvents: open ? "auto" : "none" },
        animated
      ]}
      {...outOfReach(!open)}
    >
      <View
        style={style}
        onLayout={(event) => {
          const measured = event.nativeEvent.layout.height;
          if (measured > 0 && measured !== height) setHeight(measured);
          if (measured > 0 && entering) setEntering(false);
        }}
      >
        {children}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fold: { overflow: "hidden" },
  folded: { height: 0 }
});
