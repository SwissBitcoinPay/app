import { subscribeAccount } from "@/features/account/session";
import { logFailure } from "@/lib/log/log";
import { areTeamKeysUsable, type TeamKeys } from "@/lib/team/keys";

import { loadReadDeposits, saveReadDeposits } from "./read-deposits-store";

/*
 * What the explorers told of the wallet's deposits that a payment page's sale may have paid
 * (page-deposits.ts): none of it ever changes, so each transaction is asked once on this device,
 * whatever the number of openings. The pages' lots lose their addresses paid by it
 * (src/features/team/page-addresses.ts).
 */

/** Format of the record. A change needs a new version: a newer one is never written over. */
const VERSION = 1;

/** The latest read are kept, those before asked again if they ever show. */
const MAX_KEPT = 5_000;

const HEX_32 = /^[0-9a-f]{64}$/;

export type ReadDeposit = {
  /**
   * The taproot addresses the transaction paid, as every deposit address of the wallet; once
   * `settled`, those alone a page's lot or a lease holds.
   */
  addresses: readonly string[];
  /** When it was broadcast (Unix seconds); null while not read. */
  sentAt: number | null;
  /** Whether its addresses were told apart: kept on the device from then on. */
  settled: boolean;
};

type Kept = {
  /** By txid, the first read first. */
  deposits: Map<string, ReadDeposit>;
  /** False when the stored record is a newer app's, or could not be read: never written over. */
  writable: boolean;
};

/** By team (its public key). */
const kept = new Map<string, Promise<Kept>>();

// The account closed: its deposits are read again from the device, which may have been wiped.
subscribeAccount(() => kept.clear());

/** Tests only: as after a launch. */
export function resetReadDeposits(): void {
  kept.clear();
}

function parse(serialized: string | null): Kept {
  const deposits = new Map<string, ReadDeposit>();
  let value: unknown = null;
  try {
    value = serialized === null ? null : JSON.parse(serialized);
  } catch {
    // Truncated: what it held is asked again.
  }
  const { version, deposits: stored } = (value ?? {}) as { version?: unknown; deposits?: unknown };
  if (typeof version === "number" && version > VERSION) return { deposits, writable: false };
  if (version !== VERSION || !Array.isArray(stored)) return { deposits, writable: true };
  for (const entry of stored as unknown[]) {
    const { txid, addresses, sentAt } = (entry ?? {}) as Record<string, unknown>;
    if (
      typeof txid === "string" &&
      HEX_32.test(txid) &&
      Array.isArray(addresses) &&
      addresses.every((address) => typeof address === "string") &&
      (sentAt === null || Number.isSafeInteger(sentAt))
    ) {
      deposits.set(txid, { addresses, sentAt: sentAt as number | null, settled: true });
    }
  }
  return { deposits, writable: true };
}

function keptOf({ publicKey }: TeamKeys): Promise<Kept> {
  const known = kept.get(publicKey);
  if (known) return known;
  const read = loadReadDeposits(publicKey).then(parse, (error: unknown) => {
    logFailure("Reading the deposits read before failed", error);
    return { deposits: new Map<string, ReadDeposit>(), writable: false };
  });
  kept.set(publicKey, read);
  return read;
}

/** What was read of the deposits of `team`'s wallet, by txid. Never rejects. */
export async function readDepositsOf(team: TeamKeys): Promise<ReadonlyMap<string, ReadDeposit>> {
  return (await keptOf(team)).deposits;
}

/** Keeps what was read of `deposits`, on the device once `settled`. Never rejects. */
export async function keepReadDeposits(
  team: TeamKeys,
  deposits: ReadonlyMap<string, ReadDeposit>
): Promise<void> {
  if (deposits.size === 0) return;
  const { deposits: all, writable } = await keptOf(team);
  for (const [txid, deposit] of deposits) all.set(txid, deposit);
  // The account closed meanwhile: the device may have been wiped.
  if (!writable || !areTeamKeysUsable(team)) return;
  const stored = [...all]
    .filter(([, { settled }]) => settled)
    .slice(-MAX_KEPT)
    .map(([txid, { addresses, sentAt }]) => ({ txid, addresses, sentAt }));
  if (stored.length === 0) return;
  try {
    await saveReadDeposits(team.publicKey, JSON.stringify({ version: VERSION, deposits: stored }));
  } catch (error) {
    // Asked again at the next launch.
    logFailure("Keeping the deposits read failed", error);
  }
}
