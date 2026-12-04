import { useSyncExternalStore } from "react";

import { ONCHAIN_CHECK_FRESH_MS, isOnchainAvailable } from "@/config/onchain";
import { deviceChainSources, isAddressUnused, readChain } from "@/features/onchain/explorer";
import { takeOnchainAddress, walletPool } from "@/features/terminal/onchain-pool";
import { getBreezNetwork } from "@/lib/breez/config";
import { newDepositAddress } from "@/lib/breez/wallet";
import { logFailure } from "@/lib/log/log";
import { fetchAddressTxs, type ChainTx } from "@/lib/onchain/esplora";
import { nowUnix } from "@/lib/clock";
import { loadOnchainPool } from "@/lib/terminal/profile";

import {
  RECEIVE_ONCHAIN_MAX_RECEIPTS,
  RECEIVE_ONCHAIN_VERSION,
  parseReceiveOnchain,
  serializeReceiveOnchain,
  type OnchainReceipt,
  type ReceiveOnchainRecord
} from "./onchain-receive-format";
import { loadReceiveOnchain, saveReceiveOnchain } from "./onchain-receive-store";

/*
 * "Receive"'s bitcoin address (ReceiveSheet's "On-chain"), the owner's, on this device only:
 * - taken once the owner arrives on the wallet (WalletScreen), from this device's pool of the
 *   wallet's addresses (src/features/terminal/onchain-pool.ts), as "New invoice" takes its own:
 *   gone from the pool before it is shown, shown only once the explorer said nothing ever paid it.
 *   Out of the pool, no sale, invoice, employee nor integration ever gets it. The pool empty (a new
 *   account, which the wallet screen keeps from filling it: background-wallet.ts), a new address
 *   of the wallet the screen holds, outside the pool, once the explorer said nothing paid it;
 * - at each arrival again, and when "On-chain" shows (unless read unused within
 *   ONCHAIN_CHECK_FRESH_MS), the explorer is read: an address paid is never shown again. Its payments are recorded here (their row in "Wallet" until the wallet
 *   credits them, src/features/activity/model.ts), then the next address is taken;
 * - the addresses whose payments are not all confirmed are read again too: a payment replaced
 *   (RBF) or dropped since is recorded as the explorer tells it now;
 * - the explorer unable to tell: the address saved stays shown (it was proven unused when taken;
 *   a payment to it reaches the wallet all the same), nothing is recorded;
 * - stored after each change, the address before it shows (a failure to save shows none).
 * The wallet's own figures win once it holds a deposit (its claim, MAX_DEPOSIT_CLAIM_FEE_SATS).
 */

/** What the activity needs of a payment seen: its sats and when this device saw it. */
export type ReceiptSeen = { sats: bigint; seenAt: number };

export type ReceiveOnchainView = {
  /** The address to show; null while none is (being taken, or none could be). */
  address: string | null;
  /** Being read or taken. */
  busy: boolean;
  /** No address could be shown at the last attempt (pool empty, explorer silent, storage). */
  failed: boolean;
  /** The payments seen to the addresses shown, by txid. */
  receipts: ReadonlyMap<string, ReceiptSeen>;
};

const EMPTY: ReceiveOnchainView = {
  address: null,
  busy: false,
  failed: false,
  receipts: new Map()
};

/** The open wallet's view, null before any read. */
let current: { walletId: string; view: ReceiveOnchainView } | null = null;
const listeners = new Set<() => void>();

function publish(walletId: string, view: ReceiveOnchainView): void {
  current = { walletId: walletId.toLowerCase(), view };
  for (const listener of listeners) listener();
}

/** Whether `a` and `b` hold the same payments. */
function sameReceipts(
  a: ReadonlyMap<string, ReceiptSeen>,
  b: ReadonlyMap<string, ReceiptSeen>
): boolean {
  if (a.size !== b.size) return false;
  for (const [txid, { sats, seenAt }] of a) {
    const other = b.get(txid);
    if (!other || other.sats !== sats || other.seenAt !== seenAt) return false;
  }
  return true;
}

function update(walletId: string, change: Partial<ReceiveOnchainView>): void {
  const before = current?.walletId === walletId.toLowerCase() ? current.view : EMPTY;
  // The same payments keep their map: the activity's rows are not built again for nothing.
  const receipts =
    change.receipts && !sameReceipts(change.receipts, before.receipts)
      ? change.receipts
      : before.receipts;
  publish(walletId, { ...before, ...change, receipts });
}

function receiptsOf(record: ReceiveOnchainRecord): ReadonlyMap<string, ReceiptSeen> {
  const seen = new Map<string, ReceiptSeen>();
  for (const { txid, sats, seenAt } of record.receipts) {
    const known = seen.get(txid);
    // One transaction paying two of the addresses: its sats to both, seen first when first seen.
    seen.set(
      txid,
      known ? { sats: known.sats + sats, seenAt: Math.min(known.seenAt, seenAt) } : { sats, seenAt }
    );
  }
  return seen;
}

/** The view of `walletId`, as it is now. */
export function receiveOnchainOf(walletId: string | null): ReceiveOnchainView {
  return walletId !== null && current?.walletId === walletId.toLowerCase() ? current.view : EMPTY;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** receiveOnchainOf, rendered again at each change. */
export function useReceiveOnchain(walletId: string | null): ReceiveOnchainView {
  return useSyncExternalStore(
    subscribe,
    () => receiveOnchainOf(walletId),
    () => EMPTY
  );
}

/** The refresh running, per wallet: an arrival and "On-chain" shown at once share it. */
const running = new Map<string, Promise<void>>();

/** The address last read unused, and when: not read again within ONCHAIN_CHECK_FRESH_MS. */
let unusedAt: { address: string; at: number } | null = null;

/**
 * Reads the record of `walletId` (its payments shown at once), the explorer, and takes a new
 * address when the one shown was paid or none is (see above). `recheck` false ("On-chain" shown):
 * an address read unused within ONCHAIN_CHECK_FRESH_MS is not read again. A call while one runs
 * shares it, unless `again` (a payment just seen: the read running may predate it), which runs
 * once more after it. Never rejects.
 */
export function refreshReceiveOnchain(
  walletId: string,
  { recheck = true, again = false }: { recheck?: boolean; again?: boolean } = {}
): Promise<void> {
  const key = walletId.toLowerCase();
  const known = running.get(key);
  if (known) return again ? known.then(() => refreshReceiveOnchain(walletId)) : known;
  const run = refresh(walletId, recheck).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

/** What the explorer says paid `address`, null when it cannot tell. */
async function paymentsTo(address: string): Promise<ChainTx[] | null> {
  try {
    const sources = await deviceChainSources();
    return await readChain(sources, (api) => fetchAddressTxs(api, address));
  } catch (error) {
    logFailure("Could not read the payments of the wallet's bitcoin address", error);
    return null;
  }
}

/** `record` with the payments to `address` as the explorer tells them now (`txs`). */
function withPayments(
  record: ReceiveOnchainRecord,
  address: string,
  txs: readonly ChainTx[],
  at: number
): ReceiveOnchainRecord {
  const before = new Map(
    record.receipts.filter((r) => r.address === address).map((r) => [r.txid, r])
  );
  const now: OnchainReceipt[] = txs.map((tx) => ({
    txid: tx.txid,
    address,
    sats: tx.received,
    seenAt: before.get(tx.txid)?.seenAt ?? at,
    confirmed: tx.confirmed
  }));
  const receipts = [...now, ...record.receipts.filter((r) => r.address !== address)]
    .sort((a, b) => b.seenAt - a.seenAt)
    .slice(0, RECEIVE_ONCHAIN_MAX_RECEIPTS);
  return { ...record, receipts };
}

/**
 * A new address for "Receive": the pool's next (takeOnchainAddress); the pool empty, a new one of
 * the wallet, connected by the wallet screen, that the pool does not hold and nothing ever paid.
 * Null when none.
 */
async function takeAddress(walletId: string): Promise<string | null> {
  const take = await takeOnchainAddress(walletPool(walletId));
  if (take.address !== null) return take.address;
  if (take.unavailable !== "empty") return null;
  try {
    const address = await newDepositAddress(walletId);
    const pool = await loadOnchainPool(getBreezNetwork());
    if (pool?.addresses.includes(address)) return null;
    return (await isAddressUnused(address)) === true ? address : null;
  } catch (error) {
    logFailure("Could not get a bitcoin address of the wallet", error);
    return null;
  }
}

async function refresh(walletId: string, recheck: boolean): Promise<void> {
  if (!isOnchainAvailable()) return;
  update(walletId, { busy: true });
  try {
    const network = getBreezNetwork();
    const stored = parseReceiveOnchain(await loadReceiveOnchain(), network);
    // A newer app's record: neither read nor written over.
    if (stored.kind === "newer") {
      update(walletId, { busy: false, failed: true, address: null });
      return;
    }
    // Another wallet's (the device prepared for another account since): replaced.
    let record: ReceiveOnchainRecord =
      stored.kind === "record" && stored.record.walletId.toLowerCase() === walletId.toLowerCase()
        ? stored.record
        : { version: RECEIVE_ONCHAIN_VERSION, walletId, address: null, receipts: [] };
    const saved = serializeReceiveOnchain(record);
    const shown = record.address;
    // Read unused a moment ago (an arrival, then "On-chain" shown): not asked again.
    const fresh =
      !recheck &&
      shown !== null &&
      unusedAt?.address === shown &&
      Date.now() - unusedAt.at < ONCHAIN_CHECK_FRESH_MS;
    // The payments as stored, at once; the address once the explorer said nothing paid it since.
    update(walletId, { address: fresh ? shown : null, receipts: receiptsOf(record) });
    const at = nowUnix();
    const unconfirmed = record.receipts.filter((r) => !r.confirmed).map((r) => r.address);
    let paid = false;
    for (const address of new Set([...(shown === null || fresh ? [] : [shown]), ...unconfirmed])) {
      const txs = await paymentsTo(address);
      if (txs === null) continue;
      record = withPayments(record, address, txs, at);
      if (address === shown) {
        paid = txs.length > 0;
        unusedAt = paid ? null : { address, at: Date.now() };
      }
    }
    // Paid: never shown again.
    if (paid) record = { ...record, address: null };
    const changed = serializeReceiveOnchain(record);
    if (changed !== saved) await saveReceiveOnchain(changed);
    update(walletId, { address: record.address, receipts: receiptsOf(record) });
    if (record.address === null) {
      const address = await takeAddress(walletId);
      if (address !== null) {
        const taken: ReceiveOnchainRecord = { ...record, address };
        await saveReceiveOnchain(serializeReceiveOnchain(taken));
        record = taken;
        unusedAt = { address, at: Date.now() };
      }
    }
    update(walletId, {
      busy: false,
      failed: record.address === null,
      address: record.address,
      receipts: receiptsOf(record)
    });
  } catch (error) {
    logFailure("Preparing the wallet's bitcoin address failed", error);
    // Not saved: never shown.
    update(walletId, { busy: false, failed: true, address: null });
  }
}

/** Tests only: nothing read, nothing running. */
export function resetReceiveOnchain(): void {
  current = null;
  running.clear();
  unusedAt = null;
  for (const listener of listeners) listener();
}
