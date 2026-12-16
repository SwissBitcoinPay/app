import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Pressable,
  ScrollView,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle
} from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from "react-native-reanimated";

import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { ProgressDots } from "@/components/ui/ProgressDots";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import { makeStyles, motion, palette, radius, sans, useTheme } from "@/theme";

import { PreviewEyebrow } from "./PreviewCard";
import { previewOf, type PreviewId } from "./registry";
import { SCENES } from "./scenes";
import type { Previews } from "./usePreviews";

/*
 * The previews on a phone: a dot on what opens the navigation's panel ("More" of an owner's dock,
 * the profile's chip of an employee's or a card's), and the previews at the top of that panel, one
 * at a time, swiped from one to the next. Never over the screens: the panel is opened by the user,
 * the point of sale's keypad stays free.
 */

/** The dot, its ring included (2 pt around 10 pt), as the hint's (HintBubble.tsx, HINT_DOT). */
export const PREVIEW_DOT = 14;
/** How long the dot takes to fade in and out. */
const DOT_FADE_MS = 200;

/**
 * The dot of the previews come in (usePreviews' `arrived`): the brand's orange, ringed in `ring`
 * (what it sits on), fading in and out. Placed by `style`, absolutely; it takes no tap.
 */
export function PreviewDot({
  shown,
  ring,
  style,
  testID = "feature-preview-dot"
}: {
  shown: boolean;
  ring?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const opacity = useSharedValue(shown ? 1 : 0);
  const [mounted, setMounted] = useState(shown);
  if (shown && !mounted) setMounted(true);
  useEffect(() => {
    opacity.set(
      withTiming(shown ? 1 : 0, {
        duration: DOT_FADE_MS,
        easing: Easing.linear,
        reduceMotion: ReduceMotion.Never
      })
    );
    if (shown) return;
    const timer = setTimeout(() => setMounted(false), DOT_FADE_MS);
    return () => clearTimeout(timer);
  }, [shown, opacity]);
  const animated = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  if (!mounted) return null;
  return (
    <Animated.View
      style={[
        styles.dot,
        { borderColor: ring ?? colors.background.surface },
        style,
        styles.passThrough,
        animated
      ]}
      {...outOfReach(true)}
      testID={shown ? testID : undefined}
    />
  );
}

/**
 * The previews at the top of the navigation's panel (`open`: it shows, the scene in sight plays):
 * one at a time, swiped from one to the next; "Try it" opens its screen (the panel closes:
 * `onLeave`), the cross sees it and shows the next. The last one seen, the block folds away.
 */
export function PreviewBlock({
  previews,
  open,
  onLeave
}: {
  previews: Previews;
  open: boolean;
  onLeave: () => void;
}) {
  const styles = useStyles();
  const { due, close, act } = previews;
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  // Kept while it folds away, with the last preview it showed.
  const [kept, setKept] = useState<readonly PreviewId[]>(due);
  if (due.length > 0 && kept.join() !== due.join()) setKept(due);
  const folding = due.length === 0;
  const shown = folding ? kept : due;
  const at = Math.min(index, Math.max(0, shown.length - 1));
  if (at !== index) setIndex(at);

  // The block's height and the gap under it, folding to nothing once the last is seen.
  const [height, setHeight] = useState(0);
  const fold = useSharedValue(1);
  useEffect(() => {
    fold.set(
      withTiming(folding ? 0 : 1, {
        duration: motion.activityFold,
        easing: Easing.out(Easing.ease),
        reduceMotion: ReduceMotion.System
      })
    );
  }, [folding, fold]);
  const foldStyle = useAnimatedStyle(() => {
    if (height <= 0) return { marginBottom: BLOCK_GAP };
    const open = fold.get();
    return {
      height: open * height,
      marginBottom: open * BLOCK_GAP,
      opacity: open,
      overflow: "hidden" as const
    };
  }, [height]);

  useEffect(() => {
    if (width > 0) scroll.current?.scrollTo({ x: at * width, animated: false });
  }, [at, width, shown.length]);

  if (kept.length === 0) return null;
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const page = Math.round(event.nativeEvent.contentOffset.x / width);
    if (page !== index && page >= 0 && page < shown.length) setIndex(page);
  };
  return (
    <Animated.View style={foldStyle} {...outOfReach(folding)} testID="feature-preview-fold">
      <View
        style={styles.block}
        onLayout={(event) => {
          setWidth(event.nativeEvent.layout.width);
          if (!folding) setHeight(event.nativeEvent.layout.height);
        }}
        testID="feature-preview-block"
      >
        <ScrollView
          ref={scroll}
          horizontal
          pagingEnabled
          bounces={false}
          showsHorizontalScrollIndicator={false}
          scrollEventThrottle={16}
          onScroll={onScroll}
          scrollEnabled={shown.length > 1}
        >
          {shown.map((id, page) => (
            <PreviewPage
              key={id}
              id={id}
              width={width}
              index={page}
              count={shown.length}
              playing={open && !folding && page === at}
              current={page === at}
              onClose={() => close(id)}
              onTry={() => {
                onLeave();
                act(id);
              }}
            />
          ))}
        </ScrollView>
      </View>
    </Animated.View>
  );
}

/** The gap under the block, above the panel's title. */
const BLOCK_GAP = 14;

function PreviewPage({
  id,
  width,
  index,
  count,
  playing,
  current,
  onClose,
  onTry
}: {
  id: PreviewId;
  width: number;
  index: number;
  count: number;
  playing: boolean;
  current: boolean;
  onClose: () => void;
  onTry: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const Scene = SCENES[id];
  return (
    <View
      style={[styles.page, width > 0 ? { width } : null]}
      {...outOfReach(!current)}
      testID={`feature-preview-${id}`}
    >
      <Scene playing={playing} layout="mobile" />
      <View style={styles.text}>
        <PreviewEyebrow index={index} count={count} />
        <Text accessibilityRole="header" numberOfLines={3} style={styles.title}>
          {t(`featurePreviews.items.${id}.title`)}
        </Text>
        <Text numberOfLines={3} style={styles.body}>
          {t(`featurePreviews.items.${id}.body`)}
        </Text>
        <View style={styles.footer}>
          {previewOf(id).action !== undefined ? (
            <Pressable
              accessibilityRole="button"
              onPress={onTry}
              style={styles.try}
              hitSlop={4}
              testID={`feature-preview-try-${id}`}
            >
              <Text style={styles.tryLabel}>{t("featurePreviews.try")}</Text>
              <Icon name="arrow-right" size={12} color={colors.button.text.label} />
            </Pressable>
          ) : (
            <View />
          )}
          {count > 1 ? <ProgressDots count={count} current={index} /> : null}
        </View>
      </View>
      <IconButton
        icon="xmark"
        label={t("featurePreviews.close")}
        size={15}
        color={colors.text.secondary}
        onPress={onClose}
        style={styles.close}
        testID={`feature-preview-close-${id}`}
      />
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  dot: {
    position: "absolute",
    width: PREVIEW_DOT,
    height: PREVIEW_DOT,
    borderRadius: PREVIEW_DOT / 2,
    borderWidth: 2,
    backgroundColor: palette.orange
  },
  passThrough: { pointerEvents: "none" },
  block: { borderRadius: radius.md, backgroundColor: colors.background.app, overflow: "hidden" },
  page: { flexDirection: "row", gap: 12, padding: 12 },
  text: { flex: 1, minWidth: 0, gap: 3, paddingRight: 28 },
  title: { ...sans(700), fontSize: 14.5, lineHeight: 19, color: colors.text.primary },
  body: { ...sans(500), fontSize: 12.5, lineHeight: 17, color: colors.text.secondary },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: "auto",
    marginRight: -28
  },
  try: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  tryLabel: { ...sans(700), fontSize: 13.5, color: colors.button.text.label },
  close: { position: "absolute", top: 2, right: 2 }
}));
