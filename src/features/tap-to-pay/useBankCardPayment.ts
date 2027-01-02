import { bytesToHex } from "@noble/hashes/utils.js";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";

import { cardBrandsOf, stripeCurrencyOf, type CardBrand } from "@/config/tap-to-pay";
import { settlePhoneCardSale } from "@/features/payment-link/card-returns";
import type { Sale } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import { stopCardReading } from "@/lib/nfc/boltcard";
import { SATS_CURRENCY } from "@/lib/sats";
import { isTestKey } from "@/lib/tap-to-pay/key";
import { bankCardLinkId, type BankCardLink } from "@/lib/tap-to-pay/link";
import { askLocation } from "@/lib/tap-to-pay/location";
import { PENDING_BANK_CARD_VERSION } from "@/lib/tap-to-pay/store-format";
import {
  clearPendingBankCardPayment,
  loadPendingBankCardPayment,
  savePendingBankCardPayment
} from "@/lib/tap-to-pay/store";
import {
  cancelBankCardRead,
  collectBankCardPayment,
  readerState,
  resolveBankCardPayment,
  stripeAmountOf,
  tapToPayUnavailable,
  type BankCardFailure,
  type BankCardOutcome,
  type BankCardPayment,
  type BankCardReceipt,
  type SentBankCardPayment
} from "@/lib/tap-to-pay/terminal";
import { profileAccount, type TerminalProfile } from "@/lib/terminal/model";

import { useDeviceBankCardLink } from "./device-link";
import { settleLeftBankCardPayment, showBankCardSale } from "./pending-payment";
import { bankCardSaleRecorded, recordBankCardSale } from "./sale-record";

/*
 * A sale's bank card payment, on the charge screen (charge.tsx): whether this sale can be paid by
 * card on this device (BankCardOffer), and the payment's own state, held apart from the bitcoin
 * payment's (useCharge): a card payment never makes a bitcoin payment, nor the other way round.
 */

/** Why a sale is not offered to a card although the device holds a Stripe link. */
export type BankCardNotOffered =
  /** Typed in sats or BTC: no amount in the account's currency to charge. */
  | "sats"
  /** In another currency than the one Stripe takes in the account's country. */
  | "currency"
  /** A bitcoin payment already reached the sale. */
  | "bitcoinPaid"
  /** No amount of Stripe's units is the sale's (never rounded). */
  | "amount";

export type BankCardOffer =
  /** A device that cannot take bank cards, or Android without a link: nothing of them shows. */
  | { kind: "none" }
  /**
   * An iPhone that can take bank cards, without a link: Tap to Pay's button shows all the same
   * (Apple's rules), its press opens where to turn it on (the owner's), or tells to ask the owner.
   * `known`: the device's link read (none), false while it is read.
   */
  | { kind: "notEnabled"; known: boolean }
  | { kind: "refused"; reason: BankCardNotOffered; currency: string | null }
  /** Android's charge screen shows it, but on a phone Stripe refuses for good (device-refusal). */
  | { kind: "offered"; brands: CardBrand[]; country: string; test: boolean };

export type BankCardState =
  | { phase: "idle" }
  /** Stripe's or Apple's reading screen shows. */
  | { phase: "reading" }
  /** The card read, Stripe confirms the payment. */
  | { phase: "processing" }
  | { phase: "declined"; reason: string | null; receipt: BankCardReceipt | null; at: number }
  | { phase: "failed"; failure: BankCardFailure; at: number }
  /**
   * Another sale's card payment, taken with the device's link, still waits for Stripe's answer
   * (pending-payment.ts): no card payment starts before it is known, or forgotten (`forget`) once
   * the merchant checked it in Stripe.
   */
  | { phase: "blocked"; at: number; left: { saleKey: string; paymentIntentId: string | null } }
  /**
   * Sent to Stripe without a known answer: never charged again for this sale meanwhile. Read again
   * from Stripe while it shows, when its client secret is known.
   */
  | ({ phase: "unresolved" } & SentBankCardPayment)
  | { phase: "paid"; payment: BankCardPayment; paidAt: Date; test: boolean };

/**
 * The phone whose bank card screen the charge screen shows: the iPhone's "Tap to Pay", Android's
 * "Visa / Mastercard" button; none elsewhere.
 */
export type BankCardDevice = "iphone" | "android" | null;

/** This device's bank card screen, from `Platform.OS`. */
export function bankCardDevice(): BankCardDevice {
  return Platform.OS === "ios" ? "iphone" : Platform.OS === "android" ? "android" : null;
}

/** How often an unresolved payment is read again from Stripe while its sale shows. */
export const UNRESOLVED_RETRY_MS = 15_000;

/** What the sale offers to a card: its currency, its amount, nothing paid in bitcoin yet. */
export function bankCardOfferOf(
  link: BankCardLink | null | undefined,
  sale: Pick<Sale, "minor" | "digits" | "currency">,
  bitcoinPaid: boolean
): BankCardOffer {
  if (tapToPayUnavailable() !== null) return { kind: "none" };
  if (!link)
    return Platform.OS === "ios" ? { kind: "notEnabled", known: link === null } : { kind: "none" };
  // A country Stripe's table does not name is tried with the sale's own currency.
  const currency = stripeCurrencyOf(link.country);
  if (sale.currency === SATS_CURRENCY) return { kind: "refused", reason: "sats", currency };
  if (currency !== null && sale.currency !== currency) {
    return { kind: "refused", reason: "currency", currency };
  }
  if (bitcoinPaid) return { kind: "refused", reason: "bitcoinPaid", currency };
  if (stripeAmountOf(sale.minor, sale.digits, sale.currency) === null) {
    return { kind: "refused", reason: "amount", currency };
  }
  return {
    kind: "offered",
    brands: cardBrandsOf(link.country),
    country: link.country,
    test: isTestKey(link.key)
  };
}

export function useBankCardPayment({
  profile,
  sale,
  bitcoinPaid,
  bitcoinSeen
}: {
  profile: TerminalProfile;
  sale: Sale;
  /** A bitcoin payment reached the sale, even in part: no card for it any more. */
  bitcoinPaid: boolean;
  /**
   * A bitcoin payment is being checked or was seen, or the sale's link was paid by card: a card
   * reading under way is stopped.
   */
  bitcoinSeen: boolean;
}): {
  offer: BankCardOffer;
  state: BankCardState;
  device: BankCardDevice;
  start: () => void;
  dismiss: () => void;
  leftSale: string | null;
  forget: (saleKey: string) => Promise<void>;
} {
  const link = useDeviceBankCardLink(profile);
  const offer = bankCardOfferOf(link, sale, bitcoinPaid);
  const saleKey = bytesToHex(sale.key);
  const [held, setHeld] = useState<{ sale: string; state: BankCardState } | null>(null);
  const state: BankCardState = held?.sale === saleKey ? held.state : { phase: "idle" };
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const set = (next: BankCardState) => {
    if (alive.current) setHeld({ sale: saleKey, state: next });
  };

  // This sale's card payment shown here (under way, unresolved, declined or paid): its outcome is
  // told on this screen, never again over the app once its payment left unanswered is settled.
  const shown =
    state.phase === "reading" ||
    state.phase === "processing" ||
    state.phase === "unresolved" ||
    state.phase === "declined" ||
    state.phase === "paid";
  useEffect(() => (shown ? showBankCardSale(saleKey) : undefined), [shown, saleKey]);

  // This sale's payment left unresolved (the screen left and came back): shown as such.
  useEffect(() => {
    let live = true;
    void loadPendingBankCardPayment().then((pending) => {
      if (live && pending?.saleKey === saleKey && pending.account === profileAccount(profile)) {
        setHeld({ sale: saleKey, state: unresolvedOf(pending) });
      }
    });
    return () => {
      live = false;
    };
    // Read once per sale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saleKey]);

  const settle = async (outcome: BankCardOutcome, test: boolean) => {
    switch (outcome.status) {
      case "paid": {
        await clearPendingBankCardPayment(saleKey).catch(() => undefined);
        const paidAt = new Date();
        if (bankCardSaleRecorded({ test, livemode: outcome.payment.livemode })) {
          const paidAtSeconds = Math.floor(paidAt.getTime() / 1000);
          void recordBankCardSale({
            profile,
            sale,
            paidAt: paidAtSeconds,
            stripe: {
              paymentIntent: outcome.payment.paymentIntentId,
              brand: outcome.payment.brand,
              last4: outcome.payment.last4,
              livemode: outcome.payment.livemode
            }
          });
          void settlePhoneCardSale(saleKey, {
            paymentIntent: outcome.payment.paymentIntentId,
            ...(outcome.payment.livemode ? {} : { test: true }),
            paidAt: paidAtSeconds
          });
        }
        set({ phase: "paid", payment: outcome.payment, paidAt, test });
        return;
      }
      case "declined":
        await clearPendingBankCardPayment(saleKey).catch(() => undefined);
        set({
          phase: "declined",
          reason: outcome.reason,
          receipt: outcome.receipt,
          at: Date.now()
        });
        return;
      case "cancelled":
        // Closed before the card was read, or never confirmed (cancelled since): nothing charged.
        await clearPendingBankCardPayment(saleKey).catch(() => undefined);
        set({ phase: "idle" });
        return;
      case "failed":
        set({ phase: "failed", failure: outcome.reason, at: Date.now() });
        return;
      case "unresolved":
        set(unresolvedOf(outcome));
        return;
    }
  };

  // A payment being started: a second press before the state shows it starts none (one card
  // reading at a time).
  const starting = useRef(false);
  const start = () => {
    if (offer.kind !== "offered" || !link || starting.current) return;
    if (state.phase === "reading" || state.phase === "processing") return;
    if (state.phase === "unresolved" || state.phase === "paid") return;
    starting.current = true;
    const test = offer.test;
    set({ phase: "reading" });
    void (async () => {
      try {
        // Android: the point of sale's own NFC reading gives the field up first, for Stripe's
        // reader (a second reader, in Stripe's activity) to take the card.
        await stopCardReading();
        if ((await askLocation()) !== "granted") {
          set({ phase: "failed", failure: "location", at: Date.now() });
          return;
        }
        // A payment of the account left without Stripe's answer is read again first. Still unknown,
        // it stops this one when it is this sale's (the card may have paid it), or when Stripe can
        // still be asked about it with the device's link (it would be written over). One that
        // cannot be read again (no client secret), or taken with another link (another key or
        // location: its account may no longer be this one), is told on its own sale's screen only.
        const linkId = bankCardLinkId(link);
        const left = await settleLeftBankCardPayment(profile);
        if (left?.saleKey === saleKey) {
          set(unresolvedOf(left));
          return;
        }
        if (left !== null && left.clientSecret !== null && left.link === linkId) {
          const reader = readerState();
          set(
            reader.status === "failed"
              ? { phase: "failed", failure: reader.reason, at: Date.now() }
              : {
                  phase: "blocked",
                  at: Date.now(),
                  left: { saleKey: left.saleKey, paymentIntentId: left.paymentIntentId }
                }
          );
          return;
        }
        const outcome = await collectBankCardPayment(
          {
            minor: sale.minor,
            digits: sale.digits,
            currency: sale.currency,
            country: link.country,
            ...(sale.note ? { description: sale.note } : {})
          },
          {
            onProcessing: () => set({ phase: "processing" }),
            onConfirming: ({ paymentIntentId, clientSecret, sentAt }) =>
              savePendingBankCardPayment({
                version: PENDING_BANK_CARD_VERSION,
                account: profileAccount(profile),
                link: linkId,
                paymentIntentId,
                clientSecret,
                saleKey,
                minor: sale.minor,
                digits: sale.digits,
                currency: sale.currency,
                note: sale.note,
                sentAt,
                test
              }).catch((error: unknown) => {
                logFailure("Keeping a card payment pending failed", error);
              })
          }
        );
        await settle(outcome, test);
      } catch (error) {
        logFailure("A card payment failed", error);
        set({ phase: "failed", failure: "other", at: Date.now() });
      } finally {
        starting.current = false;
      }
    })();
  };

  // A bitcoin payment seen while the card is being read, before it is presented: the reading is
  // stopped (nothing charged). Once the card was read, both payments stand as they are.
  useEffect(() => {
    if (bitcoinSeen && state.phase === "reading") void cancelBankCardRead();
  }, [bitcoinSeen, state.phase]);

  // Unresolved: read again from Stripe until it tells (not without its client secret).
  const unresolved =
    state.phase === "unresolved" && state.clientSecret !== null
      ? {
          paymentIntentId: state.paymentIntentId,
          clientSecret: state.clientSecret,
          sentAt: state.sentAt
        }
      : null;
  const unresolvedSecret = unresolved?.clientSecret ?? null;
  useEffect(() => {
    if (unresolved === null) return;
    let live = true;
    const timer = setInterval(() => {
      void resolveBankCardPayment(unresolved).then((outcome) => {
        if (live && outcome.status !== "unresolved")
          void settle(outcome, offer.kind === "offered" && offer.test);
      });
    }, UNRESOLVED_RETRY_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
    // settle reads this render's sale and profile, the same while the payment is unresolved; the
    // client secret names the payment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unresolvedSecret]);

  const dismiss = () => {
    if (state.phase === "declined" || state.phase === "failed" || state.phase === "blocked") {
      set({ phase: "idle" });
    }
  };

  /**
   * The sale (its key, hex) of the payment left without Stripe's answer shown on this sale's
   * screen: this sale's (unresolved) or the one that stops this sale's card (blocked).
   */
  const leftSale =
    state.phase === "unresolved" ? saleKey : state.phase === "blocked" ? state.left.saleKey : null;

  /**
   * The merchant checked in Stripe the payment left without an answer by the sale `left`
   * (leftSale, taken when the merchant was asked: the blocked state may have been dismissed
   * meanwhile): it is forgotten, never recorded in the history, and its sale may be paid by card
   * again. Stripe that never answers, a payment of a former link, would otherwise stop the
   * device's cards for good. A payment of another sale kept since stays.
   */
  const forget = async (left: string) => {
    await clearPendingBankCardPayment(left).catch((error: unknown) => {
      logFailure("Forgetting a card payment left unanswered failed", error);
    });
    if (!alive.current) return;
    setHeld((current) =>
      current?.sale === saleKey &&
      (current.state.phase === "unresolved" || current.state.phase === "blocked")
        ? { sale: saleKey, state: { phase: "idle" } }
        : current
    );
  };

  return { offer, state, device: bankCardDevice(), start, dismiss, leftSale, forget };
}

function unresolvedOf({
  paymentIntentId,
  clientSecret,
  sentAt
}: SentBankCardPayment): BankCardState {
  return { phase: "unresolved", paymentIntentId, clientSecret, sentAt };
}
