import { withAccountWallet } from "@/features/account/background-wallet";
import { whenAccountSynced } from "@/features/account/session";
import { readAccountFees } from "@/features/fees/available";
import { releaseSplitShare } from "@/features/settings/account-settings";
import { accountFeeWallet } from "@/lib/breez/wallet";
import { nowUnix } from "@/lib/clock";
import { logFailure } from "@/lib/log/log";
import type { SplitRelease } from "@/lib/settings/merchant";
import { within } from "@/lib/within";

/*
 * "Keep in bitcoin": the share that waits for its sale (src/lib/mtpelerin/split.ts), all of it, no
 * longer to sell. Nothing is sent: the account's settings keep the release (`splitReleases`), the
 * share joins what may be sent, and sattle.me's fee on it goes with the day's.
 */

/** How long what waits is read for, the wallet's connection and its sync included. */
export const PENDING_READ_MS = 20_000;

/** What waits for its sale, as "Keep in bitcoin" tells and releases it. */
export type WaitingShare = {
  /** What waits, in sats; 0 for nothing. */
  dueSats: bigint;
  /** What keeping it in bitcoin pays in fees. */
  feeSats: bigint;
  /** What releases it; null when nothing waits. */
  release: SplitRelease | null;
};

/** What waits, from the account's wallet, connected; null when it could not be read by `deadline`. */
async function readWaiting(deadline: number): Promise<WaitingShare | null> {
  const left = () => Math.max(0, deadline - Date.now());
  const synced = Promise.all([accountFeeWallet.waitNetworkSync(), whenAccountSynced()]);
  if ((await within(synced, left())) === null) return null;
  const fees = await readAccountFees({ waitMs: left() });
  if (!fees?.pending) return null;
  const { since, due } = fees.pending;
  if (due === null) return { dueSats: 0n, feeSats: 0n, release: null };
  const through = due.checkpoint;
  return {
    dueSats: due.dueSats,
    feeSats: fees.releaseSats,
    release: { since, through, at: Math.max(nowUnix(), through) }
  };
}

/**
 * What waits for its sale, on a connection of its own (withAccountWallet), before the split goes to
 * 100 % bitcoin. Null when it could not be read in PENDING_READ_MS. Never rejects.
 */
export async function readPendingSplit(): Promise<WaitingShare | null> {
  const deadline = Date.now() + PENDING_READ_MS;
  try {
    return await within(
      withAccountWallet(deadline, () => readWaiting(deadline)),
      PENDING_READ_MS
    );
  } catch (error) {
    logFailure("Reading what waits for its sale failed", error, false);
    return null;
  }
}

/** What waits for its sale could not be read, or nothing does any more: nothing is released. */
export class NothingToReleaseError extends Error {
  constructor() {
    super("Nothing to keep in bitcoin could be read");
    this.name = "NothingToReleaseError";
  }
}

/**
 * Releases what waits for its sale, read again now from the account's wallet, connected by "Wallet",
 * and saved on a majority of the account's relays; resolves with it. Rejects when it is not:
 * nothing changes.
 */
export async function releaseSplit(): Promise<SplitRelease> {
  const waiting = await readWaiting(Date.now() + PENDING_READ_MS);
  if (!waiting?.release) throw new NothingToReleaseError();
  await releaseSplitShare(waiting.release);
  return waiting.release;
}
