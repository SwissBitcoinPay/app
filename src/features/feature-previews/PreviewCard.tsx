import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, View, type LayoutChangeEvent, type ViewInstance } from "react-native";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { ProgressDots } from "@/components/ui/ProgressDots";
import { Text } from "@/components/ui/Text";
import { noteLanguage, previewTextOf, type PreviewText } from "@/features/release-notes/releases";
import { makeStyles, palette, radius, sans, useTheme } from "@/theme";

import { previewOf, type PreviewId } from "./registry";
import { SCENES } from "./scenes";

/** A computer's card: its width, its scene's (SCENE_SIZE) plus its padding. */
export const PREVIEW_CARD_WIDTH = 256;
const PADDING = 12;
/** Its cross: a 30 pt disc in a 44 pt target. */
const CLOSE_TARGET = 44;
const CLOSE_DISC = 30;

/**
 * "New" (with "· 1 of 2" when `index` and `count` are given, several to see): over a preview's
 * title, in the accent's text colour, after the sparkles.
 */
export function PreviewEyebrow({ index, count }: { index?: number; count?: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.eyebrow}>
      <Icon name="wand-magic-sparkles" size={10} color={palette.orange} />
      <Text numberOfLines={1} style={styles.eyebrowLabel}>
        {index !== undefined && count !== undefined && count > 1
          ? t("featurePreviews.newCount", { index: index + 1, count })
          : t("featurePreviews.new")}
      </Text>
    </View>
  );
}

/** A preview's title and sentence in the UI's language: its line of the notes (previewTextOf). */
export function usePreviewText(id: PreviewId): PreviewText {
  const { i18n } = useTranslation();
  return previewTextOf(id, noteLanguage(i18n.resolvedLanguage)) ?? { title: "", body: "" };
}

/**
 * A preview on a computer (PreviewDeck): its scene, "New" (of `count`, several to see), its title
 * and sentence, "Try it" across the card when it leads somewhere, the dots of the previews to see,
 * and its cross over the scene. Only the card in front plays (`playing`), and takes taps
 * (`interactive`). On the web, Escape closes it while the focus is in it.
 */
export function PreviewCard({
  id,
  count,
  playing,
  interactive = true,
  onClose,
  onTry,
  onLayout
}: {
  id: PreviewId;
  count: number;
  playing: boolean;
  interactive?: boolean;
  onClose: () => void;
  onTry: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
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
        <PreviewEyebrow index={0} count={count} />
        <Text accessibilityRole="header" style={styles.title}>
          {text.title}
        </Text>
        <Text style={styles.body}>{text.body}</Text>
      </View>
      {previewOf(id).action !== undefined ? (
        <View style={styles.action}>
          <Button
            variant="secondary"
            size="sm"
            fullWidth
            onPress={onTry}
            accessory={(color) => <Icon name="arrow-right" size={13} color={color} />}
            testID={`feature-preview-try-${id}`}
          >
            {t("featurePreviews.try")}
          </Button>
        </View>
      ) : null}
      {count > 1 ? (
        <View style={styles.dots}>
          <ProgressDots count={count} current={0} />
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("featurePreviews.close")}
        onPress={onClose}
        style={styles.close}
        testID={`feature-preview-close-${id}`}
      >
        <View style={styles.closeDisc}>
          <Icon name="xmark" size={13} color={colors.text.primary} />
        </View>
      </Pressable>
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
  action: { paddingTop: 12 },
  dots: { paddingTop: 10, alignItems: "center" },
  close: {
    position: "absolute",
    top: PADDING - (CLOSE_TARGET - CLOSE_DISC) / 2 + 2,
    right: PADDING - (CLOSE_TARGET - CLOSE_DISC) / 2 + 2,
    width: CLOSE_TARGET,
    height: CLOSE_TARGET,
    alignItems: "center",
    justifyContent: "center"
  },
  closeDisc: {
    width: CLOSE_DISC,
    height: CLOSE_DISC,
    borderRadius: CLOSE_DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.surface,
    boxShadow: shadow.raised
  }
}));
