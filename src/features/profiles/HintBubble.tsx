import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming
} from "react-native-reanimated";

import { NAV_EASING, SHEET_EASING } from "@/components/ui/easing";
import { Icon } from "@/components/ui/Icon";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import { makeStyles, motion, palette, radius, sans, useTheme } from "@/theme";

import { useHintDot } from "./hint";

/*
 * The hint "Your cards are here" (hint.ts): a bubble of the family of the dock's screen name
 * (MobileNavigation.tsx, NameBubble), its caret on what leads to the profiles' list, and a dot left
 * there. The bubble grows from its caret as it fades in (scale 0.9 → 1, NAV_EASING), then the dot
 * pops (scale 0 → 1.25 → 1); both fade out as a sheet leaves. With Reduce Motion, they only fade.
 */

/** The bubble's height, and its room above what it points at. */
export const HINT_BUBBLE_HEIGHT = 34;
export const HINT_GAP = 10;
/** How long the bubble and the dot take to fade out (and, with Reduce Motion, in). */
const FADE_MS = 200;
/** The dot pops this long after the bubble starts coming in. */
const DOT_DELAY = 320;
/** The caret's side, and how near its centre may come to the bubble's ends (their rounding). */
const CARET = 10;
const CARET_ROOM = 18;
/** The dot, its ring included (2 px around 10 px). */
export const HINT_DOT = 14;

/**
 * The bubble, placed by `style` (absolutely, its `bottom` and its anchored side: `anchor`) in a
 * view whose `anchor` edge is where `target` (the centre of what it points at) is measured from.
 * Along that edge by default; moved along when `target` is too far for its caret. `below`: under
 * what it points at (a header's action), its caret on its top, placed by its `top`. Kept while it
 * fades out. Pressed: `onPress`. Said by screen readers as it comes (a live region).
 */
export function HintBubble({
  visible,
  anchor,
  target,
  below = false,
  onPress,
  style,
  testID = "profiles-hint"
}: {
  visible: boolean;
  anchor: "left" | "right";
  target: number;
  below?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  // Kept while it fades out (adjusted while rendering).
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible || !mounted) return;
    const timer = setTimeout(() => setMounted(false), FADE_MS);
    return () => clearTimeout(timer);
  }, [visible, mounted]);

  const opacity = useSharedValue(0);
  const scale = useSharedValue(reduceMotion ? 1 : 0.9);
  useEffect(() => {
    if (visible) {
      scale.set(reduceMotion ? 1 : 0.9);
      scale.set(
        withTiming(1, {
          duration: motion.navPanel,
          easing: NAV_EASING,
          reduceMotion: ReduceMotion.Never
        })
      );
      opacity.set(
        withTiming(1, {
          duration: reduceMotion ? FADE_MS : motion.navPanel,
          easing: reduceMotion ? Easing.linear : NAV_EASING,
          reduceMotion: ReduceMotion.Never
        })
      );
    } else {
      opacity.set(
        withTiming(0, {
          duration: FADE_MS,
          easing: SHEET_EASING.out,
          reduceMotion: ReduceMotion.Never
        })
      );
    }
  }, [visible, reduceMotion, opacity, scale]);
  const animated = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }]
  }));

  if (!mounted) return null;
  // Its own shift from the anchored edge: its caret stays within its straight part.
  const shift = width > 0 ? Math.max(0, target - (width - CARET_ROOM)) : 0;
  const caret = Math.max(CARET_ROOM, target - shift);
  // From its left edge: the caret's centre, where it grows from.
  const caretX = anchor === "left" ? caret : width - caret;
  return (
    <Animated.View
      style={[
        styles.bubble,
        style,
        anchor === "left" ? { marginLeft: shift } : { marginRight: shift },
        { transformOrigin: `${caretX}px ${below ? 0 : 100}%` },
        animated
      ]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      accessibilityLiveRegion="polite"
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("profiles.hint.label")}
        onPress={onPress}
        disabled={!visible}
        style={styles.press}
        testID={testID}
      >
        <Icon name="credit-card" size={13} color={palette.orange} />
        <Text numberOfLines={1} style={styles.label}>
          {t("profiles.hint.title")}
        </Text>
      </Pressable>
      <View
        style={[
          styles.caret,
          below ? styles.caretAbove : styles.caretUnder,
          anchor === "left" ? { left: caret - CARET / 2 } : { right: caret - CARET / 2 }
        ]}
      />
    </Animated.View>
  );
}

/**
 * The dot left on what leads to the profiles' list, until it opens (hint.ts, useHintDot), where it
 * is the way (`here`): fixed, in the text's colour, ringed in `ring` (what it sits on), never
 * pulsing (unlike an invoice's, InvoiceWaitDot); white ringed in ink on the side bar (`onDark`).
 * Placed by `style`, absolutely. Once the bubble showed in this run, it pops in after it, and
 * fades out; otherwise it is there, or not, at once.
 */
export function HintDot({
  here = true,
  ring,
  onDark = false,
  style,
  testID
}: {
  here?: boolean;
  ring?: string;
  onDark?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  const dot = useHintDot();
  const shown = here && dot.shown;
  const animate = dot.pop;
  const delay = DOT_DELAY;
  const opacity = useSharedValue(shown ? 1 : 0);
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!animate) {
      opacity.set(shown ? 1 : 0);
      scale.set(1);
      return;
    }
    const timing = (to: number, duration: number) =>
      withTiming(to, { duration, easing: NAV_EASING, reduceMotion: ReduceMotion.Never });
    if (!shown) {
      opacity.set(
        withTiming(0, {
          duration: FADE_MS,
          easing: SHEET_EASING.out,
          reduceMotion: ReduceMotion.Never
        })
      );
    } else if (reduceMotion) {
      scale.set(1);
      opacity.set(withDelay(delay, timing(1, FADE_MS), ReduceMotion.Never));
    } else {
      opacity.set(0);
      scale.set(0);
      opacity.set(withDelay(delay, timing(1, motion.navPanel / 2), ReduceMotion.Never));
      scale.set(
        withDelay(
          delay,
          withSequence(
            timing(1.25, Math.round(motion.navPanel * 0.6)),
            timing(1, Math.round(motion.navPanel * 0.4))
          ),
          ReduceMotion.Never
        )
      );
    }
  }, [shown, animate, delay, reduceMotion, opacity, scale]);
  const animated = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }]
  }));
  if (!shown && !animate) return null;
  return (
    <Animated.View
      style={[
        styles.dot,
        onDark
          ? { backgroundColor: palette.white, borderColor: colors.sidebar.bg }
          : {
              backgroundColor: colors.text.primary,
              borderColor: ring ?? colors.background.surface
            },
        style,
        styles.passThrough,
        animated
      ]}
      {...outOfReach(true)}
      testID={shown ? testID : undefined}
    />
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  bubble: {
    position: "absolute",
    height: HINT_BUBBLE_HEIGHT,
    borderRadius: radius.pill,
    backgroundColor: colors.background.surface,
    boxShadow: `${shadow.card}, 0 0 0 1px ${colors.border.faint}`
  },
  press: {
    height: HINT_BUBBLE_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 12,
    paddingRight: 13
  },
  label: { ...sans(600), fontSize: 13, color: colors.text.primary },
  caret: {
    position: "absolute",
    width: CARET,
    height: CARET,
    borderRadius: 2,
    backgroundColor: colors.background.surface,
    transform: [{ rotate: "45deg" }],
    pointerEvents: "none"
  },
  caretUnder: { bottom: -4, boxShadow: `1px 1px 0 0 ${colors.border.faint}` },
  caretAbove: { top: -4, boxShadow: `-1px -1px 0 0 ${colors.border.faint}` },
  dot: {
    position: "absolute",
    width: HINT_DOT,
    height: HINT_DOT,
    borderRadius: HINT_DOT / 2,
    borderWidth: 2
  },
  passThrough: { pointerEvents: "none" }
}));
