import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import {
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
  useReducedMotion,
  useSharedValue,
  withTiming
} from "react-native-reanimated";

import { NAV_EASING } from "@/components/ui/easing";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import { makeStyles, motion, palette, radius, sans, useTheme } from "@/theme";

import { PreviewNext, PreviewProgress, PreviewTry, TRY_INSET, usePreviewText } from "./PreviewCard";
import { previewOf, type PreviewId } from "./registry";
import { SCENES } from "./scenes";
import { SCENE_SIZE } from "./scenes/Scene";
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
/** "Next": how long a preview takes to slide out, the next one in; with Reduce Motion, to fade. */
const SLIDE_MS = 300;
const FADE_MS = 200;
const SLIDE = { duration: SLIDE_MS, easing: NAV_EASING, reduceMotion: ReduceMotion.Never };
const FADE = { duration: FADE_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never };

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
 * one at a time, swiped from one to the next between where it stands and "Next", which stay in
 * place. "Try it" opens its screen (the panel closes: `onLeave`), "Next" sees the one shown, which
 * slides out as the next slides in; swiping sees none. The last one seen ("Done"), the block folds
 * away.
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
  const reduceMotion = useReducedMotion();
  const { due, passed, total, close, act } = previews;
  const [width, setWidth] = useState(0);
  const scroll = useRef<ScrollViewInstance>(null);
  // Kept while it folds away, with the last preview it showed.
  const [kept, setKept] = useState({ due, passed, total });
  if (
    due.length > 0 &&
    (kept.due.join() !== due.join() || kept.passed !== passed || kept.total !== total)
  ) {
    setKept({ due, passed, total });
  }
  const folding = due.length === 0;
  const { due: shown, passed: before, total: count } = folding ? kept : previews;
  // The page in sight, followed by its preview: one before it may go (seen on another device). Its
  // own gone, the page that took its place, or the last.
  const [page, setPage] = useState({ id: shown[0], index: 0 });
  const found = shown.indexOf(page.id!);
  const at = found >= 0 ? found : Math.min(page.index, Math.max(0, shown.length - 1));
  const current = shown[at];
  if (current !== page.id || at !== page.index) setPage({ id: current, index: at });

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

  // Back on its page once the pages or their width change, never while a swipe goes from one to
  // the next.
  const place = useEffectEvent(() => {
    if (width > 0) scroll.current?.scrollTo({ x: at * width, animated: false });
  });
  const pages = shown.join();
  useEffect(() => place(), [width, pages]);

  // The preview "Next" was pressed on, seen: it slides out over the pages, already without it,
  // while they slide in after it. The scroll itself never moves: it has no duration to set, and
  // the web snaps it to a page.
  const [leaving, setLeaving] = useState<PreviewId | null>(null);
  const entering = useSharedValue(0);
  useEffect(() => {
    if (leaving === null) return;
    entering.set(1);
    entering.set(withTiming(0, SLIDE));
    const timer = setTimeout(() => setLeaving(null), reduceMotion ? FADE_MS : SLIDE_MS);
    return () => clearTimeout(timer);
  }, [leaving, reduceMotion, entering]);
  const enteringStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: reduceMotion ? 0 : entering.get() * width }] }),
    [reduceMotion, width]
  );

  if (current === undefined) return null;
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const index = Math.round(event.nativeEvent.contentOffset.x / width);
    const id = shown[index];
    if (id !== undefined && index !== at) setPage({ id, index });
  };
  const next = () => {
    if (shown.length > 1) setLeaving(current);
    close(current);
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
        <View style={styles.head}>
          <PreviewProgress index={before + at} count={count} />
        </View>
        <View style={styles.pages}>
          <Animated.View style={enteringStyle} testID="feature-preview-pages">
            <ScrollView
              ref={scroll}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={16}
              onScroll={onScroll}
              scrollEnabled={shown.length > 1}
              testID="feature-preview-scroll"
            >
              {shown.map((id) => (
                <PreviewPage
                  key={id}
                  id={id}
                  width={width}
                  playing={open && !folding && leaving === null && id === current}
                  current={id === current}
                  onTry={() => {
                    onLeave();
                    act(id);
                  }}
                />
              ))}
            </ScrollView>
          </Animated.View>
          {leaving !== null ? (
            <Leaving key={leaving} width={width} reduceMotion={reduceMotion}>
              <PreviewPage
                id={leaving}
                width={width}
                playing={false}
                current={false}
                onTry={() => undefined}
              />
            </Leaving>
          ) : null}
        </View>
        <PreviewNext id={current} last={shown.length === 1} onPress={next} />
      </View>
    </Animated.View>
  );
}

/** The preview seen, over the next: it slides out to the left (only fading with Reduce Motion). */
function Leaving({
  width,
  reduceMotion,
  children
}: {
  width: number;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(withTiming(1, reduceMotion ? FADE : SLIDE));
  }, [reduceMotion, progress]);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return reduceMotion ? { opacity: 1 - p } : { transform: [{ translateX: -p * width }] };
  }, [reduceMotion, width]);
  return (
    <Animated.View style={[styles.leaving, style]} testID="feature-preview-leaving">
      {children}
    </Animated.View>
  );
}

/** The gap under the block, above the panel's title. */
const BLOCK_GAP = 14;
/** The block's padding, its pages' on both sides, and the gap between a scene and its text. */
const PADDING = 12;
const SCENE_GAP = 12;

/** A preview's title and sentence beside its phone scene ("What's new" shows them too). */
export function PreviewWords({ id }: { id: PreviewId }) {
  const styles = useStyles();
  const text = usePreviewText(id);
  return (
    <>
      <Text accessibilityRole="header" style={styles.title}>
        {text.title}
      </Text>
      <Text style={styles.body}>{text.body}</Text>
    </>
  );
}

/**
 * One preview of the block, as wide as it (`width`, measured): its scene, its text beside it and
 * "Try it" under the text. The text's column has its width set, the page's less the scene's and the
 * gaps: its title and sentence wrap within it, whole, in any language, and never run under the next
 * page. "Try it" is measured with the page's whole width: wider than the column (a narrow phone,
 * larger text), it goes under the scene, never cut. The pages are as tall as the tallest, "Try it"
 * at the bottom of each.
 */
function PreviewPage({
  id,
  width,
  playing,
  current,
  onTry
}: {
  id: PreviewId;
  width: number;
  playing: boolean;
  current: boolean;
  onTry: () => void;
}) {
  const styles = useStyles();
  const Scene = SCENES[id];
  const [tryWidth, setTryWidth] = useState(0);
  const textWidth = width - 2 * PADDING - SCENE_SIZE.mobile.width - SCENE_GAP;
  const under = textWidth > 0 && tryWidth - 2 * TRY_INSET > textWidth;
  const tryIt = (
    <PreviewTry
      id={id}
      onPress={onTry}
      onLayout={(event) => setTryWidth(event.nativeEvent.layout.width)}
      style={[styles.try, width > 0 ? { width } : null]}
    />
  );
  return (
    <View
      style={[
        styles.page,
        previewOf(id).action === undefined && styles.withoutTry,
        width > 0 ? { width } : null
      ]}
      {...outOfReach(!current)}
      testID={`feature-preview-${id}`}
    >
      <View style={styles.content}>
        <Scene playing={playing} layout="mobile" />
        <View
          style={[styles.text, textWidth > 0 ? { width: textWidth } : null]}
          testID={`feature-preview-text-${id}`}
        >
          <PreviewWords id={id} />
          {under ? null : tryIt}
        </View>
      </View>
      {under ? tryIt : null}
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
  block: {
    padding: PADDING,
    borderRadius: radius.md,
    backgroundColor: colors.background.app,
    overflow: "hidden"
  },
  head: { height: 20, justifyContent: "center" },
  // Across the whole block: a page goes in and out at its edges.
  pages: { marginHorizontal: -PADDING, marginTop: 8, marginBottom: 4, overflow: "hidden" },
  // On the block's ground, over the pages: a row, for its page to be as tall as they are.
  leaving: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
    flexDirection: "row",
    backgroundColor: colors.background.app,
    pointerEvents: "none"
  },
  page: { paddingHorizontal: PADDING, overflow: "hidden" },
  withoutTry: { paddingBottom: 8 },
  content: { flexGrow: 1, flexDirection: "row", gap: SCENE_GAP },
  text: { gap: 3 },
  title: { ...sans(700), fontSize: 15, lineHeight: 20, color: colors.text.primary },
  body: { ...sans(500), fontSize: 13, lineHeight: 18, color: colors.text.secondary },
  // As wide as the page, whatever holds it: its button is measured whole.
  try: { marginTop: "auto" }
}));
