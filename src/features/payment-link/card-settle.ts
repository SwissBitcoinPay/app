import { whenAccountSynced } from "@/features/account/session";
import { logStripeFailure } from "@/features/tap-to-pay/stripe-failure";
import { getTerminalProfile } from "@/features/terminal/profile-cache";
import type { Settlement } from "@/features/terminal/useSale";
import { finalPayload, type FinalPayload } from "@/lib/payment-link/final";
import type { LinkCard } from "@/lib/payment-link/payload";
import { isTestKey } from "@/lib/tap-to-pay/key";
import { closePaymentLink, getPaymentLink, StripeApiError } from "@/lib/tap-to-pay/stripe-api";

import { stripeKeyOf } from "./card-link";

/*
 * The bank card of a payment link, read at Stripe with the business's own key: the only proof that
 * a payer paid by card (their return from Stripe's page is a signal, card-announcement.ts), and
 * the only place that reads or closes the link's Stripe page. Before a final version says a link
 * received nothing, its Stripe page is closed and read in one answer: no payment can come after it.
 */

/** How long a reading waits for Stripe. */
const CARD_READING_TIMEOUT_MS = 6000;

export type CardReading =
  | "paid"
  | "unpaid"
  /** Stripe did not answer: tried again later. */
  | "unreachable"
  /**
   * This device cannot tell: no key, or one Stripe refuses, of another account or of the other
   * mode. Only the owner's account settles the link then.
   */
  | "gone";

/** Reads whether `card` was paid; `close`: its page takes no payment any more. Never rejects. */
export async function readCard(card: LinkCard, close: boolean): Promise<CardReading> {
  try {
    // An account just opened: its settings as the relays have them (a key linked elsewhere).
    await whenAccountSynced();
    const profile = await getTerminalProfile();
    const key = profile && (await stripeKeyOf(profile));
    if (!key || isTestKey(key) !== (card.test === true)) return "gone";
    const stripe = { key, timeoutMs: CARD_READING_TIMEOUT_MS };
    const link = await (close ? closePaymentLink : getPaymentLink)(stripe, card.id);
    if (link.livemode === (card.test === true)) return "gone";
    return link.completed > 0 ? "paid" : "unpaid";
  } catch (error) {
    logStripeFailure("Reading the bank card of a payment link failed", error);
    return error instanceof StripeApiError &&
      (error.code === "unknownKey" || error.code === "permission" || error.code === "linkUnknown")
      ? "gone"
      : "unreachable";
  }
}

/** What the bank card of a link makes of its final version. */
export type CardVerdict =
  /** The final version of its bitcoin payments, or of none. */
  | "usual"
  /** Paid by card, nothing in bitcoin: cardFinal. */
  | "card"
  /** Paid by card and in bitcoin: the final version of its bitcoin payments, the merchant told. */
  | "paidTwice"
  /** Paid by a card held to the phone and by its own card: cardFinal, the merchant told. */
  | "cardTwice"
  /** Nothing to publish yet. */
  | "notReady"
  /** Stripe did not answer: tried again later. */
  | "failed";

/**
 * What the bank card of a link whose sale ends at `endsAt` makes of its final version, its
 * bitcoin payments being `settlement` (null: nothing was received, its sale not over). A card paid
 * counts at once, whatever the sale's end; its page is closed from that end on, and before any
 * final version. `owner`: this device signs for the business's account, which settles as without a
 * card a link its Stripe account no longer has; any other device leaves it to the owner.
 * `onPhone`: a card held to the phone paid the sale (phoneCardOf), which Stripe confirmed then: its
 * page is closed at once, and the link says paid by card, whether it takes a card or not.
 */
export async function settleCard(
  { card, endsAt }: { card?: LinkCard; endsAt: number },
  settlement: Settlement | null,
  now: number,
  owner: boolean,
  onPhone = false
): Promise<CardVerdict> {
  const due = settlement !== null && settlement.finalFrom <= now;
  if (!card && !onPhone) return due ? "usual" : "notReady";
  const received = settlement !== null && settlement.received > 0n;
  // Paid in bitcoin, its transactions not deep enough yet: they come first.
  if (received && !due) return "notReady";
  const reading = card ? await readCard(card, onPhone || due || endsAt <= now) : "unpaid";
  if (onPhone) {
    if (received) return "paidTwice";
    return reading === "unreachable" ? "failed" : reading === "paid" ? "cardTwice" : "card";
  }
  if (reading === "paid") return received ? "paidTwice" : "card";
  if (!due) return reading === "unreachable" ? "failed" : "notReady";
  if (received || reading === "unpaid" || (reading === "gone" && owner)) return "usual";
  return reading === "gone" ? "notReady" : "failed";
}

/**
 * The final part of a link's payload once its bank card was read paid, or a card held to the phone
 * paid its sale, at `at` (Unix seconds).
 */
export function cardFinal(linkAuthor: string, at: number): FinalPayload {
  return finalPayload({
    status: "expired",
    received: 0n,
    due: null,
    point: null,
    lightning: [],
    onchain: null,
    link: linkAuthor,
    card: { at }
  });
}
