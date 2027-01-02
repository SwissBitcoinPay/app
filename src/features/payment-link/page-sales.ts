import { bytesToHex } from "@noble/hashes/utils.js";

import { majority } from "@/config/registry";
import { pageTaking, type PageTerms, type Seats } from "@/features/activity/takers";
import { invoiceNetwork } from "@/features/terminal/invoice";
import { getTerminalProfile } from "@/features/terminal/profile-cache";
import type { NostrEvent } from "@/lib/nostr/event";
import {
  betterCopy,
  fetchLinkCopies,
  fetchOwnerFinalCopies,
  type LinkCopy
} from "@/lib/payment-link/link";
import { derivePageKeys, pageSaleAuthor } from "@/lib/payment-link/page";
import { PAYMENT_LINK_VERSION, type SharedSale } from "@/lib/payment-link/payload";
import { ownerLeasesOf, type AddressLeases } from "@/lib/registry/onchain";
import { takerTag } from "@/lib/registry/registry";
import { currentRelays } from "@/lib/relays/current";
import {
  areTeamKeysUsable,
  deriveIssueKey,
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  pageSecretKey,
  type TeamKeys
} from "@/lib/team/keys";
import { isIssuedAddress } from "@/lib/team/onchain-lot";

import type { AskedPageSale } from "./finals-wake";
import { OWNER_FINALS_LOOKBACK_SECONDS, type OwnerFinalJob } from "./owner-finals";

/*
 * The sales of the payment pages (src/lib/payment-link/page.ts), as the owner reads them. A page's
 * customer makes the sale: its key, its link, its declarations and its lease are all the
 * customer's, and the page's mark is public. So nothing of them is believed: a sale is a page's
 * only once its link, found from the sale's key (pageSaleAuthor), names the business, bears the
 * mark of that page, asks its currency and its price, and shows an address the owner gave that
 * page, if any. It is "Paid" only by the owner's final version, which the owner's wallet proves:
 * one signed by the link's author is none (readLinkCopy).
 *
 * A page's sales are never listed: each is read from a payment the wallet received, so that the
 * owner's work is bounded by its payments, whatever is published.
 */

/** A sale that bears a page's mark: its key (its declaration's or its lease's), and that page. */
export type PageClaim = { saleKey: Uint8Array; page: PageTerms };

/** A page's sale, its link checked. */
export type PageSale = {
  /** Hex: its link's author, which names it. */
  id: string;
  saleKey: Uint8Array;
  page: PageTerms;
  /** As its link tells it, or the owner's final version once there is one. */
  sale: SharedSale;
  /** That copy. */
  event: NostrEvent;
  /** The account's relays, where it was read. */
  relays: readonly string[];
};

/** How far ahead of the wallet's date of its payment a customer's clock may date a sale. */
const CLOCK_MARGIN_SECONDS = 300;

/** Tells whether a link is a sale of a payment page of `team` (above). */
function pageSaleCheck(
  team: TeamKeys,
  lightningAddress: string | null
): (sale: SharedSale, author: string, page: PageTerms) => boolean {
  const owner = deriveLinkOwner(team).publicKey;
  const registryKey = bytesToHex(deriveRegistryKey(team));
  const issueKey = deriveIssueKey(team);
  return (sale, author, page) =>
    sale.version === PAYMENT_LINK_VERSION &&
    sale.card === undefined &&
    sale.owner === owner &&
    bytesToHex(sale.registryKey) === registryKey &&
    // Settled by the owner, it stays the page's once the business's address changed.
    (sale.final !== null ||
      lightningAddress === null ||
      sale.lightningAddress === lightningAddress) &&
    sale.taker === takerTag(derivePageKeys(pageSecretKey(team, page.id)).takerKey, author) &&
    sale.fiat.currency === page.currency &&
    sale.fiat.digits === page.digits &&
    (page.amount === null || sale.fiat.minor === page.amount) &&
    (sale.onchainAddress === null ||
      isIssuedAddress(issueKey, page.id, sale.onchainAddress, sale.onchainTag ?? ""));
}

/**
 * The sales of `claims` (by registry identity: the author of their declarations and leases) that
 * are their page's, as their links on `relays` tell them, with the owner's final version once there
 * is one. A link a majority of the relays answered without, or one that does not conform, gives
 * none. Null without a majority's answer: nothing can be told.
 */
export async function readPageSales(
  team: TeamKeys,
  claims: ReadonlyMap<string, PageClaim>,
  relays: readonly string[] = currentRelays()
): Promise<Map<string, PageSale> | null> {
  const sales = new Map<string, PageSale>();
  if (claims.size === 0) return sales;
  const links = [...claims].map(([author, { saleKey, page }]) => ({
    sale: author,
    page,
    author: pageSaleAuthor(saleKey).publicKey,
    key: saleKey,
    owner: deriveLinkOwner(team).publicKey
  }));
  const network = invoiceNetwork();
  const alive = () => areTeamKeysUsable(team);
  const least = majority(relays.length);
  const [copies, finals, profile] = await Promise.all([
    fetchLinkCopies(links, network, relays, alive, least),
    fetchOwnerFinalCopies(links, network, relays, alive, least),
    getTerminalProfile()
  ]);
  if (copies === null || finals === null) return null;
  const conforms = pageSaleCheck(
    team,
    (profile && "lightningAddress" in profile && profile.lightningAddress) || null
  );
  for (const { sale: author, page, author: id, key: saleKey } of links) {
    const copy = finals.get(id) ?? (copies.get(id) ?? []).reduce<LinkCopy | null>(betterCopy, null);
    if (copy?.link.kind !== "sale" || !conforms(copy.link.sale, author, page)) continue;
    sales.set(author, { id, saleKey, page, sale: copy.link.sale, event: copy.event, relays });
  }
  return sales;
}

/**
 * Whether a payment the wallet received at `paidAt` (`id`: its hash, or its transaction) is the
 * page's `sale`'s: one the owner's final version counted; before it, one received once the sale was
 * made, and lately enough for the owner to settle it still (OWNER_FINALS_LOOKBACK_SECONDS).
 */
export function isPaymentOf({ sale }: PageSale, id: string, paidAt: number, now: number): boolean {
  const { final } = sale;
  if (final === null) {
    return (
      sale.startsAt <= paidAt + CLOCK_MARGIN_SECONDS &&
      now <= paidAt + OWNER_FINALS_LOOKBACK_SECONDS
    );
  }
  return (
    (final.status === "paid" || final.status === "underpaid") &&
    (final.lightning.some(({ decoded }) => decoded.paymentHash === id) ||
      (final.onchain?.transactions.some(({ txid }) => txid === id) ?? false))
  );
}

/**
 * Whether `author`'s sale alone holds a confirmed lease of an address while its own lasts, as
 * `place` tells: the one rule by which "Wallet" tells a deposit's sale (page-deposits.ts) and the
 * owner settles it, so that none is shown waiting for a final version that cannot come. The leases
 * alone tell, with a link or not: a page takes an address only once every lease of it ended. Two
 * that last at once are never both a page's own, and the explorer cannot tell which one a
 * transaction paid. Those ended before, however many, change nothing.
 */
export function holdsAlone(place: AddressLeases | undefined, author: string): boolean {
  const own = place?.leases.find((lease) => lease.confirmed && lease.author === author);
  return (
    own !== undefined &&
    place?.newer === false &&
    place.leases.every(
      (lease) =>
        !lease.confirmed || lease === own || lease.createdAt > own.end || lease.end < own.createdAt
    )
  );
}

/**
 * The transactions the owner's final versions of `sales` (pages' sales, by registry identity)
 * counted, with when each was received (Unix seconds), by sale: an empty one for a sale settled
 * without any, none for a sale without a final version. Only the owner signs them: whatever else is
 * published, a settled sale is found. Null without a majority's answer.
 */
export async function readSettledDeposits(
  team: TeamKeys,
  sales: readonly { author: string; saleKey: Uint8Array }[],
  relays: readonly string[]
): Promise<Map<string, ReadonlyMap<string, number>> | null> {
  const owner = deriveLinkOwner(team).publicKey;
  const links = new Map(
    sales.map(({ author, saleKey }) => [
      pageSaleAuthor(saleKey).publicKey,
      { sale: author, key: saleKey }
    ])
  );
  const finals = await fetchOwnerFinalCopies(
    [...links].map(([author, { key }]) => ({ author, key, owner })),
    invoiceNetwork(),
    relays,
    () => areTeamKeysUsable(team),
    majority(relays.length)
  );
  if (finals === null) return null;
  return new Map(
    [...finals].map(([author, { link }]) => {
      const transactions = (link.kind === "sale" && link.sale.final?.onchain?.transactions) || [];
      return [
        links.get(author)!.sale,
        new Map(
          transactions.map(({ txid, receivedAt }) => [txid, Math.floor(receivedAt / 1000)] as const)
        )
      ];
    })
  );
}

/**
 * Those of `leases` (confirmed, of the mark of `page`, a page's id) whose address the owner gave
 * that page, by registry identity: a link of their sale carries the owner's tag of it, which only
 * the owner makes. The mark alone proves nothing, and the rest of the sale is not looked at: a
 * deposit to such an address is the page's, whoever's sale it paid. Null without a majority's
 * answer.
 */
export async function readIssuedLeases(
  team: TeamKeys,
  leases: readonly { author: string; saleKey: Uint8Array; address: string; page: string }[],
  relays: readonly string[]
): Promise<Set<string> | null> {
  const links = leases.map((lease) => ({
    ...lease,
    sale: lease.author,
    author: pageSaleAuthor(lease.saleKey).publicKey,
    key: lease.saleKey
  }));
  const copies = await fetchLinkCopies(
    links,
    invoiceNetwork(),
    relays,
    () => areTeamKeysUsable(team),
    majority(relays.length)
  );
  if (copies === null) return null;
  const issueKey = deriveIssueKey(team);
  return new Set(
    links.flatMap(({ sale, author, address, page }) =>
      (copies.get(author) ?? []).some(
        ({ link }) =>
          link.kind === "sale" &&
          link.sale.onchainAddress === address &&
          isIssuedAddress(issueKey, page, address, link.sale.onchainTag ?? "")
      )
        ? [sale]
        : []
    )
  );
}

/**
 * The sales `asked` (those "Wallet" shows paid without a final version, finals-wake.ts) for the
 * owner to settle, each checked again, as findOwnerFinalJobs for the links of the team. At once: no
 * device of the business publishes their final version. `tolerance`: the account's, when it settles
 * (never told to a payer). On-chain, the owner vouches only for a payment to an address it gave the
 * page (pageSaleCheck), which this sale alone held (holdsAlone). Null without a majority's answer.
 */
export async function findPageFinalJobs(
  team: TeamKeys,
  asked: readonly AskedPageSale[],
  seats: Pick<Seats, "pages" | "removed">,
  { relays, tolerance }: { relays: readonly string[]; tolerance: number }
): Promise<OwnerFinalJob[] | null> {
  const claims = new Map<string, PageClaim>();
  for (const { sale, saleKey, page: id, paidAt } of asked) {
    const page = pageTaking(id, paidAt, seats);
    if (page) claims.set(sale, { saleKey, page });
  }
  const read = await readPageSales(team, claims, relays);
  if (read === null) return null;
  const open = [...read].filter(([, { sale }]) => sale.final === null);
  const addresses = open.flatMap(([, { sale }]) => sale.onchainAddress ?? []);
  const places =
    addresses.length === 0
      ? new Map<string, AddressLeases>()
      : await ownerLeasesOf(
          { key: deriveRegistryKey(team), reader: deriveRegistryReader(team) },
          addresses,
          invoiceNetwork(),
          { relays }
        );
  if (places === null) return null;
  return open.map(([author, { id, saleKey, sale, event }]) => ({
    id,
    saleKey,
    sale,
    linkEvent: event,
    onchainVerified:
      sale.onchainAddress !== null && holdsAlone(places.get(sale.onchainAddress), author),
    relays,
    tolerance
  }));
}
