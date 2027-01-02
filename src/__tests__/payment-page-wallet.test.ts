import { bytesToHex } from "@noble/hashes/utils.js";

import { DEFAULT_RELAYS } from "@/config/relays";
import { REMOVED_SEAT_GRACE_SECONDS } from "@/config/team";
import { readDeclarations } from "@/features/activity/load";
import {
  awaitsPageLink,
  ownerActivity,
  pageLinksOf,
  type DeclaredSale
} from "@/features/activity/model";
import { statusKey } from "@/features/activity/format";
import { resetPageDeposits } from "@/features/activity/page-deposits";
import { MAX_PAGE_CLAIMS } from "@/features/activity/page-links";
import { readOnchainSales, type OnchainSales } from "@/features/activity/onchain-sales";
import { resetReadDeposits } from "@/features/activity/read-deposits";
import { NO_SEATS, type Seats } from "@/features/activity/takers";
import { publishOwnerFinal } from "@/features/payment-link/owner-finals";
import { findPageFinalJobs } from "@/features/payment-link/page-sales";
import { exportRows } from "@/features/wallet/export/rows";
import type { Settlement } from "@/features/terminal/useSale";
import {
  publishTerminalProfile,
  resetTerminalProfileCache
} from "@/features/terminal/profile-cache";
import type { WalletPayment } from "@/lib/breez/types";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import type { Invoice } from "@/lib/lightning/lnurl";
import { publishToRelays } from "@/lib/nostr/pool";
import { finalPayload } from "@/lib/payment-link/final";
import {
  createPaymentLink,
  finalLinkEvent,
  publishLinkEvent,
  publishPaymentLink,
  saleLinkAddress
} from "@/lib/payment-link/link";
import { derivePageKeys, pageSaleAuthor } from "@/lib/payment-link/page";
import { pageLotEvent } from "@/lib/payment-link/page-lot";
import type { PaymentLinkPayload } from "@/lib/payment-link/payload";
import { leaseEvent } from "@/lib/registry/onchain";
import { declarationEvent, saleRegistry, takerTag } from "@/lib/registry/registry";
import {
  deriveBusinessRegistry,
  deriveIssueKey,
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveTeamKeys,
  pageSecretKey
} from "@/lib/team/keys";
import { issueTag } from "@/lib/team/onchain-lot";
import { pageSeat, type PaymentPage } from "@/lib/team/roster";
import type { TerminalProfile } from "@/lib/terminal/model";

import { taprootAddress } from "../../jest/bitcoin";
import type * as FileSystemFake from "../../jest/expo-file-system";
import { makeInvoice, metadataHash, preimagePair } from "../../jest/lightning";
import type * as MempoolFake from "../../jest/mempool";
import type * as RelaysFake from "../../jest/nostr-relays";
import { fewestDownOf } from "../../jest/relay-lists";

/*
 * The sales of the payment pages in the owner's "Wallet" (page-sales.ts, page-links.ts,
 * page-deposits.ts). Whoever opens a page holds all it takes to write a sale, its declarations and
 * its leases, with the page's mark: each test is what such a customer may publish.
 */

// Mainnet: invoices of "bc" (the app config has no network under Jest).
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const team = deriveTeamKeys(new Uint8Array(32).fill(5));
const NOW = Math.floor(Date.now() / 1000);
/** Ten minutes past an hour, hours ago: the sales start, their point is that hour's. */
const HOUR = NOW - (NOW % 3600) - 4 * 3600;
const START = HOUR + 630;
const END = START + 600;
const ADDRESS = "sattleme02c6047f94@breez.tips";
const METADATA = `[["text/plain","Fine Bakery"],["text/identifier","${ADDRESS}"]]`;
/** Worth 49 000 sats at 50 000 CHF. */
const FIAT = { minor: 2450, digits: 2, currency: "CHF" };

const pageOf = (fill: string, over: Partial<PaymentPage> = {}): PaymentPage => ({
  id: fill.repeat(16),
  name: "Workshop",
  createdAt: START - 86_400,
  currency: "CHF",
  digits: 2,
  amount: null,
  ...over
});
const workshop = pageOf("a1");
const fixed = pageOf("b2", { name: "Entrance", amount: 2450 });
const seats: Seats = { ...NO_SEATS, pages: [workshop, fixed] };

const keyOf = (n: number) => new Uint8Array(32).fill(n);
const registryOf = (saleKey: Uint8Array) => saleRegistry(deriveBusinessRegistry(team), saleKey);
const authorOf = (saleKey: Uint8Array) => registryOf(saleKey).saleKeys.nostr.publicKey;
const markOf = (page: PaymentPage, saleKey: Uint8Array) =>
  takerTag(derivePageKeys(pageSecretKey(team, page.id)).takerKey, authorOf(saleKey));
const tagOf = (page: PaymentPage, address: string) =>
  issueTag(deriveIssueKey(team), page.id, address);

function invoice(n: number): Invoice {
  const { paymentHash } = preimagePair(n);
  const pr = makeInvoice({
    amountMsat: 49_000_000n,
    paymentHash,
    descriptionHash: metadataHash(METADATA),
    timestamp: START,
    expirySeconds: 600
  });
  return { pr, decoded: decodeBolt11(pr)!, verifyUrl: `https://breez.tips/verify/${paymentHash}` };
}
const hashOf = (n: number) => invoice(n).decoded.paymentHash;

const CALL = { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 } as const;

/** Declares payment `n` for the sale of `saleKey`, with the mark of `page`. */
const declare = (saleKey: Uint8Array, n: number, page: PaymentPage) =>
  publishToRelays(
    declarationEvent(
      { ...registryOf(saleKey), taker: markOf(page, saleKey) },
      invoice(n),
      // Never what the sale is told by: its link is.
      { fiat: { ...FIAT, minor: 1 }, note: "Declared" },
      START
    ),
    { ...CALL, authKey: registryOf(saleKey).saleKeys.nostr.secretKey }
  );

/** A customer's sale of `page`, its link published as the page's own app makes it. */
async function pageSale(
  sale: number,
  over: Partial<PaymentLinkPayload> = {},
  page: PaymentPage = workshop
) {
  const saleKey = keyOf(sale);
  const payload: PaymentLinkPayload = {
    version: 3,
    businessName: "Fine Bakery",
    lightningAddress: ADDRESS,
    fiat: FIAT,
    note: "For Anna",
    onchainAddress: null,
    endsAt: END,
    registryKey: bytesToHex(deriveRegistryKey(team)),
    registryReader: deriveRegistryReader(team).publicKey,
    owner: deriveLinkOwner(team).publicKey,
    taker: markOf(page, saleKey),
    ...over
  };
  const link = createPaymentLink(
    payload,
    "https://web.example",
    START,
    saleKey,
    DEFAULT_RELAYS,
    pageSaleAuthor(saleKey)
  );
  await publishPaymentLink(link);
  return { link, saleKey };
}

/** The sales "Wallet" reads for payment `n`, received at `at`. */
async function told(n: number, { at = START + 120, among = seats } = {}) {
  const found = await readDeclarations(team, [hashOf(n)], among, [], new Map([[hashOf(n), at]]));
  return found!.get(hashOf(n))!;
}

const payment = (over: Partial<WalletPayment>): WalletPayment => ({
  id: "p1",
  direction: "receive",
  status: "completed",
  amountSats: 49_000n,
  feeSats: 0n,
  timestamp: START + 120,
  network: "lightning",
  ...over
});

/** The rows of payment `n`, `declared` being what was read of it. */
const rows = (n: number, declared: DeclaredSale[]) =>
  ownerActivity({
    payments: [payment({ paymentHash: hashOf(n) })],
    declarations: new Map([[hashOf(n), declared]]),
    links: [],
    sales: [],
    now: START + 200
  });

const paidBy = (n: number): Settlement => ({
  status: "paid",
  received: 49_000n,
  accepted: false,
  due: 49_000n,
  point: { hour: HOUR, rate: 50_000 },
  lightning: [{ invoice: invoice(n), preimage: preimagePair(n).preimage }],
  onchain: null,
  finalFrom: START + 120
});

/** The jobs of the sales `declared` tells, as "Wallet" asks the finalizer for them. */
const jobsOf = (declared: readonly DeclaredSale[], tolerance = 0, among = seats) =>
  findPageFinalJobs(
    team,
    declared.map(({ author, key, link }) => ({
      id: link!.id,
      sale: author,
      saleKey: key!,
      page: link!.page!.id,
      paidAt: link!.page!.paidAt
    })),
    among,
    { relays: DEFAULT_RELAYS, tolerance }
  );

beforeEach(() => {
  relays.resetRelays();
  mempool.resetMempool();
  fileSystem.resetFileSystem();
  resetReadDeposits();
  resetPageDeposits();
  publishTerminalProfile({ lightningAddress: ADDRESS } as unknown as TerminalProfile);
});

afterEach(() => {
  resetTerminalProfileCache();
  jest.restoreAllMocks();
});

describe("a payment page's sale paid over Lightning", () => {
  it("is told by its link, confirming, then paid by the owner's final version", async () => {
    const { link, saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);

    const open = await told(1);
    expect(open).toEqual([
      expect.objectContaining({
        author: authorOf(saleKey),
        fiat: FIAT,
        note: "For Anna",
        link: expect.objectContaining({ id: link.id, final: null })
      })
    ]);
    const by = { kind: "page", id: workshop.id, name: "Workshop" };
    expect(rows(1, open)).toEqual([
      expect.objectContaining({
        source: "page",
        state: "unconfirmed",
        fiat: FIAT,
        note: "For Anna",
        sats: 49_000n,
        by
      })
    ]);

    const jobs = (await jobsOf(open, 100))!;
    expect(jobs).toEqual([
      expect.objectContaining({ id: link.id, saleKey, tolerance: 100, onchainVerified: false })
    ]);
    expect(await publishOwnerFinal(team, jobs[0]!, paidBy(1), START + 130)).toBe("published");

    const settled = await told(1);
    expect(settled[0]?.link?.final).toMatchObject({ status: "paid", lightning: [hashOf(1)] });
    expect(rows(1, settled)).toEqual([
      expect.objectContaining({ source: "page", state: null, by })
    ]);
    // Nothing left to settle.
    expect(await jobsOf(settled)).toEqual([]);
    // Settled, it stays the page's once the business's Lightning address changed.
    publishTerminalProfile({ lightningAddress: "new@breez.tips" } as unknown as TerminalProfile);
    expect(await told(1)).toHaveLength(1);
  });

  it("is a reception when its link does not conform to its page", async () => {
    const cases: [Partial<PaymentLinkPayload>, PaymentPage][] = [
      // Another currency, or its digits; a fixed price not respected.
      [{ fiat: { ...FIAT, currency: "EUR" } }, workshop],
      [{ fiat: { ...FIAT, digits: 0 } }, workshop],
      [{ fiat: { ...FIAT, minor: 2449 } }, fixed],
      // Another page's mark in the link, or none.
      [{ taker: markOf(fixed, keyOf(3)) }, workshop],
      [{ taker: undefined }, workshop],
      // Another business, or its Lightning address.
      [{ lightningAddress: "other@breez.tips" }, workshop],
      [{ owner: "79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798" }, workshop],
      [{ registryKey: "ab".repeat(32) }, workshop],
      // An address the owner never gave the page: no tag, or one it made up, or another page's.
      [{ onchainAddress: taprootAddress(1) }, workshop],
      [{ onchainAddress: taprootAddress(1), onchainTag: "0a".repeat(8) }, workshop],
      [{ onchainAddress: taprootAddress(1), onchainTag: tagOf(fixed, taprootAddress(1)) }, workshop]
    ];
    for (const [over, page] of cases) {
      relays.resetRelays();
      const { saleKey } = await pageSale(3, over, page);
      await declare(saleKey, 3, page);
      const declared = await told(3);
      expect([over, declared]).toEqual([over, []]);
      expect(rows(3, declared)).toEqual([expect.objectContaining({ source: "receive", by: null })]);
    }
    relays.resetRelays();
    const { saleKey } = await pageSale(3, {}, fixed);
    await declare(saleKey, 3, fixed);
    expect(await told(3)).toHaveLength(1);
  });

  it("counts for a removed page up to its removal and its grace", async () => {
    const { saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);
    const at = START + 120;
    const removedOn = (removedAt: number): Seats => ({
      ...NO_SEATS,
      removed: [{ ...pageSeat(workshop), removedAt }]
    });
    const before = removedOn(at - REMOVED_SEAT_GRACE_SECONDS);
    const after = removedOn(at - REMOVED_SEAT_GRACE_SECONDS - 1);
    const declared = await told(1, { among: before });
    expect(rows(1, declared)).toEqual([expect.objectContaining({ source: "page" })]);
    expect(await jobsOf(declared, 0, before)).toHaveLength(1);
    expect(await told(1, { among: after })).toEqual([]);
    expect(await jobsOf(declared, 0, after)).toEqual([]);
    // Of no page of the business: nobody's mark.
    expect(rows(1, await told(1, { among: NO_SEATS }))).toEqual([
      expect.objectContaining({ source: "receive" })
    ]);
  });

  it("is a reception without its link, and told nothing while its link is unread", async () => {
    await declare(keyOf(1), 1, workshop);
    expect(await told(1)).toEqual([]);

    const { saleKey } = await pageSale(2);
    await declare(saleKey, 2, workshop);
    // The declarations are read, the link by fewer than a majority.
    const down = fewestDownOf(DEFAULT_RELAYS);
    for (const relay of down) relays.failingTags.set(relay, new Set([saleLinkAddress(saleKey)]));
    const unread = await told(2);
    expect(unread.map(awaitsPageLink)).toEqual([true]);
    // Shown meanwhile, it is nobody's sale; and "Wallet" reads it again.
    expect(rows(2, unread)).toEqual([expect.objectContaining({ source: "receive", by: null })]);
    relays.failingTags.clear();
    expect((await told(2)).map(awaitsPageLink)).toEqual([false]);
  });

  it("counts for none when two sales claim the payment, until one is settled with it", async () => {
    const first = await pageSale(1);
    const second = await pageSale(2, { note: "For Bob" });
    await declare(first.saleKey, 1, workshop);
    await declare(second.saleKey, 1, workshop);
    const declared = await told(1);
    expect(declared).toHaveLength(2);
    expect(rows(1, declared)).toEqual([expect.objectContaining({ source: "receive" })]);
    expect(
      pageLinksOf({
        payments: [payment({ paymentHash: hashOf(1) })],
        declarations: new Map([[hashOf(1), declared]])
      })
    ).toEqual([]);

    // The owner settled the first one before the second declared it.
    const [job] = (await jobsOf(declared.filter(({ author }) => author === authorOf(keyOf(1)))))!;
    expect(await publishOwnerFinal(team, job!, paidBy(1), START + 130)).toBe("published");
    expect(rows(1, await told(1))).toEqual([
      expect.objectContaining({ source: "page", note: "For Anna", state: null })
    ]);
  });

  it("gives a payment to none of more sales than are read for one", async () => {
    const { saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);
    for (let sale = 2; sale <= MAX_PAGE_CLAIMS; sale += 1) await declare(keyOf(sale), 1, workshop);
    // Theirs have no link: the one that conforms is told.
    expect(await told(1)).toHaveLength(1);
    await declare(keyOf(MAX_PAGE_CLAIMS + 1), 1, workshop);
    expect(await told(1)).toEqual([]);
  });

  it("is not a payment older than the sale, which its customer could name afterwards", async () => {
    const { saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);
    expect(await told(1, { at: START - 301 })).toEqual([]);
    expect(await told(1, { at: START - 300 })).toHaveLength(1);
  });

  it("is never paid by a final version its customer signed", async () => {
    const { link, saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);
    const { lightning, ...settlement } = paidBy(1);
    const final = finalPayload({
      ...settlement,
      status: "paid",
      lightning: lightning.map(({ invoice: paid, preimage }) => ({ invoice: paid.pr, preimage })),
      link: link.id
    });
    await publishLinkEvent(finalLinkEvent(link, START, final, START + 130), link.secretKey);
    const declared = await told(1);
    // Its link went with it (one event per address): nothing tells the sale any more.
    expect(declared.filter((sale) => sale.link?.final)).toEqual([]);
    expect(rows(1, declared).some(({ source, state }) => source === "page" && !state)).toBe(false);
  });

  it("never tells a payment its owner's final version did not count", async () => {
    const { saleKey } = await pageSale(1);
    await declare(saleKey, 1, workshop);
    const [job] = (await jobsOf(await told(1)))!;
    await publishOwnerFinal(team, job!, paidBy(1), START + 130);
    // Another payment of the business, declared for the same sale.
    await declare(saleKey, 2, workshop);
    expect(await told(2)).toEqual([]);
  });
});

describe("a payment page's sale paid on-chain", () => {
  const address = taprootAddress(7);
  const lent = { onchainAddress: address, onchainTag: tagOf(workshop, address) };

  /** The owner's lot of `page`. */
  const lot = (page: PaymentPage, addresses: string[], over: { paid?: true } = {}, at = START) =>
    publishToRelays(
      pageLotEvent(team, derivePageKeys(pageSecretKey(team, page.id)), {
        addresses,
        tags: addresses.map((each) => tagOf(page, each)),
        updatedAt: at,
        ...over
      }),
      CALL
    );

  /**
   * The lease the customer's page takes of `address`, one of the lot of `workshop`, for the sale of
   * `saleKey`.
   */
  const lease = async (
    saleKey: Uint8Array,
    { createdAt = START, expiresAt = END, confirmed = true, page = workshop, at = address } = {}
  ) => {
    await lot(workshop, [address]);
    await publishToRelays(
      leaseEvent(
        { ...registryOf(saleKey), taker: markOf(page, saleKey) },
        { address: at, sats: 49_000n, invoice: null, createdAt, expiresAt, confirmed },
        { fiat: { ...FIAT, minor: 1 }, note: "Leased" },
        createdAt
      ),
      CALL
    );
  };

  /** A deposit of the wallet, broadcast at `sentAt` to `to`. */
  function deposit(sentAt = START + 120, to = address, sats = 49_000n) {
    const txid = mempool.pay(to, sats);
    mempool.chain.txs.at(-1)!.receivedAt = sentAt * 1000;
    mempool.mine(3);
    return { txid, at: sentAt + 1800 };
  }

  const read = (deposits: { txid: string; at: number }[], among = seats) =>
    readOnchainSales(team, deposits, { seats: among, relays: DEFAULT_RELAYS });

  const paidOnchain = (txid: string, sats: bigint): Settlement => ({
    status: "paid",
    received: sats,
    accepted: sats < 49_000n,
    due: 49_000n,
    point: { hour: HOUR, rate: 50_000 },
    lightning: [],
    onchain: {
      address,
      transactions: [{ txid, receivedAt: (START + 120) * 1000, sats }],
      sats
    },
    finalFrom: START + 120
  });

  it("is told by the lease that held its address, then settled by the owner", async () => {
    const { link, saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    const { txid, at } = deposit();
    const found = await read([{ txid, at }]);
    expect(found.retry).toEqual([]);
    const open = found.sales.get(txid)!;
    expect(open).toEqual([
      expect.objectContaining({
        author: authorOf(saleKey),
        fiat: FIAT,
        note: "For Anna",
        paidAt: START + 120,
        link: expect.objectContaining({ id: link.id, final: null })
      })
    ]);
    const list = (sales: DeclaredSale[]) =>
      ownerActivity({
        payments: [payment({ network: "bitcoin", txId: txid, timestamp: at })],
        declarations: new Map(),
        onchainSales: new Map([[txid, sales]]),
        links: [],
        sales: [],
        now: NOW
      });
    expect(list(open)).toEqual([
      expect.objectContaining({ source: "page", state: "unconfirmed", fiat: FIAT })
    ]);

    const [job] = (await jobsOf(open))!;
    expect(job).toMatchObject({ onchainVerified: true });
    expect(await publishOwnerFinal(team, job!, paidOnchain(txid, 49_000n), NOW)).toBe("published");
    const settled = (await read([{ txid, at }])).sales.get(txid)!;
    expect(list(settled)).toEqual([expect.objectContaining({ source: "page", state: null })]);
    // Settled, when it was broadcast is the owner's final version's: BlockCypher is not asked.
    expect(mempool.chain.receivedAsked).toEqual([txid]);
  });

  it("is the sale whose lease lasted when it was broadcast, its address used again", async () => {
    const first = await pageSale(1, lent);
    await lease(first.saleKey);
    const second = await pageSale(2, { ...lent, endsAt: END + 2000 });
    await lease(second.saleKey, { createdAt: END + 1400, expiresAt: END + 2000 });
    const early = deposit();
    const late = deposit(END + 1500);
    const between = deposit(END + 1000);
    const found = await read([early, late, between]);
    const authors = ({ txid }: { txid: string }) =>
      found.sales.get(txid)?.map(({ author }) => author);
    expect(authors(early)).toEqual([authorOf(first.saleKey)]);
    expect(authors(late)).toEqual([authorOf(second.saleKey)]);
    expect(authors(between)).toEqual([]);
    const jobs = (await jobsOf([...found.sales.values()].flat()))!;
    expect(jobs.map(({ onchainVerified }) => onchainVerified)).toEqual([true, true]);
  });

  /** The rows of the deposit `txid`, `declared` being what was read of it. */
  const rowsOf = (
    { txid, at }: { txid: string; at: number },
    declared: DeclaredSale[],
    depositPages?: OnchainSales["pages"]
  ) =>
    ownerActivity({
      payments: [payment({ network: "bitcoin", txId: txid, timestamp: at })],
      declarations: new Map(),
      onchainSales: new Map([[txid, declared]]),
      depositPages,
      links: [],
      sales: [],
      now: NOW
    });

  it("is told whatever its address went through, open then settled", async () => {
    const past = MAX_PAGE_CLAIMS + 5;
    for (let n = 1; n <= past; n += 1) {
      const createdAt = START - n * 3600;
      await lease(keyOf(100 + n), { createdAt, expiresAt: createdAt + 600 });
    }
    const { saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    const paid = deposit();
    const open = (await read([paid])).sales.get(paid.txid)!;
    expect(open.map(({ author }) => author)).toEqual([authorOf(saleKey)]);
    const [job] = (await jobsOf(open))!;
    expect(job).toMatchObject({ onchainVerified: true });
    const settlement = paidOnchain(paid.txid, 49_000n);
    expect(await publishOwnerFinal(team, job!, settlement, NOW)).toBe("published");

    // Leases written afterwards for the time of the sale take nothing from it either.
    for (let n = 1; n <= past; n += 1) await lease(keyOf(150 + n));
    resetPageDeposits();
    const settled = (await read([paid])).sales.get(paid.txid)!;
    expect(rowsOf(paid, settled)).toEqual([
      expect.objectContaining({ source: "page", state: null, note: "For Anna" })
    ]);
  });

  const ofWorkshop = { kind: "page", id: workshop.id, name: "Workshop" };

  it("is its page's alone when more sales than one held its address at once", async () => {
    const { saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    for (let n = 1; n <= MAX_PAGE_CLAIMS; n += 1) await lease(keyOf(100 + n));
    const paid = deposit();
    expect(await read([paid])).toEqual({
      sales: new Map([[paid.txid, []]]),
      pages: new Map([[paid.txid, ofWorkshop]]),
      retry: []
    });
  });

  it("is its page's alone, paid once its lease ended", async () => {
    await lease((await pageSale(1, lent)).saleKey);
    const paid = deposit(END + 1000);
    const { sales, pages } = await read([paid]);
    expect([sales.get(paid.txid), pages.get(paid.txid)]).toEqual([[], ofWorkshop]);
  });

  it("stays its page's once the page is removed, whose lot is emptied", async () => {
    await lease((await pageSale(1, lent)).saleKey);
    await lease(keyOf(2));
    const paid = deposit();
    const removedAt = START + 7200;
    await lot(workshop, [], {}, removedAt);
    const gone: Seats = { ...NO_SEATS, removed: [{ ...pageSeat(workshop), removedAt }] };
    expect((await read([paid], gone)).pages.get(paid.txid)).toEqual(ofWorkshop);
    // Long after the removal, no sale of the page: the explorer is not asked.
    const calls = mempool.chain.calls.length;
    const late = deposit(removedAt + 90 * 86_400);
    expect(await read([late], gone)).toMatchObject({ pages: new Map(), retry: [] });
    expect(mempool.chain.calls).toHaveLength(calls);
  });

  it("is never left confirming, its page's without a sale, once another lease held its address", async () => {
    const rivals: [string, () => Promise<unknown>][] = [
      ["without a link", () => lease(keyOf(2))],
      ["with a link", async () => lease((await pageSale(2, lent)).saleKey)],
      // At another moment of the sale than its payment.
      ["in part", () => lease(keyOf(2), { createdAt: START + 300, expiresAt: END + 300 })]
    ];
    for (const [name, publish] of rivals) {
      relays.resetRelays();
      const { saleKey } = await pageSale(1, lent);
      await lease(saleKey);
      const paid = deposit();
      const alone = (await read([paid])).sales.get(paid.txid)!;
      expect([name, alone.length]).toEqual([name, 1]);
      await publish();
      const found = await read([paid]);
      expect([name, found.retry]).toEqual([name, []]);
      const shown = rowsOf(paid, found.sales.get(paid.txid)!, found.pages);
      expect([name, shown]).toEqual([
        name,
        [
          expect.objectContaining({
            source: "page",
            by: ofWorkshop,
            state: null,
            sats: 49_000n,
            fiat: null,
            note: "",
            link: null
          })
        ]
      ]);
      expect([name, statusKey(shown[0]!)]).toEqual([name, "done:received"]);
      // In the export too: what was received, no sale paid.
      expect([name, exportRows(shown, { start: START, end: NOW })]).toEqual([
        name,
        [expect.objectContaining({ kind: "received", sats: 49_000n, item: shown[0] })]
      ]);
      // Asked for before, the owner does not settle it: both tell it by the same rule.
      const [job] = (await jobsOf(alone))!;
      expect([name, job?.onchainVerified]).toEqual([name, false]);
      const settlement = paidOnchain(paid.txid, 49_000n);
      expect(await publishOwnerFinal(team, job!, settlement, NOW)).toBe("failed");
    }
  });

  it("is a reception without the owner's tag, or when its lease or its link name no such sale", async () => {
    const cases: (() => Promise<unknown>)[] = [
      // The tag missing, or false.
      async () => lease((await pageSale(1, { onchainAddress: address })).saleKey),
      async () => lease((await pageSale(1, { ...lent, onchainTag: "0a".repeat(8) })).saleKey),
      // A lease without a link, one never confirmed, one of another page.
      () => lease(keyOf(1)),
      async () => lease((await pageSale(1, lent)).saleKey, { confirmed: false }),
      async () => lease((await pageSale(1, lent)).saleKey, { page: fixed }),
      // A link that names another address of the page, or none.
      async () => {
        const other = taprootAddress(8);
        const own = { onchainAddress: other, onchainTag: tagOf(workshop, other) };
        await lease((await pageSale(1, own)).saleKey);
      },
      async () => lease((await pageSale(1)).saleKey),
      // No lease at all.
      () => pageSale(1, lent)
    ];
    for (const [index, publish] of cases.entries()) {
      relays.resetRelays();
      await publish();
      const paid = deposit();
      const found = await read([paid]);
      expect([index, found.sales.get(paid.txid), found.retry]).toEqual([index, [], []]);
      expect([index, found.pages]).toEqual([index, new Map()]);
    }
  });

  it("accepts a payment short by the account's tolerance at most", async () => {
    const { link, saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    const paid = deposit(START + 120, address, 48_800n);
    const declared = (await read([paid])).sales.get(paid.txid)!;
    // The account's tolerance, never told to the payer: the settler decides with it.
    const [job] = (await jobsOf(declared, 50))!;
    expect(job).toMatchObject({ id: link.id, tolerance: 50, onchainVerified: true });
    expect(await publishOwnerFinal(team, job!, paidOnchain(paid.txid, 48_800n), NOW)).toBe(
      "published"
    );
    const [sale] = (await read([paid])).sales.get(paid.txid)!;
    expect(sale?.link?.final).toMatchObject({ status: "paid", received: 48_800n });
  });

  it("is underpaid beyond the tolerance, as the owner's final version tells", async () => {
    const { saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    const paid = deposit(START + 120, address, 20_000n);
    const declared = (await read([paid])).sales.get(paid.txid)!;
    const [job] = (await jobsOf(declared, 50))!;
    const short: Settlement = {
      ...paidOnchain(paid.txid, 20_000n),
      status: "underpaid",
      accepted: false
    };
    expect(await publishOwnerFinal(team, job!, short, NOW)).toBe("published");
    const [sale] = (await read([paid])).sales.get(paid.txid)!;
    expect(sale?.link?.final).toMatchObject({ status: "underpaid" });
  });

  it("is asked again while a source is silent, never told a reception", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const { saleKey } = await pageSale(1, lent);
    await lease(saleKey);
    const paid = deposit();
    const waits = { retry: [paid.txid] };
    const sources = ["https://mempool.space/api", "https://blockstream.info/api"];
    for (const source of sources) mempool.chain.down.add(source);
    let found = await read([paid]);
    expect(found).toMatchObject(waits);
    expect(found.sales.has(paid.txid)).toBe(false);

    mempool.chain.down.clear();
    mempool.chain.receivedFails = true;
    found = await read([paid]);
    expect(found).toMatchObject(waits);
    expect(found.sales.has(paid.txid)).toBe(false);
    // BlockCypher counts its requests: left alone for a while after a failure.
    mempool.chain.receivedFails = false;
    expect(await read([paid])).toMatchObject(waits);
    expect(mempool.chain.receivedAsked).toHaveLength(1);

    resetPageDeposits();
    for (const relay of fewestDownOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    found = await read([paid]);
    expect(found).toMatchObject(waits);
    relays.unreachable.clear();
    expect((await read([paid])).sales.get(paid.txid)).toHaveLength(1);
  });

  /** As the app's next launch: what is in memory only is gone. */
  const relaunch = () => {
    resetReadDeposits();
    resetPageDeposits();
  };

  it("asks the explorer nothing without a deposit its pages may have taken", async () => {
    const many = Array.from({ length: 20 }, (_, n) =>
      pageOf(`${n + 10}`, { createdAt: START - 30 * 86_400 })
    );
    const among: Seats = { ...NO_SEATS, pages: many };
    for (const [n, page] of many.entries()) {
      const leased = taprootAddress(100 + n);
      await lot(page, [leased, taprootAddress(200 + n)]);
      await lease(keyOf(100 + n), { page, at: leased });
    }
    await read([], among);
    // Received before any lease: nobody's sale.
    const before = deposit(START - 5 * 86_400, taprootAddress(300));
    const found = await read([before], among);
    expect(found).toEqual({ sales: new Map([[before.txid, []]]), pages: new Map(), retry: [] });
    // Without a page, or before the first one.
    const other = deposit();
    await read([other], NO_SEATS);
    await read([{ ...other, at: many[0]!.createdAt - 2 * 86_400 }], among);
    expect([mempool.chain.calls, mempool.chain.receivedAsked]).toEqual([[], []]);
  });

  it("asks the explorer once for a deposit, never again at the next launches", async () => {
    await lease((await pageSale(1, lent)).saleKey);
    const paid = deposit();
    const foreign = deposit(START + 130, taprootAddress(300));
    for (let launch = 1; launch <= 3; launch += 1) {
      relaunch();
      const { sales, pages, retry } = await read([paid, foreign]);
      expect([launch, sales.get(paid.txid)?.length, sales.get(foreign.txid)]).toEqual([
        launch,
        1,
        []
      ]);
      expect([pages, retry]).toEqual([new Map(), []]);
    }
    expect(mempool.chain.calls).toHaveLength(2);
    expect(mempool.chain.receivedAsked).toEqual([paid.txid]);
  });

  it("reads a deposit whose address another device already took out of the lot", async () => {
    await lease((await pageSale(1, lent)).saleKey);
    const paid = deposit();
    await lot(workshop, [taprootAddress(8)], {}, START + 200);
    // Nothing tells that an address left the lot paid.
    expect((await read([paid])).sales.get(paid.txid)).toEqual([]);
    expect(mempool.chain.calls).toEqual([]);
    await lot(workshop, [taprootAddress(8)], { paid: true }, START + 300);
    expect((await read([paid])).sales.get(paid.txid)).toHaveLength(1);
  });

  it("asks for as many deposits as it may, the others another time", async () => {
    await lease(keyOf(1));
    const deposits = [1, 2, 3].map((n) => deposit(START + n, taprootAddress(20 + n)));
    const some = await readOnchainSales(team, deposits, {
      seats,
      relays: DEFAULT_RELAYS,
      explorerReads: 2
    });
    expect(mempool.chain.calls).toHaveLength(2);
    expect(some.retry).toEqual([deposits[2]!.txid]);
    expect((await read(deposits)).retry).toEqual([]);
    expect(mempool.chain.calls).toHaveLength(3);
  });

  it("asks the explorer nothing while the relays do not tell the pages' leases", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await lease((await pageSale(1, lent)).saleKey);
    const paid = deposit();
    const unread = derivePageKeys(pageSecretKey(team, workshop.id)).lot.address;
    for (const relay of fewestDownOf(DEFAULT_RELAYS)) {
      relays.failingTags.set(relay, new Set([unread]));
    }
    const found = await read([paid]);
    expect([found.retry, mempool.chain.calls]).toEqual([[paid.txid], []]);
  });
});
