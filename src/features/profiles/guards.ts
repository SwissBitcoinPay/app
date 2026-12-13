import { currentCardPayment } from "@/features/card/payments";
import type { InvoiceWait } from "@/features/terminal/pos";

/*
 * What a reload of the app (relaunch.ts) would cut short: the point of sale's invoice waiting for
 * its payment (its sale lost), a card of the account being paid (its point of sale left without an
 * answer). The invoice's wait is the point of sale's own state (pos.tsx), told here as it changes.
 */

let invoiceWait: InvoiceWait = null;

/** The point of sale's invoice waits for this (null: none): pos.tsx tells each change. */
export function noteInvoiceWait(wait: InvoiceWait): void {
  invoiceWait = wait;
}

/** What the point of sale's invoice waits for now, null for none. */
export function invoiceWaitNow(): InvoiceWait {
  return invoiceWait;
}

/** Why the app does not reload now, null when it can. */
export type RelaunchRefusal =
  /** The point of sale's invoice waits for its payment: the sale would be lost. */
  | "invoice"
  /** A card of the account is being paid. */
  | "cardPayment";

/** Why a reload would cut something short now (the invoice first), null for nothing. */
export function relaunchRefusal(wait: InvoiceWait = invoiceWait): RelaunchRefusal | null {
  if (wait !== null) return "invoice";
  if (currentCardPayment() !== null) return "cardPayment";
  return null;
}

/** A reload asked while something would be cut short (relaunchRefusal): nothing changed. */
export class RelaunchRefusedError extends Error {
  readonly reason: RelaunchRefusal;

  constructor(reason: RelaunchRefusal) {
    super(`The app does not reload now: ${reason}`);
    this.name = "RelaunchRefusedError";
    this.reason = reason;
  }
}

/** Rejects with RelaunchRefusedError when a reload would cut something short now. */
export function assertMayRelaunch(): void {
  const refusal = relaunchRefusal();
  if (refusal) throw new RelaunchRefusedError(refusal);
}

/** Resetting what the point of sale told (tests: another app). */
export function resetGuards(): void {
  invoiceWait = null;
}
