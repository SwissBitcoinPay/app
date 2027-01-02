import { REMOVED_SEAT_GRACE_SECONDS } from "@/config/team";
import { deviceChainSources, readChain } from "@/features/onchain/explorer";
import { OWNER_FINALS_LOOKBACK_SECONDS } from "@/features/payment-link/owner-finals";
import {
  holdsAlone,
  isPaymentOf,
  readIssuedLeases,
  readPageSales,
  readSettledDeposits,
  type PageClaim
} from "@/features/payment-link/page-sales";
import type { ReceivedDeposit } from "@/features/settings/declarations-copy";
import { invoiceNetwork } from "@/features/terminal/invoice";
import { getBreezNetwork } from "@/lib/breez/config";
import { logFailure } from "@/lib/log/log";
import { parseTaprootAddress } from "@/lib/onchain/address";
import { fetchBroadcastTime } from "@/lib/onchain/broadcast-time";
import { fetchTxAddresses } from "@/lib/onchain/esplora";
import { derivePageKeys } from "@/lib/payment-link/page";
import { fetchPageLots } from "@/lib/payment-link/page-lot";
import { nowUnix } from "@/lib/rates/snapshot";
import { ownerLeasesOf, type AddressLeases, type OwnerLease } from "@/lib/registry/onchain";
import {
  deriveRegistryKey,
  deriveRegistryReader,
  pageSecretKey,
  usableTeamKeys,
  type TeamKeys
} from "@/lib/team/keys";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";

import type { ActivityBy, DeclaredSale } from "./model";
import { MAX_PAGE_CLAIMS, pageDeclaredSale } from "./page-links";
import { keepReadDeposits, readDepositsOf, type ReadDeposit } from "./read-deposits";
import { pageTaking, type Seats, type takerResolver } from "./takers";

/*
 * Which payment page's sale a deposit of the wallet paid (src/features/payment-link/page-sales.ts).
 * A deposit names its transaction, and no server of the business saw it: the explorer gives the
 * addresses the transaction paid, the registry the leases the page's customers took of them
 * (src/lib/registry/onchain.ts). A settled sale is the one whose owner's final version names the
 * transaction. An address serves again once a lease ended unpaid: an open sale is the one whose
 * lease lasted when the transaction was broadcast. Its link must conform, name that very address
 * and carry the owner's tag of it. Whoever opens a page can write such a lease: when two lasted at
 * once, the deposit counts for no sale (holdsAlone), as for the owner who settles it.
 *
 * A deposit whose sale is not told is its page's all the same, once the owner's tag proves that it
 * gave that page the address (readIssuedLeases): what it received, and no more.
 *
 * The explorer is asked for a deposit alone, never for a page, a lease or an opening: only when a
 * page's sale may have taken the address it paid (takingsOf), and once per transaction on a device
 * (read-deposits.ts).
 *
 * A source that does not answer tells nothing: the deposit is asked again.
 */

/** A transaction that pays more addresses than this (an exchange's batch) is not looked into. */
const MAX_ADDRESSES = 200;

/** Transactions asked of the explorer at once. */
const READS_AT_ONCE = 5;

/** After BlockCypher failed, it is not asked again for this long (100 requests an hour). */
const TIME_RETRY_MS = 5 * 60 * 1000;

/**
 * A deposit not credited yet is dated from the start of the day it is read on (receivedDeposits,
 * useActivity.ts): the lease it paid may be this much later.
 */
const DATE_MARGIN_SECONDS = 24 * 3600;

/** How long after a page was removed a deposit may still be one of its sales'. */
const REMOVED_PAGE_SECONDS = REMOVED_SEAT_GRACE_SECONDS + 30 * 24 * 3600;

let timeFailedAt: number | null = null;

/** Tests only. */
export function resetPageDeposits(): void {
  timeFailedAt = null;
}

/** The payment page a deposit paid an address of. */
export type DepositPage = Extract<ActivityBy, { kind: "page" }>;

/**
 * When the sales of `seats`' pages may have taken an address: `may` tells whether one a deposit
 * dated `at` paid can be a page's. From the leases of the addresses in the pages' lots; an address
 * that left its lot, paid, tells none any more: any deposit since the page was made may have paid
 * it, as one to a page removed since, its lot emptied. `lots`: the addresses in them. Null without
 * a majority's answer.
 */
async function takingsOf(
  team: TeamKeys,
  { pages, removed }: Pick<Seats, "pages" | "removed">,
  relays: readonly string[]
): Promise<{ may: (at: number) => boolean; lots: ReadonlySet<string> } | null> {
  const states = await fetchPageLots(
    team,
    pages.map(({ id }) => ({ id, keys: derivePageKeys(pageSecretKey(team, id)) })),
    getBreezNetwork(),
    {
      relays,
      channel: "account",
      timeoutMs: TEAM_TIMEOUT_MS.background,
      authKey: usableTeamKeys(team).secretKey
    }
  );
  if (states === null) return null;
  const addressesOf = (id: string) => states.get(id)?.newest?.value.addresses ?? [];
  const lots = new Set(pages.flatMap(({ id }) => addressesOf(id)));
  const places = await leasesOf(team, [...lots], relays);
  if (places === null) return null;
  const since = pages.flatMap(({ id, createdAt }) => {
    const state = states.get(id);
    if (state?.newer || state?.newest?.value.paid) return [createdAt];
    return addressesOf(id).flatMap((address) => {
      const place = places.get(address);
      if (place?.newer) return [createdAt];
      return (place?.leases ?? []).map((lease) => Math.max(createdAt, lease.createdAt));
    });
  });
  const gone = removed.filter(({ role }) => role === "page");
  return {
    lots,
    may: (at) =>
      since.some((taken) => taken <= at + DATE_MARGIN_SECONDS) ||
      gone.some(
        (page) =>
          page.since <= at + DATE_MARGIN_SECONDS && at <= page.removedAt + REMOVED_PAGE_SECONDS
      )
  };
}

/** ownerLeasesOf `addresses`, without a read for none. */
async function leasesOf(
  team: TeamKeys,
  addresses: readonly string[],
  relays: readonly string[]
): Promise<Map<string, AddressLeases> | null> {
  if (addresses.length === 0) return new Map();
  return ownerLeasesOf(
    { key: deriveRegistryKey(team), reader: deriveRegistryReader(team) },
    addresses,
    invoiceNetwork(),
    { relays }
  );
}

/**
 * The addresses `txids` paid, as the explorer tells them, `most` transactions at most, and no
 * further once it fails: those left are read another time.
 */
async function readAddresses(
  txids: readonly string[],
  most: number
): Promise<Map<string, ReadDeposit>> {
  const read = new Map<string, ReadDeposit>();
  const unread = txids.slice(0, most);
  if (unread.length === 0) return read;
  const sources = await deviceChainSources();
  for (let start = 0; start < unread.length; start += READS_AT_ONCE) {
    const told = await Promise.all(
      unread.slice(start, start + READS_AT_ONCE).map(async (txid) => {
        try {
          const paid = await readChain(sources, (api) => fetchTxAddresses(api, txid));
          // A page's addresses are taproot ones, as every deposit address of the wallet.
          const addresses = paid.flatMap(
            (address) => parseTaprootAddress(address, invoiceNetwork()) ?? []
          );
          const many = addresses.length > MAX_ADDRESSES;
          read.set(txid, { addresses: many ? [] : addresses, sentAt: null, settled: many });
          return true;
        } catch (error) {
          logFailure("Reading the addresses a deposit paid failed", error);
          return false;
        }
      })
    );
    if (told.includes(false)) break;
  }
  return read;
}

/** When `txid` was broadcast (Unix seconds); null while that is not known. */
async function broadcastAt(txid: string): Promise<number | null> {
  if (timeFailedAt !== null && Date.now() - timeFailedAt < TIME_RETRY_MS) return null;
  try {
    // Listed by the wallet: mined, mempool.space no longer tells.
    const at = await fetchBroadcastTime(txid, { inMempool: false, waitForMempool: false });
    return at === null ? null : Math.floor(at / 1000);
  } catch (error) {
    timeFailedAt = Date.now();
    logFailure("Reading when a deposit was broadcast failed", error);
    return null;
  }
}

/**
 * The payment pages' sales `deposits` paid, by txid (none without any), among `seats`' pages,
 * `takerOf` telling a lease's mark (takerResolver); `pages`, the page of each deposit to an address
 * the owner gave one, when its sale is not told; `retry`, those not decided this time.
 * `explorerReads`: how many transactions the explorer is asked at most, the others left for another
 * time.
 */
export async function readPageDeposits(
  team: TeamKeys,
  deposits: readonly ReceivedDeposit[],
  {
    seats,
    takerOf,
    relays,
    explorerReads = Number.POSITIVE_INFINITY,
    now = nowUnix()
  }: {
    seats: Pick<Seats, "pages" | "removed">;
    takerOf: ReturnType<typeof takerResolver>;
    relays: readonly string[];
    explorerReads?: number;
    now?: number;
  }
): Promise<{
  sales: Map<string, DeclaredSale[]>;
  pages: Map<string, DepositPage>;
  retry: string[];
}> {
  const sales = new Map<string, DeclaredSale[]>();
  const pages = new Map<string, DepositPage>();
  const retry = new Set<string>();
  const result = () => ({ sales, pages, retry: [...retry] });
  const pagesSince = Math.min(
    ...seats.pages.map(({ createdAt }) => createdAt),
    ...seats.removed.flatMap(({ role, since }) => (role === "page" ? [since] : []))
  );
  // None without a page, nor received before the first one.
  const asked = deposits.filter(({ at }) => pagesSince <= at + DATE_MARGIN_SECONDS);
  if (asked.length === 0) return result();
  const before = await readDepositsOf(team);
  const unsettled = asked.filter(({ txid }) => !before.get(txid)?.settled);
  const takings = unsettled.length === 0 ? null : await takingsOf(team, seats, relays);
  // Nothing tells yet whether a page's sale may have taken their addresses: the explorer waits.
  if (takings === null) for (const { txid } of unsettled) retry.add(txid);
  const possible = takings === null ? [] : unsettled.filter(({ at }) => takings.may(at));
  const read = new Map([
    ...before,
    ...(await readAddresses(
      possible.flatMap(({ txid }) => (before.has(txid) ? [] : [txid])),
      explorerReads
    ))
  ]);
  const looked = new Set(possible.map(({ txid }) => txid));
  const known = asked.flatMap(({ txid, at }) => {
    const deposit = read.get(txid);
    if (!deposit && looked.has(txid)) retry.add(txid);
    return deposit && (deposit.settled || looked.has(txid)) ? [{ txid, at, deposit }] : [];
  });
  const places = await leasesOf(
    team,
    known.flatMap(({ deposit }) => deposit.addresses),
    relays
  );
  if (places === null) {
    for (const { txid } of known) retry.add(txid);
    // Not asked again while the app runs.
    await keepReadDeposits(team, new Map(known.map(({ txid, deposit }) => [txid, deposit])));
    return result();
  }
  // Kept on the device: the addresses a page or a lease holds, alone of use from now on.
  const kept = new Map<string, ReadDeposit>();
  for (const { txid, deposit } of known) {
    if (deposit.settled && before.has(txid)) continue;
    const addresses = deposit.addresses.filter((address) => {
      const place = places.get(address);
      return takings?.lots.has(address) || place?.newer || (place?.leases.length ?? 0) > 0;
    });
    kept.set(txid, { ...deposit, addresses, settled: true });
  }
  await keepReadDeposits(team, kept);

  const candidates = known.flatMap(({ txid, at, deposit }) => {
    const found = deposit.addresses.flatMap((address) => places.get(address) ?? []);
    const held = found.flatMap((place) =>
      place.leases.flatMap((lease) => {
        const taker = lease.confirmed ? takerOf(lease.taker, lease.author) : null;
        return taker?.kind === "page" ? [{ lease, place, page: taker.id }] : [];
      })
    );
    // A lease of a newer format may hold it: a newer app tells.
    if (held.length === 0 && found.some(({ newer }) => newer)) retry.add(txid);
    return held.length === 0 ? [] : [{ txid, at, held, deposit: kept.get(txid) ?? deposit }];
  });
  const settled = await readSettledDeposits(
    team,
    candidates.flatMap(({ held }) => held.map(({ lease }) => lease)),
    relays
  );
  if (settled === null) {
    for (const { txid } of candidates) retry.add(txid);
    return result();
  }
  const claims = new Map<string, PageClaim>();
  const claimed: { txid: string; paidAt: number; lease: OwnerLease }[] = [];
  for (const { txid, at, held, deposit } of candidates) {
    // Settled: the owner's final version names the transaction, and tells when it came.
    let paid = held.flatMap((each) => {
      const paidAt = settled.get(each.lease.author)?.get(txid);
      return paidAt === undefined ? [] : [{ ...each, paidAt }];
    });
    if (paid.length === 0) {
      const open = held.filter(({ lease }) => !settled.has(lease.author));
      // Too old for the owner to settle it: no sale's, without asking when it was sent.
      if (open.length === 0 || at + OWNER_FINALS_LOOKBACK_SECONDS < now) continue;
      const paidAt = deposit.sentAt ?? (await broadcastAt(txid));
      if (paidAt === null) {
        retry.add(txid);
        continue;
      }
      if (deposit.sentAt === null) {
        await keepReadDeposits(team, new Map([[txid, { ...deposit, sentAt: paidAt }]]));
      }
      paid = open
        .filter(
          ({ lease, place }) =>
            lease.createdAt <= paidAt && paidAt <= lease.end && holdsAlone(place, lease.author)
        )
        .map((each) => ({ ...each, paidAt }));
    }
    if (paid.length > MAX_PAGE_CLAIMS) continue;
    for (const { lease, page: id, paidAt } of paid) {
      const page = pageTaking(id, paidAt, seats);
      if (!page) continue;
      claims.set(lease.author, { saleKey: lease.saleKey, page });
      claimed.push({ txid, paidAt, lease });
    }
  }
  const told = await readPageSales(team, claims, relays);
  for (const { txid, paidAt, lease } of claimed) {
    if (told === null) {
      retry.add(txid);
      continue;
    }
    const found = told.get(lease.author);
    if (
      found &&
      (found.sale.final !== null || found.sale.onchainAddress === lease.address) &&
      isPaymentOf(found, txid, paidAt, now)
    ) {
      sales.set(txid, [
        ...(sales.get(txid) ?? []),
        { ...pageDeclaredSale(lease.author, found, paidAt), paidAt }
      ]);
    }
  }
  // Those no sale tells, or two: of the page their address was given to.
  const left = candidates.filter(({ txid }) => !retry.has(txid) && sales.get(txid)?.length !== 1);
  const issued = await readIssuedLeases(
    team,
    left.flatMap(({ held }) => held.map(({ lease, page }) => ({ ...lease, page }))),
    relays
  );
  for (const { txid, held } of left) {
    if (issued === null) {
      retry.add(txid);
      continue;
    }
    const given = new Set(
      held.flatMap(({ lease, page }) => (issued.has(lease.author) ? page : []))
    );
    // One that paid two pages is neither's.
    const [id] = given.size === 1 ? given : [];
    const page =
      seats.pages.find((each) => each.id === id) ??
      seats.removed.find((each) => each.role === "page" && each.id === id);
    if (page) pages.set(txid, { kind: "page", id: page.id, name: page.name });
  }
  return result();
}
