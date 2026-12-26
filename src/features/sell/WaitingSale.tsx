import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Masked } from "@/components/ui/Discreet";
import { Fold, useFade } from "@/components/ui/Fold";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/components/ui/useEased";
import { isPayoutCurrency } from "@/config/payout-currencies";
import {
  currencyColors,
  gutter,
  makeStyles,
  motion,
  palette,
  radius,
  sans,
  type,
  useTheme
} from "@/theme";

/*
 * "Waiting to be sold", under the balance of "Wallet": the share to convert that is not sold yet
 * (src/lib/mtpelerin/split.ts), what its sale waits for, and "Keep in bitcoin". On a phone a card
 * with its actions under it, on a computer one row. Kept, the card turns green and says so, then
 * folds away; emptied by its sale, it only folds.
 */

/** How long the card says it is kept in bitcoin, before it folds. */
export const KEPT_MS = 900;

const CHECK_EASING = Easing.bezier(0, 0, 0.58, 1);

export type WaitingAction = {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  onPress: () => void;
};

export type Waiting = {
  /** What the sale waits for. */
  caption: string;
  /** The share at the current rate, its currency included; null without a rate. */
  fiat: string | null;
  sats: string;
  /** What the merchant can do towards the sale; none when it is made by itself, or never. */
  action: WaitingAction | null;
};

export function WaitingSale({
  waiting,
  kept,
  currency,
  onKeep
}: {
  /** Null: nothing waits, the card folds away. */
  waiting: Waiting | null;
  /** Just kept in bitcoin: the card says it (KEPT_MS). */
  kept: boolean;
  /** The payout currency: the colour of the disc. */
  currency: string;
  onKeep: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const reduceMotion = useReducedMotion();
  // What it folds away with: what it showed last.
  const [shown, setShown] = useState(waiting);
  if (waiting !== null && !kept && waiting !== shown) setShown(waiting);
  if (shown === null) return null;

  const { action, caption, fiat, sats } = shown;
  const keep: WaitingAction = { label: t("sell.waiting.keep"), onPress: onKeep };
  const row = (
    <View style={[styles.row, desktop && styles.rowDesktop]}>
      <View
        style={[
          styles.disc,
          {
            backgroundColor: isPayoutCurrency(currency)
              ? currencyColors[currency].fill
              : palette.stone
          }
        ]}
      >
        <Icon name="landmark" size={14} color={palette.white} />
      </View>
      <View style={styles.texts}>
        <Text numberOfLines={1} style={styles.title}>
          {t("sell.waiting.title")}
        </Text>
        <Text style={styles.caption} testID="split-waiting-caption">
          {caption}
        </Text>
      </View>
      <View
        style={[styles.amounts, desktop && styles.amountsDesktop]}
        testID="split-waiting-amount"
      >
        <Masked>
          <Text numberOfLines={1} style={styles.amount}>
            {fiat ?? sats}
          </Text>
        </Masked>
        {fiat === null ? null : (
          <Masked>
            <Text numberOfLines={1} style={styles.sats}>
              {sats}
            </Text>
          </Masked>
        )}
      </View>
      {desktop ? (
        <View style={styles.buttons}>
          {action ? (
            <Button
              variant="secondary"
              size="sm"
              icon={action.icon}
              fullWidth={false}
              disabled={action.disabled}
              onPress={action.onPress}
              testID="split-waiting-action"
            >
              {action.label}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={keep.onPress}
            testID="split-waiting-keep"
          >
            {keep.label}
          </Button>
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={[styles.frame, !desktop && styles.framePhone]}>
      <Fold
        open={waiting !== null || (kept && !reduceMotion)}
        style={[styles.inset, desktop && styles.insetDesktop]}
      >
        <View style={styles.card} testID="split-waiting">
          {row}
          {desktop ? null : (
            <View style={styles.actions}>
              {action ? <Action {...action} testID="split-waiting-action" /> : null}
              <Action {...keep} separated={action !== null} testID="split-waiting-keep" />
            </View>
          )}
          {kept ? <Kept label={t("sell.waiting.kept")} /> : null}
        </View>
      </Fold>
    </View>
  );
}

/** A phone's action, under the card's row: its label alone, in the accent colour. */
function Action({
  label,
  disabled = false,
  onPress,
  separated = false,
  testID
}: WaitingAction & { separated?: boolean; testID: string }) {
  const styles = useStyles();
  return (
    <Pressable
      role="button"
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        separated && styles.actionSeparated,
        pressed && styles.actionPressed
      ]}
      testID={testID}
    >
      <Text numberOfLines={1} style={[styles.actionText, disabled && styles.actionDisabled]}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Over the card, just kept in bitcoin: green, its check growing into place. */
function Kept({ label }: { label: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [arrived, setArrived] = useState(false);
  const opacity = useFade(arrived);
  const scale = useEased(arrived ? 1 : 0.6, {
    duration: motion.keptCheck,
    easing: CHECK_EASING,
    animate: !reduceMotion
  });
  const faded = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const grown = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  return (
    <Animated.View
      role="status"
      style={[StyleSheet.absoluteFill, styles.kept, faded]}
      onLayout={() => setArrived(true)}
      testID="split-kept-in-bitcoin"
    >
      <Animated.View style={[styles.keptDisc, grown]}>
        <Icon name="check" size={18} color={colors.success.fg} />
      </Animated.View>
      <Text style={styles.keptText}>{label}</Text>
    </Animated.View>
  );
}

/** Under the card, the room of its shadow. */
const SHADOW_ROOM = 16;

const useStyles = makeStyles(({ colors, shadow }) => ({
  // Its fold clips what it holds: the card's shadow keeps its room inside it, taken back around.
  frame: { marginBottom: -SHADOW_ROOM },
  framePhone: { marginHorizontal: -gutter },
  inset: {
    paddingTop: 26,
    paddingBottom: SHADOW_ROOM,
    paddingHorizontal: gutter
  },
  insetDesktop: { paddingTop: 22, paddingHorizontal: 38 },
  card: {
    overflow: "hidden",
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 68,
    paddingVertical: 12,
    paddingHorizontal: 16
  },
  rowDesktop: { minHeight: 72, paddingVertical: 14 },
  disc: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center"
  },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  title: { ...sans(600), fontSize: 15, lineHeight: 21, color: colors.text.primary },
  caption: { ...sans(500), fontSize: 12.5, lineHeight: 17, color: colors.text.secondary },
  amounts: { alignItems: "flex-end", gap: 1 },
  amountsDesktop: { marginRight: 10 },
  amount: {
    ...sans(600),
    fontSize: 15,
    lineHeight: 21,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  sats: {
    ...sans(500),
    fontSize: 12,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  buttons: { flexDirection: "row", gap: 10 },
  actions: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderTopColor: colors.border.subtle
  },
  action: {
    flex: 1,
    minWidth: 0,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8
  },
  actionSeparated: { borderLeftWidth: 1, borderLeftColor: colors.border.subtle },
  actionPressed: { opacity: 0.6 },
  actionText: { ...sans(700), fontSize: 15, letterSpacing: -0.15, color: colors.text.accent },
  actionDisabled: { color: colors.text.secondary },
  kept: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: colors.success.bg
  },
  keptDisc: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.surface
  },
  keptText: { ...sans(700), fontSize: type.body, color: colors.success.fg }
}));
