import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, View } from "react-native";

import { Text } from "@/components/ui/Text";
import { CARD_POS_WAIT_MS } from "@/config/card";
import { useBoltCardImage } from "@/features/card/boltcard-image";
import {
  fetchWithdrawRequest,
  lnurlToUrl,
  submitWithdraw,
  type Invoice
} from "@/lib/lightning/lnurl";
import { logFailure } from "@/lib/log/log";
import { isBankCardDetected } from "@/lib/nfc/bank-card";
import {
  getCardReading,
  isReadCancelled,
  readCard,
  type CardRead,
  type CardReading
} from "@/lib/nfc/boltcard";
import { makeStyles, sans, tracked, type } from "@/theme";

import { bankCardHintRefusal, cardRefusalOf, type CardRefusal } from "./card-refusal";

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
 * other, by the invoice's checks. Android listens on its own while the invoice is shown; iOS and
 * the web need a tap on the line to open their reader. Hidden without an NFC reader.
 *
 * `stopped`: the sale was paid and its screen is leaving (PaidArrival.tsx), still shown: the line
 * keeps what it showed, but reads no card any more and a card being read no longer pays.
 *
 * `onRefusal`: why a card did not pay (card-refusal.ts), for the screen to show it over the code;
 * null once another card is read. The line itself then invites a card
 * again, as before any.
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
  onRefusal,
  onBankCard,
  onPaying
}: {
  invoice: Invoice;
  stopped?: boolean;
  paused?: boolean;
  bankCards?: boolean;
  bankCardHint?: boolean;
  onRefusal?: (refusal: CardRefusal | null) => void;
  onBankCard?: () => void;
  onPaying?: (paying: boolean) => void;
}) {
  const styles = useStyles();
  const boltCard = useBoltCardImage();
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

  if (reading === null || reading === "none") return null;

  const label =
    status === "paying"
      ? t("pos.boltcard.paying")
      : status === "sent"
        ? t("pos.boltcard.sent")
        : reading === "tap"
          ? t("pos.boltcard.tap")
          : t("pos.boltcard.approach");

  const content = (
    <>
      <Image source={boltCard} style={styles.card} accessibilityIgnoresInvertColors />
      <Text style={styles.label} accessibilityLiveRegion="polite">
        {label}
      </Text>
    </>
  );

  if (reading === "tap" && (status === "idle" || status === "resting")) {
    return (
      <Pressable
        accessibilityRole="button"
        onPress={() => void readOnce()}
        style={styles.row}
        testID="boltcard"
      >
        {content}
      </Pressable>
    );
  }
  return (
    <View style={styles.row} testID="boltcard">
      {content}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 11,
    minHeight: 44
  },
  card: { width: 32, height: 32 },
  label: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.secondary,
    flexShrink: 1,
    textAlign: "center"
  }
}));
