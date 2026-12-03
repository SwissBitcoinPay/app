import type { BreezNetwork } from "@/lib/breez/config";
import { parseDepositAddress } from "@/lib/onchain/address";

/**
 * Storage key of "Receive"'s bitcoin address and of the payments seen to it (onchain-receive.ts),
 * on the device only. Never rename it: installed apps keep their address there.
 */
export const RECEIVE_ONCHAIN_KEY = "wallet-receive-onchain";

/** Format of the stored record. A change of format needs a new version and a migration. */
export const RECEIVE_ONCHAIN_VERSION = 1;

/** The most payments the record keeps, the newest seen: the wallet credits them long before. */
export const RECEIVE_ONCHAIN_MAX_RECEIPTS = 50;

/** A transaction that paid an address "Receive" showed, as this device saw it on the explorer. */
export type OnchainReceipt = {
  /** Lowercase hex. */
  txid: string;
  /** The address it paid (lowercase taproot). */
  address: string;
  /** What it paid to that address (the sum of its outputs to it). */
  sats: bigint;
  /** When this device first saw it, in Unix seconds. */
  seenAt: number;
  /** Confirmed when last read: never replaced any more, so never read again. */
  confirmed: boolean;
};

export type ReceiveOnchainRecord = {
  version: typeof RECEIVE_ONCHAIN_VERSION;
  /** The wallet the addresses belong to (getWalletId). */
  walletId: string;
  /** The address "Receive" shows, nothing ever paid it when it was taken; null: none yet. */
  address: string | null;
  /** The payments seen to the addresses it showed, the newest seen first. */
  receipts: OnchainReceipt[];
};

/** A stored record as read: none (absent, damaged), a newer app's (left as it is), or one. */
export type StoredReceiveOnchain =
  { kind: "none" } | { kind: "newer" } | { kind: "record"; record: ReceiveOnchainRecord };

const TXID = /^[0-9a-f]{64}$/;
const WALLET_ID = /^[0-9a-f]{66}$/i;
const SATS = /^(0|[1-9][0-9]{0,15})$/;

export function serializeReceiveOnchain(record: ReceiveOnchainRecord): string {
  return JSON.stringify({
    version: record.version,
    walletId: record.walletId,
    address: record.address,
    receipts: record.receipts.map((receipt) => ({ ...receipt, sats: receipt.sats.toString() }))
  });
}

function parseReceipt(value: unknown, network: BreezNetwork): OnchainReceipt | null {
  if (value === null || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  const address = typeof r.address === "string" ? parseDepositAddress(r.address, network) : null;
  if (
    typeof r.txid !== "string" ||
    !TXID.test(r.txid) ||
    address === null ||
    typeof r.sats !== "string" ||
    !SATS.test(r.sats) ||
    typeof r.seenAt !== "number" ||
    !Number.isSafeInteger(r.seenAt) ||
    r.seenAt < 0 ||
    typeof r.confirmed !== "boolean"
  ) {
    return null;
  }
  return { txid: r.txid, address, sats: BigInt(r.sats), seenAt: r.seenAt, confirmed: r.confirmed };
}

/**
 * A stored record, of addresses of `network` (the build's). Anything damaged or out of shape counts
 * as none (the next arrival on the wallet takes a new address); a record of a newer format is never
 * read nor written over.
 */
export function parseReceiveOnchain(
  stored: string | null,
  network: BreezNetwork
): StoredReceiveOnchain {
  if (stored === null) return { kind: "none" };
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return { kind: "none" };
  }
  if (value === null || typeof value !== "object") return { kind: "none" };
  const r = value as Record<string, unknown>;
  if (typeof r.version === "number" && r.version > RECEIVE_ONCHAIN_VERSION) {
    return { kind: "newer" };
  }
  if (
    r.version !== RECEIVE_ONCHAIN_VERSION ||
    typeof r.walletId !== "string" ||
    !WALLET_ID.test(r.walletId) ||
    !Array.isArray(r.receipts)
  ) {
    return { kind: "none" };
  }
  const address =
    r.address === null
      ? null
      : typeof r.address === "string"
        ? parseDepositAddress(r.address, network)
        : undefined;
  if (address === undefined || (r.address !== null && address === null)) return { kind: "none" };
  const receipts: OnchainReceipt[] = [];
  for (const item of r.receipts) {
    const receipt = parseReceipt(item, network);
    if (!receipt) return { kind: "none" };
    if (
      !receipts.some((other) => other.txid === receipt.txid && other.address === receipt.address)
    ) {
      receipts.push(receipt);
    }
  }
  return {
    kind: "record",
    record: {
      version: RECEIVE_ONCHAIN_VERSION,
      walletId: r.walletId,
      address,
      receipts: receipts.slice(0, RECEIVE_ONCHAIN_MAX_RECEIPTS)
    }
  };
}
