import type { SaleLine } from "@/lib/terminal/basket";

/*
 * A sale's printed receipt: what it holds, whatever prints it (src/features/receipt/). Exact:
 * integer minor units and sats, formatted as it is laid out (layout.ts). It is no tax document: no
 * VAT, no address, no number.
 */

/** An amount as the sale shows it: its minor units, their digits, and its currency's code. */
export type ReceiptAmount = { minor: number; digits: number; unit: string };

/** What a card's receipt tells, by its label's key (receipts.ticket). */
export type ReceiptCardLine = {
  label: "cardNumber" | "application" | "aid" | "authorization" | "response";
  value: string;
};

export type Receipt = {
  businessName: string;
  /** The employee who took the sale; null for the owner. */
  takenBy: string | null;
  paidAt: Date;
  /** The basket's lines, fixed with the sale; null for an amount typed, or when not known. */
  lines: readonly SaleLine[] | null;
  /** "" without one. */
  note: string;
  amount: ReceiptAmount;
  /** What was received in bitcoin; null for a bank card, and for a sale counted in bitcoin. */
  sats: bigint | null;
  /** The price of 1 BTC the sale was fixed at, in the amount's currency; null when not known. */
  rate: number | null;
  /** Null: in bitcoin, its network not known. */
  method: "lightning" | "onchain" | "mixed" | "card" | null;
  /** What the card's receipt tells, one line each; none without a card. */
  cardLines: readonly ReceiptCardLine[];
  /** The payment's reference, shortened; null when not known. */
  reference: string | null;
  /** Printed again from the history, or the printer's test: each says so. */
  kind: "sale" | "duplicate" | "test";
};

/**
 * The receipt of the printer's test: `businessName` as on a sale's, example values for the rest,
 * never the account's.
 */
export function testReceipt(businessName: string, takenBy: string | null, now: Date): Receipt {
  return {
    businessName,
    takenBy,
    paidAt: now,
    lines: null,
    note: "",
    amount: { minor: 2450, digits: 2, unit: "CHF" },
    sats: 31_231n,
    rate: 78_450,
    method: "lightning",
    cardLines: [],
    reference: "7f3a19c2…c91e",
    kind: "test"
  };
}
