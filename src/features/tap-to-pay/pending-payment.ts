import { hexToBytes } from "@noble/hashes/utils.js";

import { settlePhoneCardSale } from "@/features/payment-link/card-returns";
import type { PendingBankCardPayment } from "@/lib/tap-to-pay/store-format";
import { clearPendingBankCardPayment, loadPendingBankCardPayment } from "@/lib/tap-to-pay/store";
import { resolveBankCardPayment } from "@/lib/tap-to-pay/terminal";
import { profileAccount, type TerminalProfile } from "@/lib/terminal/model";

import { bankCardSaleRecorded, recordBankCardSale } from "./sale-record";

/*
 * The card payment a device sent to Stripe without getting its answer (store-format.ts,
 * PendingBankCardPayment). While Stripe can still be asked about it, no other card payment of the
 * account starts (useBankCardPayment.ts): one kept for a payment is never written over by the next
 * one, so that it reaches the history once paid.
 */

/** A payment left without Stripe's answer, then told not paid: declined, or never confirmed. */
export type LeftBankCardRefusal = Pick<
  PendingBankCardPayment,
  "saleKey" | "minor" | "digits" | "currency" | "sentAt"
>;

const refusalListeners = new Set<(refusal: LeftBankCardRefusal) => void>();
/** The sales (their keys, hex) whose charge screen shows their card payment, with their count. */
const shownSales = new Map<string, number>();

/**
 * Tells `listener` each payment left without Stripe's answer that Stripe then tells not paid,
 * unless its sale's screen shows its payment (showBankCardSale): the merchant may have left the app
 * before its answer, and believe it paid (Apple's requirement for Tap to Pay on iPhone). Returns
 * its removal.
 */
export function watchLeftBankCardRefusals(
  listener: (refusal: LeftBankCardRefusal) => void
): () => void {
  refusalListeners.add(listener);
  return () => {
    refusalListeners.delete(listener);
  };
}

/**
 * The charge screen of the sale `saleKey` (hex) shows its card payment (useBankCardPayment.ts):
 * under way, unresolved, declined or paid. That screen tells its outcome itself, never told again
 * over the app (watchLeftBankCardRefusals). Returns its release.
 */
export function showBankCardSale(saleKey: string): () => void {
  shownSales.set(saleKey, (shownSales.get(saleKey) ?? 0) + 1);
  return () => {
    const count = (shownSales.get(saleKey) ?? 1) - 1;
    if (count > 0) shownSales.set(saleKey, count);
    else shownSales.delete(saleKey);
  };
}

/**
 * The payment left without Stripe's answer by the account of `profile`, read again from Stripe:
 * recorded in the history once paid (dated when it was sent), the link its sale was shared as
 * settled so (settlePhoneCardSale), forgotten once declined or cancelled, then told to
 * watchLeftBankCardRefusals' listeners. Returns what is still pending: that payment while Stripe
 * does not tell, or when it has no client secret to be read with; null once settled, or when the
 * account has none. Read by the point of sale's host (TapToPayHost.tsx) and before each card
 * payment; a payment recorded twice is one record (sale-record.ts).
 */
export async function settleLeftBankCardPayment(
  profile: TerminalProfile
): Promise<PendingBankCardPayment | null> {
  const pending = await loadPendingBankCardPayment();
  if (!pending || pending.account !== profileAccount(profile)) return null;
  const outcome = await resolveBankCardPayment(pending);
  if (outcome.status === "unresolved" || outcome.status === "failed") return pending;
  if (
    outcome.status === "paid" &&
    bankCardSaleRecorded({ test: pending.test, livemode: outcome.payment.livemode })
  ) {
    const paidAt = Math.floor(pending.sentAt / 1000);
    void recordBankCardSale({
      profile,
      sale: {
        key: hexToBytes(pending.saleKey),
        minor: pending.minor,
        digits: pending.digits,
        currency: pending.currency,
        note: pending.note
      },
      paidAt,
      stripe: {
        paymentIntent: outcome.payment.paymentIntentId,
        brand: outcome.payment.brand,
        last4: outcome.payment.last4,
        livemode: outcome.payment.livemode
      }
    });
    void settlePhoneCardSale(pending.saleKey, {
      paymentIntent: outcome.payment.paymentIntentId,
      ...(outcome.payment.livemode ? {} : { test: true }),
      paidAt
    });
  }
  await clearPendingBankCardPayment(pending.saleKey);
  if (outcome.status !== "paid" && !shownSales.has(pending.saleKey)) {
    const { saleKey, minor, digits, currency, sentAt } = pending;
    for (const listener of [...refusalListeners]) {
      listener({ saleKey, minor, digits, currency, sentAt });
    }
  }
  return null;
}
