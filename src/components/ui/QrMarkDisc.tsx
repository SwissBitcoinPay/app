import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming
} from "react-native-reanimated";

import { palette } from "@/theme";

import { CODE_CHANGE_EASING } from "./easing";
import { Icon } from "./Icon";
import type { QrMark } from "./qr-modules";

/** The disc's share of the code's side, its white edge included: what error correction Q restores. */
export const MARK_SHARE = 0.2;
/** The disc's white edge, which sets it apart from the modules. */
const EDGE = 4;
/** The bolt's share of the orange disc. */
const BOLT_SHARE = 26 / 48;

/** The mark popping in, from the change of code: its wait, its growth, its settling. */
const POP = { delay: 160, grow: 130, settle: 70 };

/**
 * The network of a code that carries one only, on a disc in the middle of its `size` modules: a
 * white bolt on orange, or the bitcoin sign. `pops`: it grows into place as it mounts, once the
 * code left is gone (CodePlate). Decorative: the screen names the network.
 */
export function QrMarkDisc({
  mark,
  size,
  pops = false
}: {
  mark: QrMark;
  size: number;
  pops?: boolean;
}) {
  const disc = size * MARK_SHARE;
  const inner = disc - EDGE * 2;
  const opacity = useSharedValue(pops ? 0 : 1);
  const scale = useSharedValue(pops ? 0.5 : 1);
  useEffect(() => {
    if (!pops) return;
    const grow = {
      duration: POP.grow,
      easing: CODE_CHANGE_EASING,
      reduceMotion: ReduceMotion.Never
    };
    const settle = {
      duration: POP.settle,
      easing: Easing.bezier(0.65, 0, 0.35, 1),
      reduceMotion: ReduceMotion.Never
    };
    opacity.set(withDelay(POP.delay, withTiming(1, grow), ReduceMotion.Never));
    scale.set(
      withDelay(
        POP.delay,
        withSequence(ReduceMotion.Never, withTiming(1.08, grow), withTiming(1, settle)),
        ReduceMotion.Never
      )
    );
    // Once, as it mounts: a change of code mounts another one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const popped = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }]
  }));
  return (
    <View style={styles.middle} testID={`qr-mark-${mark}`}>
      <Animated.View style={[styles.disc, { width: disc, height: disc }, popped]}>
        {mark === "lightning" ? (
          <View style={[styles.disc, styles.lightning, { width: inner, height: inner }]}>
            <Icon name="bolt" size={inner * BOLT_SHARE} color={palette.white} />
          </View>
        ) : (
          <Icon name="bitcoin" size={inner} color={palette.orange} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  disc: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 999,
    backgroundColor: palette.white
  },
  lightning: { backgroundColor: palette.orange }
});
