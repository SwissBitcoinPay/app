import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View, type ViewInstance } from "react-native";

import { Button } from "@/components/ui/Button";
import { CARD_POS_WAIT_MS } from "@/config/card";
import {
  fetchWithdrawRequest,
  lnurlToUrl,
  submitWithdraw,
  type Invoice
} from "@/lib/lightning/lnurl";
import { logEvent, logFailure } from "@/lib/log/log";
import { isBankCardDetected } from "@/lib/nfc/bank-card";
import {
  getCardReading,
  isReadCancelled,
  readCard,
  type CardRead,
  type CardReading
} from "@/lib/nfc/boltcard";
import { nfcStartFailureOf, type NfcStartFailure } from "@/lib/nfc/reader-start";

import { bankCardHintRefusal, cardRefusalOf, type CardRefusal } from "./card-refusal";
import { BoltCardMark, COMPACT_BUTTON, ContactlessButtons, ContactlessLine } from "./Contactless";

/** `resting`: shown as `idle`, Android listening again RETRY_DELAY_MS later. */
type Status = "idle" | "reading" | "paying" | "sent" | "resting";

/**
 * Pause before listening again after a failed card, a bank card or a pause: the same card, still
 * against the phone, is not read again at once (a refusal shows over the code meanwhile,
 * CardRefusalVeil.tsx).
 */
const RETRY_DELAY_MS = 2500;
/**
 * A card's service accepted the request but the invoice is still unpaid this long after (no route,
 * not enough funds): the card can be presented again.
 */
const SENT_TIMEOUT_MS = 20_000;

/**
 * "Or tap the BoltCard": a BoltCard is an LNURL-withdraw on an NFC tag. Its
 * tap asks the card's service to pay the invoice shown (LUD-03); the payment is then seen like any
 * other, by the invoice's checks. Android listens on its own while the invoice is shown: a line
 * says so. iOS and the web need a press to open their reader: a button, `beside` which the screen
 * may set another ("Tap to Pay on iPhone"), under a line that tells a card being paid, or `busy`
 * (the other button's payment). Hidden without an NFC reader, `beside` apart.
 *
 * `stopped`: the sale was paid and its screen is leaving (PaidArrival.tsx), still shown: the line
 * keeps what it showed, but reads no card any more and a card being read no longer pays.
 *
 * `onRefusal`: why a card did not pay (card-refusal.ts), for the screen to show it over the code;
 * null once another card is read. The line itself then invites a card
 * again, as before any.
 *
 * `onStartFailure`: why the reader did not start (the web: the browser refuses NFC, NFC off…), no
 * card being read, for the screen to say it in `notice`, over the button; null as the button is
 * pressed again.
 *
 * Bank cards (Stripe's Tap to Pay), when the device has a Stripe link ready:
 * - `bankCards` (Android): the line's listening also tells a bank card held to the phone
 *   (boltcard.ts, `readCard`), and calls `onBankCard` instead of refusing it, with no refusal
 *   nor journal entry: the screen then pauses the line and hands the card to Stripe's reader
 *   (stopCardReading first). Without a pause, the line listens again RETRY_DELAY_MS later.
 * - `paused`: a bank card payment is under way on the screen: no card read, the reading under way
 *   cancelled and a card being read no longer pays, as `stopped`; resumed, the line listens again
 *   as after a refused card.
 * - `bankCardHint` (iOS): a card the tap reading could not read is refused saying that a bank card
 *   goes through Tap to Pay on iPhone, the screen's other button.
 * - `onPaying`: whether a BoltCard read is asking its service to pay the invoice (until its
 *   payment is seen or SENT_TIMEOUT_MS passed): the screen starts no bank card payment meanwhile,
 *   a sale is charged once.
 */
export function BoltCardReader({
  invoice,
  stopped = false,
  paused = false,
  bankCards = false,
  bankCardHint = false,
  beside,
  busy,
  notice,
  rowRef,
  compact = false,
  onRefusal,
  onStartFailure,
  onBankCard,
  onPaying
}: {
  invoice: Invoice;
  stopped?: boolean;
  paused?: boolean;
  bankCards?: boolean;
  bankCardHint?: boolean;
  beside?: ReactNode;
  busy?: ReactNode;
  /** In the line's place (ContactlessButtons). */
  notice?: ReactNode;
  /** The buttons' row. */
  rowRef?: Ref<ViewInstance>;
  /** A small phone: a lower button. */
  compact?: boolean;
  onRefusal?: (refusal: CardRefusal | null) => void;
  onStartFailure?: (failure: NfcStartFailure | null) => void;
  onBankCard?: () => void;
  onPaying?: (paying: boolean) => void;
}) {
  const { t } = useTranslation();
  const [reading, setReading] = useState<CardReading | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const current = useRef<CardRead | null>(null);
  const halted = stopped || paused;
  // Whether a card may still pay the invoice: mounted, neither stopped nor paused.
  const alive = useRef(!halted);
  // `bankCards` as the reading under way asked it, and whether the line cancelled that reading to
  // ask again with the current one.
  const readingBankCards = useRef(false);
  const restarting = useRef(false);
  // The bank card props as they are now, for a reading: Android's starts as the invoice shows (or
  // RETRY_DELAY_MS after a card), before a card comes.
  const latest = useRef({ bankCards, bankCardHint, onBankCard, onPaying });
  useEffect(() => {
    latest.current = { bankCards, bankCardHint, onBankCard, onPaying };
  });
  const paying = status === "paying" || status === "sent";
  useEffect(() => {
    latest.current.onPaying?.(paying);
  }, [paying]);

  // Stopped, then shown again (the sale no longer counted as paid): listening starts over.
  const [wasStopped, setWasStopped] = useState(stopped);
  if (stopped !== wasStopped) {
    setWasStopped(stopped);
    if (!stopped) setStatus("idle");
  }
  // Resumed after a bank card payment: as after a refused card, the bank card may still be against
  // the phone.
  const [wasPaused, setWasPaused] = useState(paused);
  if (paused !== wasPaused) {
    setWasPaused(paused);
    if (!paused) setStatus("resting");
  }

  useEffect(() => {
    if (halted) return;
    alive.current = true;
    void getCardReading().then((mode) => {
      if (alive.current) setReading(mode);
    });
    return () => {
      alive.current = false;
      current.current?.cancel();
    };
  }, [halted]);

  const readOnce = async () => {
    if (current.current || !alive.current) return;
    const bankCardsAsked = reading === "auto" && latest.current.bankCards;
    const read = readCard({ alertMessage: t("pos.boltcard.alert"), bankCards: bankCardsAsked });
    current.current = read;
    readingBankCards.current = bankCardsAsked;
    setStatus("reading");
    onStartFailure?.(null);
    let cardRead = false;
    try {
      const lnurl = await read.lnurl;
      cardRead = true;
      if (!alive.current) return;
      setStatus("paying");
      // A card read: an earlier one's refusal no longer stands.
      onRefusal?.(null);
      const url = lnurlToUrl(lnurl);
      if (!url) throw new Error("Not an LNURL");
      const withdraw = await fetchWithdrawRequest(url);
      // Left meanwhile (cancelled, expired, paid otherwise): nothing watches this invoice any more,
      // the card must not pay it.
      if (!alive.current) return;
      // The card's service may wait for its holder's answer before it answers (the card relay: a
      // minute to confirm, CARD_RELAY_WAIT_MS in all): "Card payment in progress…" meanwhile,
      // never a refusal before it answered.
      await submitWithdraw(withdraw, invoice, { timeoutMs: CARD_POS_WAIT_MS });
      if (alive.current) setStatus("sent");
    } catch (error) {
      if (!alive.current) return;
      // The reading sheet closed by the payer or the merchant (iOS), the line asking again
      // (`bankCards`), or the screen freeing NFC for Stripe's reader (stopCardReading): not a card
      // failure.
      if (isReadCancelled(error)) {
        setStatus(reading === "tap" || restarting.current ? "idle" : "resting");
        return;
      }
      if (isBankCardDetected(error)) {
        // Not a card that failed: an earlier one's refusal no longer stands either.
        onRefusal?.(null);
        setStatus("resting");
        latest.current.onBankCard?.();
        return;
      }
      const startFailure = nfcStartFailureOf(error);
      if (startFailure !== null) {
        logStartFailure(startFailure, error);
        // Said without a card: an earlier one's refusal no longer stands.
        onRefusal?.(null);
        setStatus("resting");
        onStartFailure?.(startFailure);
        return;
      }
      logFailure("BoltCard payment failed", error);
      setStatus("resting");
      onRefusal?.(
        !cardRead && reading === "tap" && latest.current.bankCardHint
          ? bankCardHintRefusal(t)
          : cardRefusalOf(error, t)
      );
    } finally {
      current.current = null;
      restarting.current = false;
    }
  };

  // A Stripe link ready, or no longer, while Android listens: the request under way asks again
  // with or without bank cards (its technologies are fixed once asked).
  useEffect(() => {
    const read = current.current;
    if (!read || reading !== "auto" || status !== "reading") return;
    if (readingBankCards.current === bankCards) return;
    restarting.current = true;
    read.cancel();
  }, [bankCards, reading, status]);

  // "Sent" only means the card's service accepted: without a payment meanwhile (which closes this
  // screen), the card can be presented again. Not shown as a refusal: the payment may still land,
  // and paying this same invoice twice is impossible (one payment hash, one payment).
  useEffect(() => {
    if (status !== "sent") return;
    const timer = setTimeout(() => setStatus("idle"), SENT_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [status]);

  // Android: listens as soon as the invoice is shown, and again after a failed card. Keyed on the
  // status only: the invoice's countdown re-renders this line every second, which must not restart
  // the retry delay (longer than a second, it would then never end).
  useEffect(() => {
    if (
      halted ||
      reading !== "auto" ||
      status === "reading" ||
      status === "paying" ||
      status === "sent"
    ) {
      return;
    }
    const timer = setTimeout(() => void readOnce(), status === "resting" ? RETRY_DELAY_MS : 0);
    return () => clearTimeout(timer);
    // readOnce reads the invoice, fixed for this line's life (a new invoice mounts a new one), and
    // the bank card props from `latest`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, status, halted]);

  const card =
    status === "paying" || status === "sent" ? (
      <ContactlessLine leading={<BoltCardMark size={32} />} testID="boltcard-status">
        {t(status === "paying" ? "pos.boltcard.paying" : "pos.boltcard.sent")}
      </ContactlessLine>
    ) : null;

  if (reading === "auto") {
    return (
      <View testID="boltcard">
        {card ?? (
          <ContactlessLine leading={<BoltCardMark size={32} listening={!halted} />}>
            {t("pos.boltcard.approach")}
          </ContactlessLine>
        )}
      </View>
    );
  }
  if (reading !== "tap" && !beside) return null;
  return (
    <ContactlessButtons line={busy ?? card ?? undefined} notice={notice} rowRef={rowRef}>
      {beside}
      {/* Its place kept until the reader is known: the button beside it does not move. */}
      {reading === "none" ? null : (
        <View style={styles.half}>
          {reading === "tap" ? (
            <Button
              variant="secondary"
              size="md"
              leading={() => <BoltCardMark size={28} />}
              accessibilityHint={t("pos.boltcard.alert")}
              disabled={paying || halted}
              onPress={() => void readOnce()}
              style={compact ? COMPACT_BUTTON : undefined}
              testID="boltcard"
            >
              {t("pos.boltcard.button")}
            </Button>
          ) : null}
        </View>
      )}
    </ContactlessButtons>
  );
}

/** NFC refused or off is the device's setting, not a failure of the app's. */
function logStartFailure(failure: NfcStartFailure, error: unknown): void {
  if (failure === "refused") logEvent("NFC access refused by the browser");
  else if (failure === "off") logEvent("NFC turned off on the device");
  else logFailure("BoltCard reading did not start", error);
}

const styles = StyleSheet.create({ half: { flex: 1 } });
