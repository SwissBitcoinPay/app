import { isOnchainAvailable } from "@/config/onchain";
import {
  PUBLIC_SOURCES,
  deviceChainSources,
  orderedSources,
  readChain,
  type ChainSource
} from "@/features/onchain/explorer";
import { logFailure } from "@/lib/log/log";
import { fetchAddressTxs, type ChainTx } from "@/lib/onchain/esplora";
import { watchAddress } from "@/lib/onchain/mempool-socket";

/*
 * The payments to a card's on-chain address while its top-up shows it ("Bitcoin address",
 * CardWalletFlow.tsx), heard over the explorer's WebSocket (src/lib/onchain/mempool-socket.ts) as
 * the point of sale hears its own: pushed as they enter the mempool, nothing polled. The card's
 * SDK does not watch its addresses (wallet.ts, withoutAddressWatch): it finds a deposit once
 * confirmed, through the Spark operators, and credits it then.
 */

/** A transaction paying the address: its id, and what it pays it (sats, exact). */
export type DepositSeen = { txid: string; sats: bigint };

/**
 * Watches `address` on the device's explorers (src/features/onchain/explorer.ts) until the
 * returned function is called: `onSeen` with the transactions paying it, each once, as the socket
 * pushes them, or as a read finds them when it (re)connects (it pushes only what comes after).
 * Nothing in a build that reads no chain (isOnchainAvailable).
 */
export function watchCardDeposits(
  address: string,
  onSeen: (deposits: DepositSeen[]) => void
): () => void {
  if (!isOnchainAvailable()) return () => undefined;
  const watched = address.toLowerCase();
  let alive = true;
  const told = new Set<string>();
  const seen = (txs: readonly ChainTx[]) => {
    if (!alive) return;
    const fresh = txs.filter((tx) => tx.received > 0n && !told.has(tx.txid));
    for (const tx of fresh) told.add(tx.txid);
    if (fresh.length > 0) onSeen(fresh.map((tx) => ({ txid: tx.txid, sats: tx.received })));
  };
  let stop: () => void = () => undefined;
  const start = (sources: readonly ChainSource[]) => {
    if (!alive) return;
    stop = watchAddress(
      watched,
      {
        onOpen: () => {
          readChain(sources, (api) => fetchAddressTxs(api, watched)).then(
            seen,
            (error: unknown) => {
              if (alive) logFailure("Reading a card's on-chain address failed", error);
            }
          );
        },
        onTransactions: seen,
        // Left the mempool (replaced, evicted): told already; the SDK says what became a deposit.
        onRemoved: () => undefined,
        onTip: () => undefined
      },
      // The same explorers as the REST reads, in the same order (explorer.ts).
      { urls: orderedSources(sources).map((source) => source.socket) }
    );
  };
  deviceChainSources().then(start, (error: unknown) => {
    logFailure("Could not read which explorer to watch the address on", error);
    start(PUBLIC_SOURCES);
  });
  return () => {
    alive = false;
    stop();
  };
}
