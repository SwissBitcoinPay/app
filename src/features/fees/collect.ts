import { FEE_MAX_TRANSFERS_PER_DAY, FEE_QUIET_SECONDS, getFeeAddress } from "@/config/fees";
import { confirmSettings } from "@/features/account/session";
import type { SendDestination } from "@/lib/breez/types";
import { nowUnix } from "@/lib/clock";
import { lastClosedFeeMonthDay } from "@/lib/fees/fee-day";
import { feeTransferId } from "@/lib/fees/fee-id";
import { feeInvoice } from "@/lib/fees/fee-invoice";
import { logFailure } from "@/lib/log/log";
import { deriveFeeKey, type TeamKeys } from "@/lib/team/keys";
import { within } from "@/lib/within";

import { readWalletFees, type FeeWalletOf } from "./ledger-read";

/*
 * sattle.me's fees sent from a wallet, without anyone asking nor seeing it: one Spark transfer a
 * pass, of exactly what is owed for all the months over (src/lib/fees/fee-ledger.ts), under an id
 * every device derives alike (fee-id.ts), so that one leaves whatever device sends it, or several at
 * once. That id is sent again until the history shows what became of it, or the next month's takes
 * over: never another one meanwhile, the first may have left.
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
 * something is left (settings or wallet not synced, a balance too small, a transfer that failed).
 */
export type FeeCollection = "none" | "later" | "done";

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
  const startedAt = Date.now();
  const startedIn = lastClosedFeeMonthDay(nowUnix() - FEE_QUIET_SECONDS);
  // The account's shares and releases as its relays hold them, then the wallet's payments. A fee
  // taken on an outdated split would never come back. Synced from now on: another device may have
  // sent fees since this one last was.
  if (!(await confirmSettings())) return "later";
  // Its end is not waited for, nor its failure: past the sync, it also reads the proofs of exit,
  // which no fee needs (`collect_exit_chains`, spark-sdk 0.32.0). `Synced` alone tells.
  wallet.sync().catch((error: unknown) => {
    if (own()) logFailure("Syncing the wallet before its fees failed", error);
  });
  if (
    (await within(
      wallet.waitNetworkSync(startedAt).then(() => true),
      NETWORK_SYNC_MS
    )) === null
  ) {
    return "later";
  }
  if (!own()) return "later";
  const { ledger } = await readWalletFees(of, { waitMs: CONTEXT_READ_MS });
  if (ledger.undecided) return "later";
  const { transfers, left } = ledger.plan(through, await wallet.getBalance(false));
  const key = deriveFeeKey(team);
  for (const { day, dueSats, seq } of transfers) {
    if (seq >= FEE_MAX_TRANSFERS_PER_DAY) return "later";
    const id = feeTransferId(key, walletId, day, seq);
    /** Whether the transfer left for `to`. */
    const send = async (to: SendDestination): Promise<boolean> => {
      let quote = await wallet.prepareSend(to, dueSats);
      if (quote.fees.onchain) return false;
      if (quote.fees.feeSats > 0n) {
        // A Spark transfer is free (spark-sdk 0.32.0); its price, if it ever has one, is
        // sattle.me's.
        const net = dueSats - quote.fees.feeSats;
        if (net <= 0n) return false;
        quote = await wallet.prepareSend(to, net);
      }
      if (!own()) return false;
      // Not while the month changes (FEE_QUIET_SECONDS), but for a wallet to empty, which cannot
      // wait.
      if (through === "closed" && lastClosedFeeMonthDay(nowUnix()) !== startedIn) return false;
      const sent = await wallet.sendPrepared(quote, { speed: "medium", idempotencyKey: id });
      if (sent.status === "failed") throw new Error("The transfer failed");
      return true;
    };
    // With its note, else at once without it. Under the same id: were the first one to have left
    // despite its error, the wallet gives it back and sends nothing more.
    const request = feeInvoice(address, id);
    const gone =
      request === null
        ? await send(destination)
        : await send({ ...destination, request }).catch((error: unknown) => {
            logFailure("The fees leave without their note", error);
            return send(destination);
          });
    if (!gone) return "later";
  }
  return left ? "later" : "done";
}

/**
 * Sends the fees the wallet `of`, connected, owes: the months over ("closed"), or the current one
 * too ("now": a wallet to empty), as long as `own()` holds. Never rejects.
 */
export async function collectFees(input: Parameters<typeof collect>[0]): Promise<FeeCollection> {
  try {
    return await collect(input);
  } catch (error) {
    if (input.own()) logFailure("Sending the fees failed", error);
    return "later";
  }
}
