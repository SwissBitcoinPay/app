import { useEffect, useRef } from "react";
import {
  cancelAnimation,
  ReduceMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
  type WithTimingConfig
} from "react-native-reanimated";

import { motion } from "@/theme";

import { NAV_EASING } from "./easing";

/**
 * A shared value easing to `target` whenever it changes (`delay` before it starts; NAV_EASING
 * unless `easing` is given), starting at `target` without animating. Never dropped by Reduce
 * Motion: callers drop the movement they draw from it and keep the fades, or pass `animate: false`
 * to jump to the target (a size or a place: Reduce Motion, a first placement).
 */
export function useEased(
  target: number,
  {
    duration = motion.navIndicator,
    delay = 0,
    animate = true,
    easing = NAV_EASING
  }: {
    duration?: number;
    delay?: number;
    animate?: boolean;
    easing?: WithTimingConfig["easing"];
  } = {}
): SharedValue<number> {
  const value = useSharedValue(target);
  // Where it started, until the effect ran once: nothing to animate there (a screen mounts dozens
  // of these at once). Not read from `value`, which waits for the UI thread.
  const started = useRef<number | null>(target);
  useEffect(() => {
    const from = started.current;
    started.current = null;
    if (from === target) return;
    if (!animate) {
      value.set(target);
      return;
    }
    const timing = withTiming(target, { duration, easing, reduceMotion: ReduceMotion.Never });
    value.set(delay > 0 ? withDelay(delay, timing, ReduceMotion.Never) : timing);
    return () => cancelAnimation(value);
  }, [target, duration, delay, animate, easing, value]);
  return value;
}
