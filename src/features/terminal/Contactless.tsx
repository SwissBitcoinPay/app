import type { ReactNode, Ref } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, View, type ViewInstance } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import { buttonLook } from "@/components/ui/Button";
import { usePulse } from "@/components/ui/pulse";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/components/ui/useEased";
import { useHover } from "@/components/ui/useHover";
import { useBoltCardImage } from "@/features/card/boltcard-image";
import { control, makeStyles, motion, sans, space, stroke, tracked, type, useTheme } from "@/theme";

/*
 * The contactless ways to pay under the charge screen's code. Android listens on its own: a line
 * invites the card, over round buttons for the other ways. The iPhone and the web read on a press:
 * buttons side by side, under a line.
 */

/**
 * The line of the contactless ways: what is waited for or under way, between two rules. `active`:
 * the merchant asked for it (the payer's phone), in the primary text.
 */
export function ContactlessLine({
  leading,
  active = false,
  rules = true,
  testID,
  children
}: {
  /** Before the text: the BoltCard's logo, a phone. */
  leading?: ReactNode;
  active?: boolean;
  rules?: boolean;
  testID?: string;
  children: string;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.line, leading !== undefined && styles.lineTall]} testID={testID}>
      {rules ? <View style={styles.rule} /> : null}
      {leading}
      <Text style={[styles.text, active && styles.textActive]} accessibilityLiveRegion="polite">
        {children}
      </Text>
      {rules ? <View style={styles.rule} /> : null}
    </View>
  );
}

/** The iPhone's buttons on a small phone (waitingLayout's `compact`). */
export const COMPACT_BUTTON = { height: 52 };

/** The height of a line without a logo, "or contactless". */
export const CONTACTLESS_LINE = 20;

/**
 * The iPhone's and the web's ways: `line` ("or contactless" by default), then their buttons.
 * `notice`: in the line's place, which fades out, then in again once the notice goes.
 */
export function ContactlessButtons({
  line,
  notice,
  rowRef,
  children
}: {
  line?: ReactNode;
  notice?: ReactNode;
  /** The buttons' row. */
  rowRef?: Ref<ViewInstance>;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const replaced = notice !== undefined;
  const shown = useEased(replaced ? 0 : 1, { duration: motion.fast, easing: Easing.linear });
  const fade = useAnimatedStyle(() => ({ opacity: shown.get() }));
  return (
    <View style={styles.buttons}>
      <Animated.View style={[replaced && styles.lineReplaced, fade]} {...outOfReach(replaced)}>
        {line ?? <ContactlessLine>{t("pos.orContactless")}</ContactlessLine>}
      </Animated.View>
      {notice}
      <View ref={rowRef} style={styles.buttonsRow}>
        {children}
      </View>
    </View>
  );
}

/** Android: a round button, its name under it. */
export function RoundButton({
  label,
  disabled = false,
  onPress,
  accessibilityHint,
  testID,
  children
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
  accessibilityHint?: string;
  testID?: string;
  /** What the disc holds. */
  children: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const { hovered, hoverProps } = useHover();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      {...hoverProps}
      style={styles.round}
      testID={testID}
    >
      {({ pressed }) => {
        const look = buttonLook(theme, "secondary", hovered && !disabled, pressed && !disabled);
        return (
          <>
            <View
              style={[
                styles.disc,
                disabled
                  ? styles.discDisabled
                  : { backgroundColor: look.bg, borderColor: look.ring, boxShadow: look.boxShadow }
              ]}
            >
              {children}
            </View>
            <Text style={[styles.roundLabel, disabled && styles.roundLabelDisabled]}>{label}</Text>
          </>
        );
      }}
    </Pressable>
  );
}

/** Where the logo's contactless waves start, as a share of its width. */
const WAVES_FROM = 0.62;

/**
 * The BoltCard logo; `listening`, its waves alone pulse (a card may be tapped now), still with
 * Reduce Motion.
 */
export function BoltCardMark({ size, listening = false }: { size: number; listening?: boolean }) {
  const styles = useStyles();
  const source = useBoltCardImage();
  const still = useReducedMotion();
  const pulse = usePulse(listening && !still);
  const waves = useAnimatedStyle(() => ({ opacity: pulse.get() }));
  const image = { width: size, height: size };
  return (
    <View style={image}>
      <View style={[styles.cut, { left: 0, width: size * WAVES_FROM }]}>
        <Image source={source} style={image} accessibilityIgnoresInvertColors />
      </View>
      <Animated.View style={[styles.cut, { right: 0, width: size * (1 - WAVES_FROM) }, waves]}>
        <Image
          source={source}
          style={[image, { marginLeft: -size * WAVES_FROM }]}
          accessibilityIgnoresInvertColors
        />
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  line: {
    alignSelf: "stretch",
    minHeight: CONTACTLESS_LINE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 11
  },
  lineTall: { minHeight: 36 },
  lineReplaced: { position: "absolute", top: 0, left: 0, right: 0 },
  rule: { flex: 1, minWidth: space[5], height: 1, backgroundColor: colors.border.subtle },
  text: {
    ...sans(500),
    flexShrink: 1,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.secondary,
    textAlign: "center"
  },
  textActive: { color: colors.text.primary },
  buttons: { alignSelf: "stretch", gap: space[5] },
  buttonsRow: { flexDirection: "row", alignItems: "flex-start", gap: space[5] },
  round: { width: 150, maxWidth: "50%", alignItems: "center", gap: space[3] },
  disc: {
    width: control.lg,
    height: control.lg,
    borderRadius: control.lg / 2,
    borderWidth: stroke.control,
    alignItems: "center",
    justifyContent: "center"
  },
  discDisabled: { backgroundColor: colors.background.subtle, borderColor: "transparent" },
  roundLabel: {
    ...sans(500),
    fontSize: type.meta,
    lineHeight: 15,
    color: colors.text.primary,
    textAlign: "center"
  },
  roundLabelDisabled: { color: colors.text.disabled },
  cut: { position: "absolute", top: 0, bottom: 0, overflow: "hidden" }
}));
