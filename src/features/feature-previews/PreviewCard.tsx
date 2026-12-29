import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import {
  Platform,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewInstance,
  type ViewStyle
} from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ProgressDots } from "@/components/ui/ProgressDots";
import { FadeInPlace } from "@/components/ui/sheet-pages";
import { Text } from "@/components/ui/Text";
import { noteLanguage, previewTextOf, type PreviewText } from "@/features/release-notes/releases";
import { makeStyles, palette, radius, sans, space } from "@/theme";

import { previewOf, type PreviewId } from "./registry";
import { SCENES } from "./scenes";

/** A computer's card: its width, its scene's (SCENE_SIZE) plus its padding. */
export const PREVIEW_CARD_WIDTH = 256;
const PADDING = 12;
/** How far the label of "Try it" is from its button's edge: it lines up with the text above. */
export const TRY_INSET = space[6];

/**
 * "New" (with "· 1 of 2" when there are several to see): over a preview's title, in the accent's
 * text colour, after the sparkles.
 */
function PreviewEyebrow({ index, count }: { index: number; count: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.eyebrow}>
      <Icon name="wand-magic-sparkles" size={10} color={palette.orange} />
      <Text numberOfLines={1} style={styles.eyebrowLabel}>
        {count > 1
          ? t("featurePreviews.newCount", { index: index + 1, count })
          : t("featurePreviews.new")}
      </Text>
    </View>
  );
}

/**
 * Where the preview shown stands among those to see: "New · 1 of 3" and, at the end of the line,
 * the dots (none for a single one). Kept in place from one to the next, the count fades into the
 * next one's and the dots move (at once with Reduce Motion).
 */
export function PreviewProgress({ index, count }: { index: number; count: number }) {
  const styles = useStyles();
  const reduceMotion = useReducedMotion();
  return (
    <View style={styles.progress}>
      <View style={styles.shrink}>
        <FadeInPlace page={reduceMotion ? 0 : index}>
          <PreviewEyebrow index={index} count={count} />
        </FadeInPlace>
      </View>
      {count > 1 ? (
        <View testID="feature-preview-dots">
          <ProgressDots count={count} current={index} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * "Try it", a quiet link under a preview's sentence; nothing for one that leads nowhere. As wide as
 * its label in a line of its own (`style`), whose edge is out by TRY_INSET: on the button itself,
 * that margin would take as much from its label. `onLayout`: the button's.
 */
export function PreviewTry({
  id,
  onPress,
  onLayout,
  style
}: {
  id: PreviewId;
  onPress: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (previewOf(id).action === undefined) return null;
  return (
    <View style={[styles.try, style]}>
      <View onLayout={onLayout} testID={`feature-preview-try-width-${id}`}>
        <Button
          variant="text"
          size="sm"
          fullWidth={false}
          onPress={onPress}
          accessory={(color) => <Icon name="arrow-right" size={13} color={color} />}
          testID={`feature-preview-try-${id}`}
        >
          {t("featurePreviews.try")}
        </Button>
      </View>
    </View>
  );
}

/** "Next", or "Done" on the `last` one left: the preview is seen, and gives way to the next. */
export function PreviewNext({
  id,
  last,
  onPress
}: {
  id: PreviewId;
  last: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Button size="sm" onPress={onPress} testID={`feature-preview-next-${id}`}>
      {t(last ? "featurePreviews.done" : "featurePreviews.next")}
    </Button>
  );
}

/** A preview's title and sentence in the UI's language: its line of the notes (previewTextOf). */
export function usePreviewText(id: PreviewId): PreviewText {
  const { i18n } = useTranslation();
  return previewTextOf(id, noteLanguage(i18n.resolvedLanguage)) ?? { title: "", body: "" };
}

/**
 * A preview on a computer (PreviewDeck): its scene, where it stands (`index` of `count`), its title
 * and sentence, "Try it" when it leads somewhere, and "Next" across the card ("Done" on the last).
 * Only the card in front plays (`playing`), and takes taps (`interactive`). On the web, Escape does
 * as "Next" while the focus is in it.
 */
export function PreviewCard({
  id,
  index,
  count,
  playing,
  interactive = true,
  onClose,
  onTry,
  onLayout
}: {
  id: PreviewId;
  index: number;
  count: number;
  playing: boolean;
  interactive?: boolean;
  onClose: () => void;
  onTry: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const text = usePreviewText(id);
  const Scene = SCENES[id];
  const card = useRef<ViewInstance>(null);
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (Platform.OS !== "web" || !interactive || typeof document === "undefined") return;
    const onKey = (event: KeyboardEvent) => {
      const node = card.current as unknown as { contains?: (node: unknown) => boolean } | null;
      if (event.key === "Escape" && node?.contains?.(document.activeElement)) closeRef.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [interactive]);

  return (
    <View
      ref={card}
      style={styles.card}
      onLayout={onLayout}
      pointerEvents={interactive ? "auto" : "none"}
      testID={`feature-preview-${id}`}
    >
      <Scene playing={playing} layout="desktop" />
      <View style={styles.text}>
        <PreviewProgress index={index} count={count} />
        <Text accessibilityRole="header" style={styles.title}>
          {text.title}
        </Text>
        <Text style={styles.body}>{text.body}</Text>
        <PreviewTry id={id} onPress={onTry} />
      </View>
      <View style={previewOf(id).action !== undefined ? styles.next : styles.nextAlone}>
        <PreviewNext id={id} last={index === count - 1} onPress={onClose} />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  card: {
    width: PREVIEW_CARD_WIDTH,
    padding: PADDING,
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: `${shadow.card}, 0 0 0 1px ${colors.border.faint}`
  },
  text: { paddingTop: 12, paddingHorizontal: 4, gap: 4 },
  progress: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12
  },
  shrink: { flexShrink: 1 },
  eyebrow: { flexDirection: "row", alignItems: "center", gap: 6 },
  eyebrowLabel: {
    ...sans(700),
    fontSize: 11,
    letterSpacing: 0.44,
    textTransform: "uppercase",
    color: colors.text.accent,
    flexShrink: 1
  },
  title: {
    ...sans(700),
    fontSize: 17,
    lineHeight: 22,
    letterSpacing: -0.34,
    color: colors.text.primary
  },
  body: { ...sans(500), fontSize: 13.5, lineHeight: 19, color: colors.text.secondary },
  try: { flexDirection: "row", marginLeft: -TRY_INSET },
  next: { paddingTop: 4 },
  nextAlone: { paddingTop: 12 }
}));
