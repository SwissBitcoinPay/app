import { PAGE_LEASE_TIMEOUT_MS } from "@/config/onchain";
import { majority } from "@/config/registry";
import { chainSourcesOf, isAddressUnused } from "@/features/onchain/explorer";
import { getBreezNetwork } from "@/lib/breez/config";
import { nowUnix } from "@/lib/clock";
import type { NostrEvent } from "@/lib/nostr/event";
import { publishToRelays } from "@/lib/nostr/pool";
import { derivePageKeys, type ActivePage, type PageRef } from "@/lib/payment-link/page";
import { fetchPageLot } from "@/lib/payment-link/page-lot";
import { secureRandomBytes } from "@/lib/random";
import {
  leaseEvent,
  leaseHoldersOf,
  withdrawalEvent,
  type LeaseTerms
} from "@/lib/registry/onchain";
import type { DeclaredSale, Registry } from "@/lib/registry/registry";
import { within } from "@/lib/within";

/*
 * The on-chain address of a payment page's sale, taken by its payer's device: one of the page's lot
 * (src/lib/payment-link/page-lot.ts), leased in the business's registry for the time of the sale
 * (checkout-spec SPEC.md §31, "Leasing an address"). Without one in time, the sale is Lightning
 * only.
 */

/** Most addresses tried for a sale, one at a time. */
const MAX_TRIES = 3;

/** An address leased for a sale, with its owner's tag (issueTag) as the lot gives it. */
export type PageLease = {
  address: string;
  tag: string;
  /** Gives the address back: a sale whose link could not be published. Never rejects. */
  withdraw: () => Promise<void>;
};

/** `items` in an order no one can tell ahead: two payers at once rarely try the same address. */
function shuffled<T>(items: readonly T[]): T[] {
  const random = secureRandomBytes(items.length * 4);
  const view = new DataView(random.buffer, random.byteOffset, random.byteLength);
  return items
    .map((item, index) => ({ item, rank: view.getUint32(index * 4) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}

/**
 * Leases an address of the lot of `page` (named by `ref`) for the sale of `registry`, whose
 * relays are those the page was found on. Null without one within PAGE_LEASE_TIMEOUT_MS: no lot,
 * every address held or paid, or a source that does not answer. Never rejects.
 */
export async function leasePageAddress(
  ref: PageRef,
  page: Pick<ActivePage, "bitcoinNode">,
  registry: Registry & { relays: readonly string[] },
  sale: DeclaredSale,
  terms: Pick<LeaseTerms, "sats" | "createdAt" | "expiresAt">
): Promise<PageLease | null> {
  const { relays } = registry;
  const deadline = Date.now() + PAGE_LEASE_TIMEOUT_MS;
  const left = () => deadline - Date.now();
  const author = registry.saleKeys.nostr;
  const publish = async (event: NostrEvent, timeoutMs: number) => {
    const took = await publishToRelays(event, {
      channel: "anonymous",
      relays,
      timeoutMs,
      authKey: author.secretKey
    });
    return took.length >= majority(relays.length);
  };
  const holders = (addresses: readonly string[]) =>
    leaseHoldersOf(registry.key, addresses, nowUnix(), { relays, timeoutMs: left() });

  const lot = await fetchPageLot(ref, derivePageKeys(ref.key), getBreezNetwork(), relays, left());
  if (!lot || lot.addresses.length === 0 || left() <= 0) return null;
  const held = await holders(lot.addresses);
  if (!held) return null;
  const free = shuffled(
    lot.addresses
      .map((address, index) => ({ address, tag: lot.tags[index]! }))
      .filter(({ address }) => held.get(address)?.length === 0)
  );
  const node = page.bitcoinNode;
  const sources = chainSourcesOf(node ? { ...node, payers: true } : null);
  for (const { address, tag } of free.slice(0, MAX_TRIES)) {
    if (left() <= 0) return null;
    const unused = await within(isAddressUnused(address, sources), left());
    if (unused === false) continue;
    if (unused === null || left() <= 0) return null;
    const leasedAt = nowUnix();
    const lease = (confirmed: boolean, now: number) =>
      leaseEvent(registry, { ...terms, address, invoice: null, confirmed }, sale, now);
    // Dated after both versions of the lease, whichever of them a relay holds.
    let last = leasedAt;
    const withdraw = async () => {
      const event = withdrawalEvent(registry, address, Math.max(nowUnix(), last + 1));
      await publish(event, PAGE_LEASE_TIMEOUT_MS);
    };
    if (!(await publish(lease(false, leasedAt), left())) || left() <= 0) {
      void withdraw();
      return null;
    }
    const now = await holders([address]);
    const mine = now?.get(address) ?? [];
    if (mine.length !== 1 || mine[0] !== author.publicKey) {
      void withdraw();
      // Another sale leased it meanwhile: each gives it up, and tries another one.
      if (now) continue;
      return null;
    }
    last = Math.max(nowUnix(), leasedAt + 1);
    if (left() <= 0 || !(await publish(lease(true, last), left()))) {
      void withdraw();
      return null;
    }
    return { address, tag, withdraw };
  }
  return null;
}
