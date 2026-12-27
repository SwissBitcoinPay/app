import type { WalletPayment } from "@/lib/breez/types";

import { isInternalTransferId } from "./fee-id";

/**
 * What the cards' wallets of the account sent by Spark transfer (src/features/fees/card-sends.ts).
 */
export type CardSends = {
  /** The payments' ids, the same on the receiving side, in lowercase. */
  ids: ReadonlySet<string>;
  /** Every one made up to then (Unix seconds) is in `ids`. */
  through: number;
};

/** What tells where a Spark transfer received by the account's wallet comes from. */
export type OriginContext = {
  /** The account's fee key (deriveFeeKey). */
  key: Uint8Array;
  /** Null: the cards' wallets are not read. */
  cardSends: CardSends | null;
};

/**
 * Where a Spark transfer received by the account's wallet comes from: `internal`, a card of the
 * account's, told by its id (fee-id.ts) or found among what the cards' wallets sent (a transfer of
 * an earlier version of the app); `external`, anyone else; `unknown` while the cards' wallets are
 * not read up to it. A Spark receipt does not name its sender (spark-sdk 0.32.0).
 */
export function receiptOrigin(
  payment: Pick<WalletPayment, "id" | "timestamp">,
  { key, cardSends }: OriginContext
): "external" | "internal" | "unknown" {
  if (isInternalTransferId(key, payment.id)) return "internal";
  if (cardSends?.ids.has(payment.id.toLowerCase())) return "internal";
  return cardSends === null || payment.timestamp > cardSends.through ? "unknown" : "external";
}
