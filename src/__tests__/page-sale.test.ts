import { hexToBytes } from "@noble/hashes/utils.js";

import { LEASE_GRACE_SECONDS, MEMPOOL_API_URL, PAGE_LEASE_TIMEOUT_MS } from "@/config/onchain";
import { majority } from "@/config/registry";
import { DEFAULT_RELAYS } from "@/config/relays";
import {
  cleanMessage,
  isPageSale,
  leastMinor,
  makePageSale,
  mostMinor
} from "@/features/payment-link/page-sale";
import { resetPayRequests } from "@/features/terminal/invoice";
import { resetExplorerFailures } from "@/features/onchain/explorer";
import { publishToRelays } from "@/lib/nostr/pool";
import { fetchPaymentLink, parsePaymentLinkFragment } from "@/lib/payment-link/link";
import {
  derivePageKeys,
  pageSaleAuthor,
  type ActivePage,
  type PageRef
} from "@/lib/payment-link/page";
import { pageLotEvent } from "@/lib/payment-link/page-lot";
import type { SharedSale } from "@/lib/payment-link/payload";
import { leaseEvent, leaseHoldersOf, ownerLeasesOf } from "@/lib/registry/onchain";
import { deriveSaleKeys, saleRegistry, takerTag } from "@/lib/registry/registry";
import {
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveTeamKeys
} from "@/lib/team/keys";
import { fiatToSats } from "@/lib/terminal/amount";

import { taprootAddress } from "../../jest/bitcoin";
import { lightningAddresses } from "../../jest/breez-sdk";
import { breezTips, serveBreezTips } from "../../jest/breez-tips";
import type * as MempoolFake from "../../jest/mempool";
import type * as RelaysFake from "../../jest/nostr-relays";
import { fewestDownOf } from "../../jest/relay-lists";

/*
 * The sale a payment page's customer makes: its link, its on-chain address leased from the page's
 * lot, and what happens when a service, a relay or another customer is in the way.
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");

const team = deriveTeamKeys(new Uint8Array(32).fill(5));
const KEY = new Uint8Array(32).fill(9);
const keys = derivePageKeys(KEY);
const ref: PageRef = { team: team.publicKey, key: KEY, relays: DEFAULT_RELAYS };
const registryKey = deriveRegistryKey(team);
const reader = deriveRegistryReader(team);
const now = () => Math.floor(Date.now() / 1000);
const RATE = 50_000;
/** 25.00 at RATE: 50 000 sats. */
const AMOUNT = 2_500;
const TAGS = ["0a", "0b", "0c", "0d"].map((byte) => byte.repeat(8));
const ADDRESSES = TAGS.map((_, index) => taprootAddress(index + 1));
const call = { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 } as const;

const page: ActivePage = {
  version: 1,
  status: "active",
  label: "Workshop",
  businessName: "Atelier Lumen",
  lightningAddress: "lumen@breez.tips",
  currency: "CHF",
  digits: 2,
  amount: null,
  registryKey: Buffer.from(registryKey).toString("hex"),
  registryReader: reader.publicKey,
  linkOwner: deriveLinkOwner(team).publicKey,
  relays: [...DEFAULT_RELAYS],
  updatedAt: 1_790_000_000
};

const publishLot = (count = ADDRESSES.length) =>
  publishToRelays(
    pageLotEvent(team, keys, {
      addresses: ADDRESSES.slice(0, count),
      tags: TAGS.slice(0, count),
      updatedAt: now()
    }),
    call
  );

const pay = (minor = AMOUNT, message = "") =>
  makePageSale(ref, page, DEFAULT_RELAYS, { minor, message, rate: RATE });

/** The sale of a link made, as the relays hold it. */
async function saleOf(result: Awaited<ReturnType<typeof pay>>): Promise<SharedSale> {
  if (result.status !== "made") throw new Error(`Not made: ${result.status}`);
  const found = await fetchPaymentLink(parsePaymentLinkFragment(result.fragment)!, "bc");
  if (found.status !== "found") throw new Error(`Link ${found.status}`);
  return found.value.sale;
}

const leasesOf = async (address: string) =>
  (await ownerLeasesOf({ key: registryKey, reader }, [address], "bc", call))!.get(address)!.leases;

/** Another sale's lease of `address`. */
function leaseOfAnother(address: string, expiresAt: number, fill = 77) {
  const registry = saleRegistry(
    { key: registryKey, reader: reader.publicKey, owner: page.linkOwner },
    new Uint8Array(32).fill(fill),
    DEFAULT_RELAYS
  );
  return leaseEvent(
    registry,
    {
      address,
      sats: 1n,
      invoice: null,
      createdAt: expiresAt - 600,
      expiresAt,
      confirmed: true
    },
    { fiat: { minor: 1, digits: 2, currency: "CHF" }, note: "" },
    expiresAt - 600
  );
}

beforeEach(() => {
  relays.resetRelays();
  mempool.resetMempool();
  resetExplorerFailures();
  resetPayRequests();
  serveBreezTips();
  lightningAddresses.clear();
  lightningAddresses.set("lumen", "Atelier Lumen");
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("a payment page's sale", () => {
  it("is a link of version 3 the owner finds from the sale's key", async () => {
    const before = now();
    const result = await pay(AMOUNT, "  Order\n1042 ");
    const sale = await saleOf(result);
    expect(sale).toMatchObject({
      version: 3,
      businessName: "Atelier Lumen",
      lightningAddress: "lumen@breez.tips",
      fiat: { minor: AMOUNT, digits: 2, currency: "CHF" },
      note: "Order 1042",
      onchainAddress: null,
      registryReader: reader.publicKey,
      owner: page.linkOwner,
      final: null
    });
    expect(sale.endsAt - before).toBeGreaterThanOrEqual(600);
    expect(sale.endsAt - before).toBeLessThan(605);
    const fragment = (result as { fragment: string }).fragment;
    const link = parsePaymentLinkFragment(fragment)!;
    expect(link.author).toBe(pageSaleAuthor(link.key).publicKey);
    expect(link.relays).toEqual(DEFAULT_RELAYS);
    expect(sale.taker).toBe(takerTag(keys.takerKey, deriveSaleKeys(link.key).nostr.publicKey));
    expect(isPageSale(fragment)).toBe(true);
    expect(isPageSale("#p.1.2.3")).toBe(false);
  });

  it("is another one for each customer", async () => {
    const [a, b] = await Promise.all([pay(), pay()]);
    expect(a.status).toBe("made");
    expect(b.status).toBe("made");
    expect((a as { fragment: string }).fragment).not.toBe((b as { fragment: string }).fragment);
  });

  it("is not made under the least, nor above the most without an on-chain address", async () => {
    breezTips.minSendableMsat = 10_000_000;
    expect(await pay(499)).toMatchObject({ status: "tooLow", limits: { min: 10_000n } });
    resetPayRequests();
    // breez.tips takes 100 000 000 sats at most: 50 000.00 at RATE.
    expect(await pay(5_000_001)).toMatchObject({
      status: "tooHigh",
      limits: { max: 100_000_000n }
    });
    expect(relays.calls.filter(({ operation }) => operation === "publish")).toEqual([]);
  });

  it("above the most Lightning takes, is paid to its on-chain address", async () => {
    await publishLot();
    const sale = await saleOf(await pay(5_000_001));
    expect(ADDRESSES).toContain(sale.onchainAddress);
  });

  it("is not made while the Lightning address or the relays do not answer", async () => {
    breezTips.unreachable = true;
    expect(await pay()).toEqual({ status: "failed" });
    breezTips.unreachable = false;
    await publishLot();
    for (const relay of DEFAULT_RELAYS) relays.readOnly.add(relay);
    expect(await pay()).toEqual({ status: "failed" });
  });

  it("gives its address back when its link cannot be published", async () => {
    await publishLot(1);
    // The leases are taken, the link, by its own author, is not.
    const original = relays.publishEvent;
    const publish = jest.spyOn(relays, "publishEvent");
    const leased = new Set<string>();
    publish.mockImplementation(async (url, event, options) => {
      if (leased.size === 0) leased.add(event.pubkey);
      if (!leased.has(event.pubkey)) throw new Error("blocked");
      return original(url, event, options);
    });
    expect(await pay()).toEqual({ status: "failed" });
    publish.mockRestore();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      (await leaseHoldersOf(registryKey, [ADDRESSES[0]!], now(), call))!.get(ADDRESSES[0]!)
    ).toEqual([]);
  });
});

describe("the on-chain address of a payment page's sale", () => {
  it("is leased from the page's lot, confirmed, with its owner's tag", async () => {
    await publishLot();
    const result = await pay(AMOUNT, "Order 1042");
    const sale = await saleOf(result);
    const index = ADDRESSES.indexOf(sale.onchainAddress!);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(sale.onchainTag).toBe(TAGS[index]);
    const leases = await leasesOf(sale.onchainAddress!);
    expect(leases).toHaveLength(1);
    const { key } = parsePaymentLinkFragment((result as { fragment: string }).fragment)!;
    expect(leases[0]).toMatchObject({
      author: deriveSaleKeys(key).nostr.publicKey,
      confirmed: true,
      expiresAt: sale.endsAt,
      taker: sale.taker
    });
    expect(hexToBytes(page.registryKey)).toEqual(registryKey);
  });

  it("is never one already paid, nor one another sale holds", async () => {
    await publishLot(3);
    mempool.pay(ADDRESSES[0]!, 1_000n);
    await publishToRelays(leaseOfAnother(ADDRESSES[1]!, now() + 300), call);
    expect((await saleOf(await pay())).onchainAddress).toBe(ADDRESSES[2]);
  });

  it("serves again once its last lease is over, grace included", async () => {
    await publishLot(1);
    await publishToRelays(leaseOfAnother(ADDRESSES[0]!, now() - LEASE_GRACE_SECONDS + 30), call);
    expect((await saleOf(await pay())).onchainAddress).toBeNull();
    relays.resetRelays();
    await publishLot(1);
    await publishToRelays(leaseOfAnother(ADDRESSES[0]!, now() - LEASE_GRACE_SECONDS - 30), call);
    expect((await saleOf(await pay())).onchainAddress).toBe(ADDRESSES[0]);
  });

  it("is given up when another sale leases it meanwhile, and another one is tried", async () => {
    await publishLot(2);
    const original = relays.publishEvent;
    // Another customer leases the first address this sale tries, just before its own lease.
    const publish = jest.spyOn(relays, "publishEvent");
    let taken: string | null = null;
    const rivals = ADDRESSES.slice(0, 2).map((address, index) => ({
      address,
      event: leaseOfAnother(address, now() + 300, 80 + index)
    }));
    publish.mockImplementation(async (url, event, options) => {
      const d = event.tags.find(([name]) => name === "d")?.[1];
      const rival = rivals.find(
        ({ event: other }) => other.tags.find(([name]) => name === "d")?.[1] === d
      );
      if (rival && (taken === null || taken === rival.address)) {
        taken = rival.address;
        await original(url, rival.event, options);
      }
      return original(url, event, options);
    });
    const sale = await saleOf(await pay());
    publish.mockRestore();
    expect(taken).not.toBeNull();
    expect(sale.onchainAddress).toBe(ADDRESSES.slice(0, 2).find((address) => address !== taken));
    // Its lease of the first one is withdrawn: only the other customer's holds it.
    const held = (await leaseHoldersOf(registryKey, [taken!], now(), call))!.get(taken!)!;
    expect(held).toHaveLength(1);
  });

  it("never two sales at once: each address is one sale's, or none's", async () => {
    await publishLot(4);
    const sales = await Promise.all((await Promise.all([pay(), pay(), pay()])).map(saleOf));
    const taken = sales.flatMap(({ onchainAddress }) => onchainAddress ?? []);
    expect(new Set(taken).size).toBe(taken.length);
  });

  it("is left out, the sale Lightning only, without a lot, an explorer or a free address", async () => {
    expect((await saleOf(await pay())).onchainAddress).toBeNull();
    await publishLot(1);
    mempool.chain.down.add(MEMPOOL_API_URL);
    const sale = await saleOf(await pay());
    expect(sale.onchainAddress).toBeNull();
    expect(sale).not.toHaveProperty("onchainTag");
    expect(await leasesOf(ADDRESSES[0]!)).toEqual([]);
  });

  it("is left out of a small sale", async () => {
    await publishLot();
    expect((await saleOf(await pay(10))).onchainAddress).toBeNull();
  });

  it("is not waited for past its delay", async () => {
    await publishLot();
    jest.useFakeTimers();
    try {
      mempool.chain.slow.set(MEMPOOL_API_URL, 10 * PAGE_LEASE_TIMEOUT_MS);
      const result = pay();
      await jest.advanceTimersByTimeAsync(PAGE_LEASE_TIMEOUT_MS + 100);
      const made = await result;
      expect((await saleOf(made)).onchainAddress).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("is not taken with fewer than a majority of the relays", async () => {
    await publishLot();
    const down = fewestDownOf(DEFAULT_RELAYS);
    expect(DEFAULT_RELAYS.length - down.length).toBeLessThan(majority(DEFAULT_RELAYS.length));
    for (const relay of down) relays.unreachable.add(relay);
    expect(await pay()).toEqual({ status: "failed" });
  });
});

describe("the bounds of an amount", () => {
  it("are the least and the most, in minor units, the Lightning address accepts", () => {
    for (const rate of [0.37, 50_000, 95_123.45, 14_999_999]) {
      for (const digits of [0, 2, 3]) {
        for (const sats of [1n, 999n, 1_000n, 46_918n, 4_000_000n]) {
          const least = leastMinor(sats, digits, rate);
          expect(fiatToSats(least, digits, rate)).toBeGreaterThanOrEqual(sats);
          if (least > 0) expect(fiatToSats(least - 1, digits, rate)).toBeLessThan(sats);
          const most = mostMinor(sats, digits, rate);
          expect(fiatToSats(most, digits, rate)).toBeLessThanOrEqual(sats);
          expect(fiatToSats(most + 1, digits, rate)).toBeGreaterThan(sats);
        }
      }
    }
  });
});

describe("a customer's message", () => {
  it("keeps what can be read, on one line", () => {
    expect(cleanMessage(" Table\t12\r\n\u0000🍕 é ")).toBe("Table 12 🍕 é");
    expect(cleanMessage("\n\n")).toBe("");
  });
});
