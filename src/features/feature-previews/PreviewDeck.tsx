import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AppState, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming
} from "react-native-reanimated";

import { useNotificationClearance } from "@/features/notifications/NotificationsProvider";
import { makeStyles, motion, radius } from "@/theme";

import { PREVIEW_CARD_WIDTH, PreviewCard } from "./PreviewCard";
import type { PreviewId } from "./registry";
import type { Previews } from "./usePreviews";

export { PREVIEW_CARD_WIDTH };

/** The stack's room from the bottom and right edges of the content (as the notifications'). */
export const PREVIEW_EDGE = 22;
/** The cards behind the one in front: at most two shown, each 8 pt higher and smaller. */
const BEHIND = 2;
const BEHIND_SHIFT = 8;
/** How much smaller each edge behind is: 0.96, then 0.92. */
const BEHIND_SHRINK = 0.04;
/** The next card moves forward this long after the one closed starts leaving. */
const ADVANCE_DELAY = 60;
/** With Reduce Motion, everything only fades, this long. */
const FADE_MS = 200;

// The notifications' curves (NotificationsProvider.tsx): in with an ease-out, out with an ease-in.
const IN_EASING = Easing.bezier(0.2, 0.7, 0.3, 1);
const OUT_EASING = Easing.bezier(0.42, 0, 1, 1);
/** How far a card rises as it comes in, and sinks as it leaves (as a notification). */
const IN_SHIFT = 12;
const OUT_SHIFT = 8;

/** Whether the app is in front: the scenes stop in the background. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state !== "background")
    );
    return () => subscription.remove();
  }, []);
  return active;
}

/**
 * The previews of a computer: a stack of cards at the bottom right of the content, over the
 * screens, under the panels (a panel shown is no calm: they leave). The newest version's first in
 * front, at most two edges behind it. It comes in as a notification does (rising 12 pt, fading in)
 * and leaves sinking 8 pt; a card closed leaves so, and the next moves forward 60 ms later. With
 * Reduce Motion, they only fade. The notifications keep clear of it (useNotificationClearance).
 */
export function PreviewDeck({ previews }: { previews: Previews }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const active = useAppActive();
  const { due, passed, total, arrived, close, act } = previews;
  const shown = arrived && due.length > 0;

  // Kept while the stack leaves, with what it showed.
  const [mounted, setMounted] = useState(shown);
  const [kept, setKept] = useState({ due, passed, total });
  if (shown && !mounted) setMounted(true);
  if (shown && (kept.due.join() !== due.join() || kept.passed !== passed || kept.total !== total)) {
    setKept({ due, passed, total });
  }
  const leaveMs = reduceMotion ? FADE_MS : motion.notificationOut;
  useEffect(() => {
    if (shown || !mounted) return;
    const timer = setTimeout(() => setMounted(false), leaveMs);
    return () => clearTimeout(timer);
  }, [shown, mounted, leaveMs]);

  // The card closed, leaving over the next as it stood, and the card that moved forward in its place.
  const [leaving, setLeaving] = useState<{ id: PreviewId; index: number; count: number } | null>(
    null
  );
  const [advanced, setAdvanced] = useState<PreviewId | null>(null);
  useEffect(() => {
    if (leaving === null) return;
    const timer = setTimeout(() => setLeaving(null), leaveMs);
    return () => clearTimeout(timer);
  }, [leaving, leaveMs]);

  const [height, setHeight] = useState(0);
  const { due: cards, passed: index, total: count } = shown ? previews : kept;
  const front = cards[0];
  const behind = cards.slice(1, 1 + BEHIND);
  useNotificationClearance(
    shown && height > 0
      ? {
          right: PREVIEW_EDGE,
          bottom: PREVIEW_EDGE,
          width: PREVIEW_CARD_WIDTH,
          height: height + BEHIND_SHIFT * behind.length
        }
      : null
  );

  const visible = useSharedValue(0);
  useEffect(() => {
    visible.set(
      withTiming(shown ? 1 : 0, {
        duration: reduceMotion ? FADE_MS : shown ? motion.notificationIn : motion.notificationOut,
        easing: reduceMotion ? Easing.linear : shown ? IN_EASING : OUT_EASING,
        reduceMotion: ReduceMotion.Never
      })
    );
  }, [shown, reduceMotion, visible]);
  const deckStyle = useAnimatedStyle(() => {
    const v = visible.get();
    const shift = reduceMotion ? 0 : shown ? (1 - v) * IN_SHIFT : (1 - v) * OUT_SHIFT;
    return { opacity: v, transform: [{ translateY: shift }] };
  }, [reduceMotion, shown]);

  if (!mounted || front === undefined) return null;

  // It leaves as the next comes forward; tried with the account closed, once its passkey opened it.
  const dismiss = (id: PreviewId, tried: boolean) => {
    const leave = () => {
      setLeaving({ id, index, count });
      setAdvanced(cards[1] ?? null);
    };
    if (tried) {
      act(id, leave);
      return;
    }
    leave();
    close(id);
  };

  return (
    <Animated.View
      style={[styles.deck, { bottom: insets.bottom + PREVIEW_EDGE }, deckStyle]}
      pointerEvents={shown ? "box-none" : "none"}
      role="region"
      aria-label={t("featurePreviews.region")}
      testID="feature-preview-deck"
    >
      {behind.map((id, edge) => <Behind key={id} depth={edge + 1} height={height} />).reverse()}
      <Front key={front} advanced={advanced === front} reduceMotion={reduceMotion}>
        <PreviewCard
          id={front}
          index={index}
          count={count}
          playing={shown && active && leaving === null}
          interactive={shown}
          onClose={() => dismiss(front, false)}
          onTry={() => dismiss(front, true)}
          onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        />
      </Front>
      {leaving !== null && leaving.id !== front ? (
        <Leaving key={`leaving-${leaving.id}`} reduceMotion={reduceMotion}>
          <PreviewCard
            {...leaving}
            playing={false}
            interactive={false}
            onClose={() => undefined}
            onTry={() => undefined}
          />
        </Leaving>
      ) : null}
    </Animated.View>
  );
}

/** The card in front: in place, or moving forward from the first edge behind (`advanced`). */
function Front({
  advanced,
  reduceMotion,
  children
}: {
  advanced: boolean;
  reduceMotion: boolean;
  children: ReactNode;
}) {
  const [from] = useState(advanced);
  const progress = useSharedValue(from ? 0 : 1);
  useEffect(() => {
    if (!from) return;
    progress.set(
      withDelay(
        ADVANCE_DELAY,
        withTiming(1, {
          duration: reduceMotion ? FADE_MS : motion.notificationIn,
          easing: reduceMotion ? Easing.linear : IN_EASING,
          reduceMotion: ReduceMotion.Never
        }),
        ReduceMotion.Never
      )
    );
  }, [from, reduceMotion, progress]);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    if (reduceMotion) return { opacity: from ? p : 1 };
    return {
      transform: [{ translateY: (1 - p) * -BEHIND_SHIFT }, { scale: 1 - (1 - p) * BEHIND_SHRINK }]
    };
  }, [reduceMotion, from]);
  return <Animated.View style={[styles.front, style]}>{children}</Animated.View>;
}

/** The card closed, sinking 8 pt as it fades out over the next (only fading with Reduce Motion). */
function Leaving({ reduceMotion, children }: { reduceMotion: boolean; children: ReactNode }) {
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.set(
      withTiming(1, {
        duration: reduceMotion ? FADE_MS : motion.notificationOut,
        easing: reduceMotion ? Easing.linear : OUT_EASING,
        reduceMotion: ReduceMotion.Never
      })
    );
  }, [reduceMotion, progress]);
  const style = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: 1 - p,
      transform: [{ translateY: reduceMotion ? 0 : p * OUT_SHIFT }]
    };
  }, [reduceMotion]);
  return (
    <Animated.View style={[styles.leaving, style]} pointerEvents="none">
      {children}
    </Animated.View>
  );
}

/** An edge of a card behind the one in front: `depth` 1 or 2, higher and smaller. */
function Behind({ depth, height }: { depth: number; height: number }) {
  const themed = useStyles();
  const target = useSharedValue(depth);
  useEffect(() => {
    target.set(
      withDelay(
        ADVANCE_DELAY,
        withTiming(depth, {
          duration: motion.notificationIn,
          easing: IN_EASING,
          reduceMotion: ReduceMotion.System
        }),
        ReduceMotion.Never
      )
    );
  }, [depth, target]);
  const style = useAnimatedStyle(() => {
    const d = target.get();
    return {
      transform: [{ translateY: -BEHIND_SHIFT * d }, { scale: 1 - BEHIND_SHRINK * d }]
    };
  });
  return (
    <Animated.View
      style={[styles.behind, themed.behind, { height }, style]}
      pointerEvents="none"
      testID="feature-preview-behind"
    />
  );
}

const styles = StyleSheet.create({
  front: { transformOrigin: "top" },
  leaving: { position: "absolute", left: 0, right: 0, bottom: 0, transformOrigin: "top" },
  behind: { position: "absolute", left: 0, right: 0, bottom: 0, transformOrigin: "top" }
});

const useStyles = makeStyles(({ colors, shadow }) => ({
  deck: { position: "absolute", right: PREVIEW_EDGE, width: PREVIEW_CARD_WIDTH },
  behind: {
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: `${shadow.card}, 0 0 0 1px ${colors.border.faint}`
  }
}));
