import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View, type TextStyle } from "react-native";

import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import {
  makeStyles,
  radius,
  sans,
  space,
  TITLE_EM,
  tracked,
  tracking,
  type,
  useTheme
} from "@/theme";

import { AutoReturnRing } from "./AutoReturnRing";
import type { CardRefusal } from "./card-refusal";

/** How long a card's refusal covers the code before the code comes back on its own. */
export const REFUSAL_SHOWN_MS = 8_000;

const line = (fontSize: number, lineHeight: number): TextStyle => ({ fontSize, lineHeight });

/** The reason's sizes, from the one read at a glance down to the smallest, and its `next`'s. */
export const REASON_STEPS = [
  { reason: { ...line(type.keypad, 33), letterSpacing: tracking(-0.03, type.keypad) } },
  { reason: { ...line(type.title, 24), letterSpacing: tracked.title } },
  { reason: line(type.action, 22), next: line(type.label, 17) },
  { reason: line(type.body, 18), next: line(type.label, 16) }
] as const;

/** The size to try after `step`, whose content is `height` high in `room`: `step` itself once it fits. */
export function refusalStep(step: number, height: number, room: number): number {
  return height > room && step < REASON_STEPS.length - 1 ? step + 1 : step;
}

/**
 * Over the invoice's code (`CodePlate`'s `notice`), on its whole plate, in red in both themes: why
 * the card did not pay, for the payer to read at a glance. The reason takes the greatest size that
 * fits (REASON_STEPS), nothing seen until it is known; past the smallest one (larger text sizes),
 * the texts scroll over the buttons. The code comes back after REFUSAL_SHOWN_MS, its ring emptying
 * in "Show the code", or at once when pressed: the payer may still scan it. Mounted anew (its
 * `key`) for each refusal, which starts its time again.
 */
export function CardRefusalVeil({
  refusal,
  plate,
  onDone,
  action
}: {
  refusal: CardRefusal;
  /** The plate's side. */
  plate: number;
  onDone: () => void;
  /** Another way out over "Show the code" (a declined bank card's "Send a receipt"). */
  action?: { label: string; icon: IconName; onPress: () => void; testID?: string };
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const [secondsLeft, setSecondsLeft] = useState(REFUSAL_SHOWN_MS / 1000);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((REFUSAL_SHOWN_MS - (Date.now() - started)) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        clearInterval(timer);
        onDone();
      }
    }, 250);
    return () => clearInterval(timer);
    // Started once per refusal (the veil is mounted anew for each).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const small = plate < 300;
  const box = small ? BOX.small : plate < 360 ? BOX.medium : BOX.large;
  const [step, setStep] = useState(0);
  const [placed, setPlaced] = useState(false);
  const heights = useRef({ texts: 0, buttons: 0 });
  const measured = (part: "texts" | "buttons", height: number) => {
    heights.current[part] = height;
    const { texts, buttons } = heights.current;
    if (texts === 0 || buttons === 0) return;
    const room = plate - box.paddingTop - box.paddingBottom - box.gap;
    const next = refusalStep(step, texts + buttons, room);
    setStep(next);
    setPlaced(next === step);
  };
  // A title on two lines has its icon over it, for good: without the icon it may take only one.
  const [stacked, setStacked] = useState(false);

  const size = REASON_STEPS[step];
  const next = "next" in size ? size.next : small ? line(type.body, 19) : line(type.action, 22);
  const color = colors.button.dangerSolid.label;
  return (
    <View style={[styles.veil, box]} testID="card-refusal">
      <ScrollView
        style={[styles.texts, !placed && styles.unseen]}
        alwaysBounceVertical={false}
        onContentSizeChange={(_, height) => measured("texts", height)}
      >
        <View
          accessible
          accessibilityRole="alert"
          accessibilityLiveRegion="assertive"
          style={{ gap: box.gap }}
        >
          <View style={[styles.head, stacked && styles.headStacked]}>
            <Icon name="circle-exclamation" size={type.title} color={color} />
            <Text
              style={styles.title}
              onLayout={(event) => {
                if (event.nativeEvent.layout.height > TITLE_LINE * 1.5) setStacked(true);
              }}
            >
              {refusal.title}
            </Text>
          </View>
          <Text style={[styles.reason, size.reason]} testID="card-refusal-message">
            {refusal.message}
          </Text>
          {refusal.next ? (
            <Text style={[styles.next, next]} testID="card-refusal-next">
              {refusal.next}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      <View
        style={[styles.buttons, !placed && styles.unseen]}
        onLayout={(event) => measured("buttons", event.nativeEvent.layout.height)}
      >
        {action ? (
          <Button
            variant="textOnDark"
            size="sm"
            icon={action.icon}
            fullWidth={false}
            onPress={action.onPress}
            style={styles.button}
            testID={action.testID}
          >
            {action.label}
          </Button>
        ) : null}
        <Button
          variant="textOnDark"
          size="sm"
          fullWidth={false}
          onPress={onDone}
          style={styles.button}
          accessory={(ink) => (
            <AutoReturnRing durationMs={REFUSAL_SHOWN_MS} secondsLeft={secondsLeft} color={ink} />
          )}
          testID="card-refusal-show-code"
        >
          {t("pos.boltcard.refusal.showCode")}
        </Button>
      </View>
    </View>
  );
}

const TITLE_LINE = 24;
/** How far the red goes past the white plate under it, whose rounded corners would show through. */
const OVERLAP = 1;
/** Around the texts and buttons and between them, by the plate's side. */
const BOX = {
  large: { gap: 14, paddingTop: space[7], paddingHorizontal: 24, paddingBottom: 8 },
  medium: { gap: 8, paddingTop: space[5], paddingHorizontal: space[6], paddingBottom: space[2] },
  small: { gap: space[2], paddingTop: space[4], paddingHorizontal: space[6], paddingBottom: 0 }
};

const useStyles = makeStyles(({ colors }) => ({
  veil: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    margin: -OVERLAP,
    borderRadius: radius.lg + OVERLAP,
    backgroundColor: colors.button.dangerSolid.bg
  },
  // Laid out, to be measured, the red alone there.
  unseen: { opacity: 0 },
  texts: { alignSelf: "stretch", flexGrow: 0, flexShrink: 1 },
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8
  },
  headStacked: { flexDirection: "column", gap: space[2] },
  title: {
    ...sans(700),
    flexShrink: 1,
    fontSize: type.title,
    lineHeight: TITLE_LINE,
    letterSpacing: tracking(TITLE_EM / 2, type.title),
    color: colors.button.dangerSolid.label,
    textAlign: "center"
  },
  // Up to 200 characters (MAX_REFUSAL_LENGTH).
  reason: { ...sans(700), color: colors.button.dangerSolid.label, textAlign: "center" },
  next: { ...sans(500), color: colors.button.dangerSolid.label, textAlign: "center" },
  buttons: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", columnGap: 18 },
  button: { paddingHorizontal: 0 }
}));
