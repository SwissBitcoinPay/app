import { useEffect, type ReactNode } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue
} from "react-native-reanimated";

import { Icon, type IconName } from "@/components/ui/Icon";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, radius, sans, useTheme } from "@/theme";

import type { Layout } from "../registry";

/*
 * A feature preview's scene: a small drawing of the screen as it is on the device, never a video
 * (nothing to download, the app's language and theme, offline), built from the design system's
 * tokens, its sample texts from the translations, never a value of the account. A loop of
 * SCENE_FRAMES images, each SCENE_MS / SCENE_FRAMES long, fading into the next over FRAME_FADE_MS;
 * still on its third image (STILL) with Reduce Motion, or while the scene does not play (a card
 * behind another, a panel closed). Hidden from screen readers: the card's title and sentence say
 * it.
 */

/**
 * What a scene draws: whether it plays, and the layout of the device (its own drawing for each);
 * `style`: its frame's size elsewhere than in a preview ("What's new", WhatsNewSheet.tsx).
 */
export type SceneProps = { playing: boolean; layout: Layout; style?: StyleProp<ViewStyle> };

/** A scene's size: a computer card's, a phone panel's. */
export const SCENE_SIZE: Readonly<Record<Layout, { width: number; height: number }>> = {
  desktop: { width: 232, height: 160 },
  mobile: { width: 88, height: 112 }
};

export const SCENE_MS = 6000;
export const SCENE_FRAMES = 4;
const FRAME_FADE_MS = 300;
/** The clock's value where the third image shows alone: the still image. */
export const STILL = 2.5 / SCENE_FRAMES;

/**
 * The scene's clock: 0 → 1 over SCENE_MS, again and again, while `playing`; STILL otherwise, and
 * with Reduce Motion.
 */
export function useSceneClock(playing: boolean): SharedValue<number> {
  const reduceMotion = useReducedMotion();
  const clock = useSharedValue(STILL);
  const moving = playing && !reduceMotion;
  useEffect(() => {
    if (!moving) {
      cancelAnimation(clock);
      clock.set(STILL);
      return;
    }
    clock.set(0);
    clock.set(
      withRepeat(
        withTiming(1, {
          duration: SCENE_MS,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never
        }),
        -1,
        false,
        undefined,
        ReduceMotion.Never
      )
    );
    return () => cancelAnimation(clock);
  }, [moving, clock]);
  return clock;
}

/**
 * The opacity of image `index` at `clock`: 1 within its part of the loop, fading in and out over
 * FRAME_FADE_MS around its edges (the first fades in as the last fades out).
 */
export function frameOpacity(clock: number, index: number): number {
  "worklet";
  const length = 1 / SCENE_FRAMES;
  const fade = FRAME_FADE_MS / SCENE_MS;
  const half = fade / 2;
  let t = clock - index * length;
  if (t < -0.5) t += 1;
  if (t >= 0.5) t -= 1;
  if (t <= -half || t >= length + half) return 0;
  if (t < half) return (t + half) / fade;
  if (t > length - half) return (length + half - t) / fade;
  return 1;
}

/** How far into image `index` the clock is, 0 → 1 (outside it: 0 before, 1 after). */
export function frameProgress(clock: number, index: number): number {
  "worklet";
  const length = 1 / SCENE_FRAMES;
  return Math.min(1, Math.max(0, (clock - index * length) / length));
}

/** The frame of a scene: its size and its ground for `layout`, out of screen readers' reach. */
export function SceneFrame({
  layout,
  style,
  children
}: {
  layout: Layout;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View
      style={[styles.frame, layout === "desktop" ? styles.desktop : styles.mobile, style]}
      {...outOfReach(true)}
      testID="feature-preview-scene"
    >
      {children}
    </View>
  );
}

/** One image of a scene, over the others, shown in turn (frameOpacity). */
export function SceneImage({
  clock,
  index,
  style,
  children
}: {
  clock: SharedValue<number>;
  index: number;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const styles = useStyles();
  const animated = useAnimatedStyle(() => ({ opacity: frameOpacity(clock.get(), index) }));
  return <Animated.View style={[styles.image, style, animated]}>{children}</Animated.View>;
}

/**
 * The tap of a finger: an orange disc that grows over image `index` (frameProgress), still at its
 * end with the scene.
 */
export function Tap({
  clock,
  index,
  size = 22,
  style
}: {
  clock: SharedValue<number>;
  index: number;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const animated = useAnimatedStyle(() => {
    const progress = Math.min(1, frameProgress(clock.get(), index) * 2);
    return { transform: [{ scale: 0.6 + progress * 0.4 }] };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.orange,
          opacity: 0.35
        },
        style,
        animated
      ]}
    />
  );
}

/**
 * A row of a drawn list: its icon (or `leading`), its title, a caption, an amount received
 * (`value`), a chevron; `active`: the one tapped. `children`: drawn over it (a tap).
 */
export function MiniRow({
  icon,
  leading,
  title,
  caption,
  value,
  active = false,
  last = false,
  chevron = true,
  compact = false,
  children
}: {
  icon?: IconName;
  leading?: ReactNode;
  title: string;
  caption?: string;
  value?: string;
  active?: boolean;
  last?: boolean;
  chevron?: boolean;
  /** Tighter, its title smaller: a long name whole on a phone. */
  compact?: boolean;
  children?: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.row,
        compact && styles.rowCompact,
        active && styles.rowActive,
        !last && styles.rowRule
      ]}
    >
      {icon ? (
        <Icon
          name={icon}
          size={9}
          color={active ? colors.text.accent : colors.text.secondary}
          style={styles.rowIcon}
        />
      ) : (
        leading
      )}
      <View style={styles.rowText}>
        <Text numberOfLines={1} style={[styles.rowTitle, compact && styles.rowTitleCompact]}>
          {title}
        </Text>
        {caption ? (
          <Text numberOfLines={1} style={styles.rowCaption}>
            {caption}
          </Text>
        ) : null}
      </View>
      {value ? <Text style={styles.rowValue}>{value}</Text> : null}
      {chevron ? <Icon name="chevron-right" size={7} color={colors.text.tertiary} /> : null}
      {children}
    </View>
  );
}

/** A drawn list's card: its rows inside a hairline. */
export function MiniList({
  children,
  style
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  return <View style={[styles.list, style]}>{children}</View>;
}

/** A drawn checkbox, checked. */
export function MiniCheck() {
  const styles = useStyles();
  return (
    <View style={styles.check}>
      <Icon name="check" size={6} color={palette.white} />
    </View>
  );
}

/**
 * A drawn primary button: an orange pill, its icon and label (`compact`: tighter, smaller; `wide`:
 * as wide as its place).
 */
export function MiniPill({
  icon,
  label,
  compact = false,
  wide = false
}: {
  icon?: IconName;
  label: string;
  compact?: boolean;
  wide?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.pill, compact && styles.pillCompact, wide && styles.pillWide]}>
      {icon ? <Icon name={icon} size={7} color={palette.white} /> : null}
      <Text numberOfLines={1} style={[styles.pillLabel, compact && styles.pillLabelCompact]}>
        {label}
      </Text>
    </View>
  );
}

/**
 * A drawn field, a search's unless `icon` is null: its text (none: its placeholder), its caret while
 * `focused` (`compact`: lower, smaller).
 */
export function MiniField({
  text,
  placeholder,
  icon = "magnifying-glass",
  focused = false,
  compact = false,
  style
}: {
  text: string;
  placeholder?: string;
  icon?: IconName | null;
  focused?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View
      style={[styles.field, compact && styles.fieldCompact, focused && styles.fieldFocused, style]}
    >
      {icon ? <Icon name={icon} size={8} color={colors.text.secondary} /> : null}
      <Text
        numberOfLines={1}
        style={[
          text ? styles.fieldText : styles.fieldPlaceholder,
          compact && styles.fieldTextCompact
        ]}
      >
        {text || placeholder}
      </Text>
      {focused ? <View style={styles.caret} /> : null}
    </View>
  );
}

/** Grey lines where a drawn screen has text that does not matter. */
export function MiniLines({ widths }: { widths: readonly number[] }) {
  const styles = useStyles();
  return (
    <View style={styles.lines}>
      {widths.map((width, index) => (
        <View key={index} style={[styles.line, { width: `${width}%` }]} />
      ))}
    </View>
  );
}

/** The heading of a drawn screen (`compact`: smaller). */
export function MiniTitle({ compact = false, children }: { compact?: boolean; children: string }) {
  const styles = useStyles();
  return (
    <Text numberOfLines={1} style={[styles.title, compact && styles.titleCompact]}>
      {children}
    </Text>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  frame: { overflow: "hidden" },
  desktop: {
    width: SCENE_SIZE.desktop.width,
    height: SCENE_SIZE.desktop.height,
    borderRadius: radius.md,
    backgroundColor: colors.background.app
  },
  mobile: {
    width: SCENE_SIZE.mobile.width,
    height: SCENE_SIZE.mobile.height,
    borderRadius: radius.sm,
    backgroundColor: colors.background.surface
  },
  image: { ...StyleSheet.absoluteFill, padding: 12, gap: 6 },
  list: {
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface,
    overflow: "hidden"
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 7,
    paddingVertical: 4
  },
  rowCompact: { gap: 3, paddingHorizontal: 4 },
  rowActive: { backgroundColor: colors.background.accentSubtle },
  rowRule: { borderBottomWidth: 1, borderBottomColor: colors.border.faint },
  rowIcon: { width: 10, textAlign: "center" },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { ...sans(600), fontSize: 8.5, lineHeight: 11, color: colors.text.primary },
  rowTitleCompact: { fontSize: 7 },
  rowCaption: { ...sans(500), fontSize: 6.5, lineHeight: 9, color: colors.text.secondary },
  rowValue: { ...sans(700), fontSize: 8.5, color: colors.success.fg },
  check: {
    width: 10,
    height: 10,
    borderRadius: 3,
    backgroundColor: palette.orange,
    alignItems: "center",
    justifyContent: "center"
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    alignSelf: "flex-start",
    height: 15,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    backgroundColor: palette.orange
  },
  pillLabel: { ...sans(700), fontSize: 7, color: palette.white },
  pillCompact: { gap: 3, paddingHorizontal: 6 },
  pillWide: { alignSelf: "stretch" },
  pillLabelCompact: { fontSize: 6 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 20,
    paddingHorizontal: 7,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface
  },
  fieldCompact: { height: 17, paddingHorizontal: 4, borderRadius: 6 },
  fieldTextCompact: { fontSize: 6 },
  fieldFocused: { borderColor: palette.orange, borderWidth: 1.5 },
  fieldText: { ...sans(700), fontSize: 9, color: colors.text.primary },
  fieldPlaceholder: { ...sans(500), fontSize: 8, color: colors.text.secondary, flexShrink: 1 },
  caret: { width: 1, height: 10, backgroundColor: palette.orange, marginLeft: -4 },
  lines: { gap: 4, paddingTop: 4 },
  line: { height: 3, borderRadius: 2, backgroundColor: colors.border.faint },
  title: { ...sans(700), fontSize: 10, color: colors.text.primary },
  titleCompact: { fontSize: 8 }
}));
