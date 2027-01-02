import { useEffect, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import {
  Platform,
  ScrollView,
  View,
  type StyleProp,
  type ViewInstance,
  type ViewStyle
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { AmountBlock, SatsAmount } from "@/components/ui/AmountBlock";
import type { AmountMeasures, CurrencyButton } from "@/components/ui/AnimatedAmount";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Keypad, KEYPAD_HEIGHT, KEYPAD_MIN_HEIGHT } from "@/components/ui/Keypad";
import { outOfReach } from "@/components/ui/reach";
import { Text } from "@/components/ui/Text";
import {
  LeadingAmount,
  Leaving,
  useLeadingSymbol,
  type AmountPath,
  type SymbolPath
} from "@/features/payment-link/page-moves";
import type { KeypadKey } from "@/lib/terminal/amount";
import { makeStyles, motion, sans, space, type, useTheme } from "@/theme";

import { NOTE_MAX_LENGTH, NoteCaption, type NoteCaptionHandle } from "./NoteCaption";
import { POS_COLUMN_WIDTH } from "./PosFrame";

/** On a phone, over the amount; and between its figure and its sats (LeadingAmount). */
export const KEYPAD_TOP = 22;
export const KEYPAD_SATS_GAP = 11;

/** What the keypad's screen shows of the amount being typed. */
export type KeypadShown = {
  /** The figure, its amount in minor units, and every character it can show (AmountBlock). */
  amount: string;
  minor: number;
  glyphs: string;
  /** The till's unit (PosUnit.code). */
  currency: string;
  languageTag: string;
  sats: { value: string; label: string } | null;
  /** In the place of the sats: why there are none, or about what the amount is worth. */
  message: string | null;
  worth: string | null;
  note: string;
  /** What "Charge" charges; none while it is off. */
  due: string | undefined;
};

/** The keypad in use. */
type LiveKeypad = {
  currencyButton: CurrencyButton;
  onKey: (key: KeypadKey) => void;
  onCharge: () => void;
  noteRef: Ref<NoteCaptionHandle>;
  onNote: (note: string) => void;
  /** The note is being written. */
  writing: boolean;
  onWriting: (writing: boolean) => void;
  /** Over "Charge": why it is off. */
  notice: ReactNode;
  /** What the invoice's screen draws it again with (PosEntry): its height, its figure's measures. */
  onHeight: (height: number) => void;
  onScroll: (offset: number) => void;
  onMeasured: (measures: AmountMeasures) => void;
};

/** The keypad drawn again under the invoice's screen, which it gives way to (KeypadEntry.tsx). */
type KeypadCopy = {
  height: number | undefined;
  measured: AmountMeasures | undefined;
  path: AmountPath;
  symbolPath: SymbolPath;
  amountRef: Ref<ViewInstance>;
  figureRef: Ref<ViewInstance>;
  symbolRef: Ref<ViewInstance>;
};

const nothing = () => undefined;
const STILL: SymbolPath = { dx: 0, dy: 0, scale: 1 };

/**
 * The amount typed, its note, the keypad and "Charge": `live`, or a `copy` of it out of reach,
 * whose parts give way (page-moves.tsx).
 *
 * On a phone, the keypad's keys keep their height while the screen has room, and give way down to
 * the touch floor where it has less (a phone as short as an iPhone SE, a larger text size, a
 * phone's browser): "Charge" stays above the dock. Shorter still, the screen scrolls, as the
 * invoice's does. Taps are the screen's own (`outside`, pos/index.tsx): the scroll view takes none
 * of them, nor closes the keyboard of the note being written.
 */
export function KeypadPad({
  shown,
  desktop = false,
  live,
  copy
}: { shown: KeypadShown; desktop?: boolean } & (
  { live: LiveKeypad; copy?: undefined } | { live?: undefined; copy: KeypadCopy }
)) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  // Mobile: while the note is written, the keypad and "Charge" fade out, out of reach, for the
  // keyboard over them. The desktop layout keeps them: no keyboard over them there.
  const hidden = (live?.writing ?? false) && !desktop;
  const keypadShown = useSharedValue(1);
  useEffect(() => {
    keypadShown.set(withTiming(hidden ? 0 : 1, { duration: motion.noteKeypad }));
  }, [hidden, keypadShown]);
  const keypadFade = useAnimatedStyle(() => ({ opacity: keypadShown.get() }));

  const symbolMoves = useLeadingSymbol(copy?.symbolPath ?? STILL);

  const { sats, message, worth } = shown;
  const amount = (
    <View style={styles.amount}>
      <LeadingAmount
        {...(copy?.path ?? { lift: 0 })}
        figure={
          <AmountBlock
            ref={copy?.amountRef}
            figureRef={copy?.figureRef}
            symbolRef={copy?.symbolRef}
            symbolMoves={symbolMoves}
            amount={shown.amount}
            minor={shown.minor}
            glyphs={shown.glyphs}
            currency={shown.currency}
            languageTag={shown.languageTag}
            currencyButton={live?.currencyButton ?? { label: shown.currency, onPress: nothing }}
            measured={copy?.measured}
            onMeasured={live?.onMeasured}
            size="display"
            bold
          />
        }
        // Empty, it keeps its height: nothing moves when the first key is pressed.
        line={
          sats ? (
            <SatsAmount value={sats.value} accessibilityLabel={sats.label} />
          ) : message ? (
            <Leaving move="fade">
              <Text style={styles.message} accessibilityLiveRegion="polite">
                {message}
              </Text>
            </Leaving>
          ) : worth ? (
            <Leaving move="fade">
              <Text style={styles.worth} testID="pos-worth">
                {worth}
              </Text>
            </Leaving>
          ) : null
        }
      />
    </View>
  );
  const note = (
    <NoteCaption
      ref={live?.noteRef}
      note={shown.note}
      onChange={live?.onNote ?? nothing}
      maxLength={NOTE_MAX_LENGTH}
      languageTag={shown.languageTag}
      onEditingChange={live?.onWriting ?? nothing}
    />
  );
  const keypad = (
    <Keypad onPress={live?.onKey ?? nothing} deleteLabel={t("pos.deleteKey")} fit={!desktop} />
  );
  const charge = (
    <Button
      onPress={live?.onCharge ?? nothing}
      disabled={shown.due === undefined}
      amount={shown.due}
      testID="charge"
    >
      {t("pos.charge")}
    </Button>
  );

  if (desktop) {
    return (
      <View style={styles.desktopColumn}>
        {amount}
        {note}
        {keypad}
        {live?.notice}
        {charge}
        {Platform.OS === "web" ? (
          <View style={styles.keyboardHint}>
            <Icon name="keyboard" size={14} color={colors.text.secondary} />
            <Text style={styles.keyboardHintText}>{t("pos.keyboardHint")}</Text>
          </View>
        ) : null}
      </View>
    );
  }

  // Two views, not one: the keypad and "Charge" stay apart (mobileContent's space-between).
  const givingWay = (child: ReactNode, style?: StyleProp<ViewStyle>) => (
    <Animated.View
      style={[style, keypadFade, { pointerEvents: hidden ? "none" : "auto" }]}
      {...outOfReach(hidden)}
    >
      {child}
    </Animated.View>
  );
  return (
    <ScrollView
      style={[
        copy?.height === undefined ? styles.fitScroll : { flexGrow: 0, height: copy.height },
        copy && styles.copy
      ]}
      contentContainerStyle={styles.mobileContent}
      keyboardShouldPersistTaps="always"
      alwaysBounceVertical={false}
      showsVerticalScrollIndicator={false}
      onLayout={live && ((event) => live.onHeight(event.nativeEvent.layout.height))}
      onScroll={live && ((event) => live.onScroll(event.nativeEvent.contentOffset.y))}
      scrollEventThrottle={16}
      {...outOfReach(copy !== undefined)}
      testID={copy ? "keypad-copy" : "keypad-scroll"}
    >
      <View style={styles.mobileAmount}>{amount}</View>
      <Leaving move="fade">{note}</Leaving>
      <Leaving move="sink" style={styles.mobileKeypad}>
        {givingWay(keypad, styles.fill)}
      </Leaving>
      <Leaving move="sink" delay={35}>
        {givingWay(
          <View style={styles.chargeRow}>
            {live?.notice}
            {charge}
          </View>
        )}
      </Leaving>
    </ScrollView>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  amount: { alignItems: "center", width: "100%" },
  message: {
    ...sans(500),
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  },
  // As tall as the sats.
  worth: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 18,
    color: colors.text.secondary,
    textAlign: "center"
  },
  fitScroll: { flex: 1, minHeight: 0 },
  copy: { pointerEvents: "none" },
  // At least the screen's height (flexGrow), its rows spread over it. Shorter, the keypad gives way
  // first (mobileKeypad); the gap keeps them apart once nothing is left to spread.
  mobileContent: {
    flexGrow: 1,
    justifyContent: "space-between",
    gap: space[2],
    paddingBottom: 12
  },
  // As tall as its design while there is room, as the space-between spreads what is left over.
  mobileKeypad: { flexGrow: 1, minHeight: KEYPAD_MIN_HEIGHT, maxHeight: KEYPAD_HEIGHT },
  fill: { flex: 1 },
  mobileAmount: { paddingTop: KEYPAD_TOP, paddingBottom: 6 },
  chargeRow: { gap: space[2] },
  desktopColumn: { width: POS_COLUMN_WIDTH, maxWidth: "100%", gap: 18 },
  keyboardHint: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9 },
  keyboardHintText: { ...sans(500), fontSize: type.caption, color: colors.text.secondary }
}));
