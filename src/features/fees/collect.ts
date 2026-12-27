import {
  FEE_COLLECTION_RETRY_MS,
  FEE_MAX_DAYS_PER_RUN,
  FEE_MAX_TRANSFERS_PER_DAY,
  getFeeAddress
} from "@/config/fees";
import { confirmSettings } from "@/features/account/session";
import { feeTransferId } from "@/lib/fees/fee-id";
import { logFailure } from "@/lib/log/log";
import { deriveFeeKey, type TeamKeys } from "@/lib/team/keys";
import { within } from "@/lib/within";

import { readWalletFees, type FeeWalletOf } from "./ledger-read";

/*
 * sattle.me's fees sent from a wallet, without anyone asking nor seeing it: a Spark transfer a day,
 * of exactly what that day's receipts owe (src/lib/fees/fee-ledger.ts), under an id every device
 * derives alike (fee-id.ts), so that one leaves whatever device sends it.
 *
 * The passkey is never asked: an exception to "before each payment sent" (AGENTS.md). The amount is
 * what each receipt's details already tell, the balance shown is already less it, and it goes to
 * sattle.me's own address only (getFeeAddress).
 */

/** How long a pass waits for a sync that reached the network. */
const NETWORK_SYNC_MS = 60_000;

/** How long a pass waits for what tells the receipts apart (the relays, the cards' wallets). */
const CONTEXT_READ_MS = 5 * 60_000;

/**
 * How a pass ended: "none", no fee is taken from that wallet; "done", nothing left to send; "later",
 * something is left (settings or wallet not synced, a balance too small, a transfer that failed,
 * more days).
 */
export type FeeCollection = "none" | "later" | "done";

/**
 * When this device's transfers failed (Unix ms), by id: one the wallet's history still does not hold
 * FEE_COLLECTION_RETRY_MS later, its syncs since included, was refused, and the next number is
 * taken. Before, the same id is sent again: were the first one to have left, it stays one transfer.
 */
const failed = new Map<string, number>();

/** Forgets them (tests). */
export function resetFailedFeeTransfers(): void {
  failed.clear();
}

async function collect({
  own,
  team,
  through,
  ...of
}: FeeWalletOf & {
  team: TeamKeys;
  own: () => boolean;
  through: "closed" | "now";
}): Promise<FeeCollection> {
  const address = getFeeAddress();
  if (address === null) return "none";
  const { wallet, walletId } = of;
  const destination = await wallet.parseSendInput(address);
  if (destination.kind !== "sparkAddress") {
    logFailure("The fees have no Spark address to go to");
    return "none";
  }
  // The account's shares and releases as its relays hold them, then the wallet's payments. A fee
  // taken on an outdated split would never come back.
  if (!(await confirmSettings())) return "later";
  if (
    (await within(
      wallet.waitNetworkSync().then(() => true),
      NETWORK_SYNC_MS
    )) === null
  ) {
    return "later";
  }
  if (!own()) return "later";
  const { ledger } = await readWalletFees(of, { waitMs: CONTEXT_READ_MS });
  if (ledger.undecided) return "later";
  const key = deriveFeeKey(team);
  const days = ledger.plan(through);
  for (const { day, dueSats, seq } of days) {
    let number = seq;
    while (
      Date.now() - (failed.get(feeTransferId(key, walletId, day, number)) ?? Infinity) >=
      FEE_COLLECTION_RETRY_MS
    ) {
      number += 1;
    }
    if (number >= FEE_MAX_TRANSFERS_PER_DAY) continue;
    // The whole day or nothing, and never a day before the one before it.
    if (!own() || (await wallet.getBalance(false)) < dueSats) return "later";
    let quote = await wallet.prepareSend(destination, dueSats);
    if (quote.fees.onchain) return "later";
    if (quote.fees.feeSats > 0n) {
      // A Spark transfer is free (spark-sdk 0.32.0); its price, if it ever has one, is sattle.me's.
      const left = dueSats - quote.fees.feeSats;
      if (left <= 0n) continue;
      quote = await wallet.prepareSend(destination, left);
    }
    if (!own()) return "later";
    const id = feeTransferId(key, walletId, day, number);
    try {
      const sent = await wallet.sendPrepared(quote, { speed: "medium", idempotencyKey: id });
      if (sent.status === "failed") throw new Error("The transfer failed");
    } catch (error) {
      failed.set(id, Date.now());
      throw error;
    }
  }
  return days.length === FEE_MAX_DAYS_PER_RUN ? "later" : "done";
}

/**
 * Sends the fees the wallet `of`, connected, owes: the days over ("closed"), or the current one too
 * ("now": a wallet to empty), as long as `own()` holds. Never rejects.
 */
export async function collectFees(input: Parameters<typeof collect>[0]): Promise<FeeCollection> {
  try {
    return await collect(input);
  } catch (error) {
    if (input.own()) logFailure("Sending the fees failed", error);
    return "later";
  }
}
