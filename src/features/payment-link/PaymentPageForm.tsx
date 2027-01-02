import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { AmountBlock, SatsAmount } from "@/components/ui/AmountBlock";
import { Button } from "@/components/ui/Button";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Keypad, KEYPAD_HEIGHT, KEYPAD_MIN_HEIGHT } from "@/components/ui/Keypad";
import { Text } from "@/components/ui/Text";
import { isOnchainAvailable } from "@/config/onchain";
import { listenToKeypadKeys } from "@/features/terminal/keypad-keys";
import {
  NOTE_MAX_LENGTH,
  NoteCaption,
  type NoteCaptionHandle
} from "@/features/terminal/NoteCaption";
import type { RateState } from "@/features/terminal/useRate";
import { withCurrency } from "@/lib/locale/currency";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatInteger } from "@/lib/locale/format";
import type { ActivePage } from "@/lib/payment-link/page";
import {
  fiatToSats,
  formatFiat,
  formatSatsGrouped,
  pressKey,
  type KeypadKey
} from "@/lib/terminal/amount";
import { makeStyles, sans, space, type } from "@/theme";

import { LeadingAmount, Leaving } from "./page-moves";
import { leastMinor, mostMinor, type PageSaleResult, type SendableSats } from "./page-sale";

/** Over and under a fixed price, which has no keypad. */
const FIXED_ROOM = 20;

/**
 * A payment page's form: the amount typed on the point of sale's keypad, or the page's price, the
 * customer's message, and "Pay", which makes the sale (`pay`) then gives its link (`onMade`) and
 * waits, its spinner turning, until the sale's screen takes its place (page-moves.tsx).
 */
export function PaymentPageForm({
  page,
  rate,
  limits,
  desktop,
  pay,
  onMade
}: {
  page: ActivePage;
  rate: RateState;
  /** What the merchant's Lightning address accepts; null until it told it. */
  limits: SendableSats | null;
  desktop: boolean;
  pay: (minor: number, message: string) => Promise<PageSaleResult | null>;
  onMade: (fragment: `#${string}`) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const [typed, setTyped] = useState(0);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(false);
  const caption = useRef<NoteCaptionHandle>(null);
  const [paying, setPaying] = useState(false);
  const [failed, setFailed] = useState(false);
  // The least amount refused above the most Lightning takes, no on-chain address being free.
  const [refused, setRefused] = useState<bigint | null>(null);

  const { digits, currency, amount: price } = page;
  const fixed = price !== null;
  const minor = price ?? typed;
  const sats = minor > 0 && rate.rate !== undefined ? fiatToSats(minor, digits, rate.rate) : null;
  const shown = (value: number) =>
    withCurrency(formatFiat(value, digits, languageTag), currency, languageTag);
  const tooLow = sats !== null && limits !== null && sats < limits.min;
  const tooHigh =
    sats !== null &&
    limits !== null &&
    sats > limits.max &&
    (!isOnchainAvailable() || (refused !== null && sats >= refused));
  const error =
    rate.rate === undefined
      ? rate.loading
        ? null
        : t("pos.rateUnavailable")
      : tooLow
        ? t("paymentLink.page.tooLow", { amount: shown(leastMinor(limits.min, digits, rate.rate)) })
        : tooHigh
          ? t("paymentLink.page.tooHigh", {
              amount: shown(mostMinor(limits.max, digits, rate.rate))
            })
          : null;
  const payable = sats !== null && sats > 0n && !tooLow && !tooHigh;

  const press = (key: KeypadKey) => {
    if (fixed || paying) return;
    setFailed(false);
    setTyped(pressKey(typed, key, digits));
  };
  const submit = () => {
    if (!payable || paying) return;
    setPaying(true);
    setFailed(false);
    // A message still being written goes with the sale, as written.
    const written = caption.current?.end() ?? message;
    void pay(minor, written).then((result) => {
      if (result === null) return;
      if (result.status === "made") return onMade(result.fragment);
      setPaying(false);
      if (result.status === "tooHigh") setRefused(sats);
      else if (result.status === "failed") setFailed(true);
    });
  };
  useEffect(() => {
    if (editing || paying) return;
    return listenToKeypadKeys({ onKey: press, onEnter: submit });
  });

  const line = error ? (
    <ErrorMessage testID="page-amount-error">{error}</ErrorMessage>
  ) : rate.rate === undefined ? (
    <Text style={styles.rateMessage} accessibilityLiveRegion="polite">
      {t("pos.rateLoading")}
    </Text>
  ) : (
    <SatsAmount
      value={formatSatsGrouped(sats ?? 0n)}
      accessibilityLabel={t("pos.satsLabel", { sats: formatInteger(sats ?? 0n, languageTag) })}
    />
  );
  // On a phone, the keyboard takes the keypad's place while the message is written.
  const keypad = !fixed && (desktop || !editing);

  return (
    <View
      style={styles.form}
      // Apps: a tap elsewhere than the message being written keeps it, as on the web, where the
      // field loses the focus by itself.
      onStartShouldSetResponder={() => editing && Platform.OS !== "web"}
      onResponderRelease={() => caption.current?.end()}
      testID="payment-page-form"
    >
      <View style={fixed ? styles.fixed : null}>
        <LeadingAmount
          lift={fixed ? FIXED_ROOM : 0}
          figure={
            <AmountBlock
              amount={formatFiat(minor, digits, languageTag)}
              currency={currency}
              minor={fixed ? undefined : minor}
              // Every digit and both separators: the animated figure measures them ahead.
              glyphs={formatFiat(1234567890, digits, languageTag)}
              size="display"
              muted={minor === 0}
            />
          }
          line={line}
        />
      </View>
      <Leaving move="fade">
        <NoteCaption
          ref={caption}
          kind="message"
          note={message}
          onChange={setMessage}
          maxLength={NOTE_MAX_LENGTH}
          languageTag={languageTag}
          onEditingChange={setEditing}
        />
      </Leaving>
      {desktop ? <View style={styles.room} /> : <View style={styles.spring} />}
      {keypad ? (
        <Leaving move="sink" style={desktop ? styles.keypadDesktop : styles.keypad}>
          <Keypad onPress={press} deleteLabel={t("pos.deleteKey")} fit />
        </Leaving>
      ) : null}
      <Leaving move="sink" delay={35} style={styles.action}>
        {failed ? (
          <ErrorMessage testID="page-pay-error">{t("paymentLink.page.payFailed")}</ErrorMessage>
        ) : null}
        <Button
          onPress={submit}
          disabled={!payable}
          loading={paying}
          amount={payable ? shown(minor) : undefined}
          accessibilityLabel={paying ? t("paymentLink.page.preparing") : undefined}
          testID="page-pay"
        >
          {t("paymentLink.page.pay")}
        </Button>
      </Leaving>
      {desktop ? <View style={styles.spring} /> : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  form: { flexGrow: 1 },
  fixed: { paddingVertical: FIXED_ROOM },
  rateMessage: {
    ...sans(500),
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  },
  room: { height: 20 },
  spring: { flexGrow: 1 },
  // As tall as its design while the screen has room, down to the touch floor.
  keypad: { flexGrow: 100, minHeight: KEYPAD_MIN_HEIGHT, maxHeight: KEYPAD_HEIGHT },
  keypadDesktop: { height: KEYPAD_HEIGHT },
  action: { marginTop: space[2], gap: 10 }
}));
