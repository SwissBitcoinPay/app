import { useReanimatedKeyboardAnimation } from "react-native-keyboard-controller";
import Animated, { useAnimatedStyle } from "react-native-reanimated";

/**
 * As high as the keyboard: a screen's scroll view, which does not follow it, scrolls the last
 * results of a search out from under it.
 */
export function KeyboardRoom() {
  const { height } = useReanimatedKeyboardAnimation();
  const style = useAnimatedStyle(() => ({ height: Math.max(0, -height.get()) }));
  return <Animated.View style={style} />;
}
