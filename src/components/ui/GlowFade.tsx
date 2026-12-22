import { useEffect } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming
} from "react-native-reanimated";

import { makeStyles, motion } from "@/theme";

/**
 * An apricot glow behind what just arrived, as the article scanned at the point of sale: lit at its
 * mount, held (motion.arrivalGlowHold), then fading back (motion.arrivalGlowFade). A colour, not a
 * movement: kept with Reduce Motion. Over its parent's whole box (`style` widens or rounds it),
 * under the siblings drawn after it, taking no touch, hidden from screen readers. Mount it again
 * (a new `key`) to light it again. `delay`: held that much longer, what it lights fading in
 * meanwhile. `fade`: how long it takes to fade back, when not motion.arrivalGlowFade.
 */
export function GlowFade({
  delay = 0,
  fade = motion.arrivalGlowFade,
  style,
  testID
}: {
  delay?: number;
  fade?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  const glow = useSharedValue(1);
  useEffect(() => {
    glow.set(
      withDelay(
        delay + motion.arrivalGlowHold,
        withTiming(0, {
          duration: fade,
          easing: Easing.out(Easing.ease),
          reduceMotion: ReduceMotion.Never
        }),
        ReduceMotion.Never
      )
    );
    return () => cancelAnimation(glow);
  }, [glow, delay, fade]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.get() }));
  return (
    <Animated.View
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.glow, style, glowStyle]}
      testID={testID}
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  glow: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.background.accentSubtle,
    pointerEvents: "none"
  }
}));
