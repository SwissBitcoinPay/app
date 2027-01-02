import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { PAGE_LOT_SIZE } from "@/config/onchain";
import { DEFAULT_RELAYS, RETIRED_RELAYS } from "@/config/relays";
import { PAGE_RELAY_MOVES } from "@/config/team";
import { bytesToBase64Url } from "@/lib/base64";
import { sealRecord } from "@/lib/nostr/record";
import { publishToRelays } from "@/lib/nostr/pool";
import { parseCheckoutFragment } from "@/lib/payment-link/checkout";
import { parsePaymentLinkFragment } from "@/lib/payment-link/link";
import {
  derivePageKeys,
  fetchPage,
  openPage,
  pageEvent,
  pageLinkUrl,
  pageSaleAuthor,
  removedPage,
  parsePageFragment,
  type ActivePage,
  type PageRecord,
  type PageRef
} from "@/lib/payment-link/page";
import { fetchPageLot, openPageLot, pageLotEvent } from "@/lib/payment-link/page-lot";
import { payloadOfSale, parsePaymentLinkPayload } from "@/lib/payment-link/payload";
import { encodeRelayList } from "@/lib/relays/list";
import {
  leaseEvent,
  leaseHoldersOf,
  withdrawalEvent,
  type LeaseTerms
} from "@/lib/registry/onchain";
import { saleRegistry } from "@/lib/registry/registry";
import { deriveTeamKeys, pageSecretKey, type TeamKeys } from "@/lib/team/keys";

import { taprootAddress } from "../../jest/bitcoin";
import type * as RelaysFake from "../../jest/nostr-relays";
import { fewestDownOf, minorityOf } from "../../jest/relay-lists";

/*
 * Payment pages' formats: the link, the keys it gives, the page's record and its lot of on-chain
 * addresses, as printed QR codes depend on them, and a sale's `onchainTag`.
 */

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const KEY = Uint8Array.from({ length: 32 }, (_, index) => index);
const team = deriveTeamKeys(new Uint8Array(32).fill(5));
const stranger = deriveTeamKeys(new Uint8Array(32).fill(6));
const keys = derivePageKeys(KEY);
const NOW = Math.floor(Date.now() / 1000);
const OWN = ["wss://one.example", "wss://two.example", "wss://three.example"];
const ref: PageRef = { team: team.publicKey, key: KEY, relays: DEFAULT_RELAYS };

const page: ActivePage = {
  version: 1,
  status: "active",
  label: "Workshop",
  businessName: "Atelier Lumen",
  lightningAddress: "lumen@breez.tips",
  currency: "EUR",
  digits: 2,
  amount: null,
  registryKey: "ab".repeat(32),
  registryReader: team.publicKey,
  linkOwner: stranger.publicKey,
  relays: [...DEFAULT_RELAYS],
  updatedAt: NOW
};

const publish = (record: PageRecord, list: readonly string[] = DEFAULT_RELAYS, by = team) =>
  publishToRelays(pageEvent(by, keys, record), {
    relays: list,
    channel: "anonymous",
    timeoutMs: 1000
  });

beforeEach(() => relays.resetRelays());

describe("a payment page's keys", () => {
  // Computed apart (HKDF-SHA256 and secp256k1 in Python): printed links depend on them.
  it("never change", () => {
    expect(keys.record.address).toBe(
      "d5c3ece95de39b35275fb5a9543a2a5139e6618e5057b7891933ea6ee5a8e72b"
    );
    expect(bytesToHex(keys.record.encryptionKey)).toBe(
      "26de2031cc0c8070a144ab4b8aec0d392c48fa62a78de15d4c70761c482b79a3"
    );
    expect(bytesToHex(keys.takerKey)).toBe(
      "2d2a6dfece1b3d56c316bffe47a55fd02af85f0c400591e46d8e29b893ef311c"
    );
    expect(keys.lot.address).toBe(
      "ae7399ffb102efe7f364887808a678a6cb594f4d03cc399fa2d85f1ac05ab3ba"
    );
    expect(bytesToHex(keys.lot.encryptionKey)).toBe(
      "cf446ff594c49cce7c01a6b5c64a2082e47649357b4afacb46a41e708b3e9816"
    );
    const author = pageSaleAuthor(new Uint8Array(32).fill(7));
    expect(bytesToHex(author.secretKey)).toBe(
      "ea27f686001ac132157814f5a2ab4a856589485905960f8a0f7ed06743faae6a"
    );
    expect(author.publicKey).toBe(
      "83bd69bc2cdc65a150942c951d5de3a912f26561c4ebf8dee8151f377f1f7ba2"
    );
  });

  it("derive from the page's id and the team's root", () => {
    const rooted: TeamKeys = { ...team, root: KEY };
    expect(bytesToHex(pageSecretKey(rooted, "ab".repeat(16)))).toBe(
      "a2139a454fcdcc05f62f4ef43aa0cde30a9be92bd1fbe29a0e62035cf5fcb093"
    );
    expect(() => pageSecretKey(rooted, "ab")).toThrow();
  });
});

describe("a payment page's link", () => {
  const url = pageLinkUrl("https://web.example", ref);
  const fragment = url.slice(url.indexOf("#"));

  it("is read back, with or without its #", () => {
    expect(url.startsWith("https://web.example/pay#p.")).toBe(true);
    expect(parsePageFragment(fragment)).toEqual({ status: "page", ref });
    expect(parsePageFragment(fragment.slice(1))).toEqual({ status: "page", ref });
  });

  it("is no sale's link, and a newer format to an app from before pages", () => {
    expect(parsePaymentLinkFragment(fragment)).toBeNull();
    expect(parseCheckoutFragment(fragment).status).toBe("newer");
  });

  it("is invalid cut short or damaged", () => {
    const [marker, teamPart, keyPart, relaysPart] = fragment.slice(1).split(".");
    const notAPoint = bytesToBase64Url(new Uint8Array(32).fill(0xff));
    for (const parts of [
      [marker],
      [marker, teamPart],
      [marker, teamPart, keyPart],
      [marker, teamPart, keyPart, ""],
      [marker, teamPart, keyPart, relaysPart!.slice(0, -3)],
      [marker, teamPart, keyPart!.slice(0, -1), relaysPart],
      [marker, teamPart!.slice(1), keyPart, relaysPart],
      [marker, notAPoint, keyPart, relaysPart],
      [marker, teamPart, keyPart, bytesToBase64Url(Uint8Array.of(1, 2, 3))],
      [marker, teamPart, keyPart, relaysPart, "more"]
    ]) {
      expect(parsePageFragment(parts.join("."))).toEqual({ status: "invalid" });
    }
  });

  it("leaves every other link to its own reader", () => {
    const sale = [bytesToBase64Url(KEY), bytesToBase64Url(KEY), encodeRelayList(DEFAULT_RELAYS)];
    for (const other of ["", "#", `#${sale.join(".")}`, "#c.1.2", "#P.1.2.3"]) {
      expect(parsePageFragment(other)).toEqual({ status: "other" });
    }
  });
});

describe("a payment page's record", () => {
  it("is read as it was written", () => {
    const full: ActivePage = {
      ...page,
      amount: 2_500,
      registryEpoch: { epoch: 2, reader: stranger.publicKey },
      suspendedFrom: NOW + 60,
      supportEmail: "contact@maboutique.ch",
      supportWebsite: "https://maboutique.ch/aide"
    };
    for (const record of [page, full, removedPage(page, NOW), removedPage(full, NOW)]) {
      const event = pageEvent(team, keys, record);
      expect(event.created_at).toBe(NOW);
      expect(openPage(event, team.publicKey, keys)).toMatchObject({ status: "ok", value: record });
    }
    // Removed, it still says how to reach the business.
    expect(removedPage(full, NOW)).toMatchObject({
      supportEmail: full.supportEmail,
      supportWebsite: full.supportWebsite
    });
  });

  it("leaves aside a contact that is not valid, the other kept, the page valid", () => {
    const read = (contact: Partial<ActivePage>) => {
      const opened = openPage(pageEvent(team, keys, { ...page, ...contact }), team.publicKey, keys);
      if (opened?.status !== "ok") throw new Error("Not read");
      return opened.value;
    };
    const supportEmail = "contact@maboutique.ch";
    expect(read({ supportEmail, supportWebsite: "javascript:alert(1)" })).toEqual({
      ...page,
      supportEmail
    });
    expect(read({ supportEmail: "a@b.ch?bcc=c@d.ch" })).toEqual(page);
  });

  it("is refused of another author, and when a field is not valid", () => {
    expect(openPage(pageEvent(stranger, keys, page), team.publicKey, keys)).toBeNull();
    for (const wrong of [
      { amount: 0 },
      { amount: 1.5 },
      { amount: undefined },
      { currency: "eur" },
      { digits: 9 },
      { label: " " },
      { businessName: "" },
      { lightningAddress: "not an address" },
      { registryKey: "ab" },
      { linkOwner: null },
      { relays: [] },
      { status: "paused" },
      { updatedAt: NOW + 1 }
    ]) {
      const event = sealRecord({
        type: "payment-page",
        value: { ...page, ...wrong },
        signer: team.secretKey,
        encryptionKey: keys.record.encryptionKey,
        address: keys.record.address,
        createdAt: NOW
      });
      expect(openPage(event, team.publicKey, keys)).toBeNull();
    }
  });

  it("is found on its relays, the newest copy its team signed", async () => {
    await publish(page);
    await publish({ ...page, label: "Studio", updatedAt: NOW + 1 }, minorityOf(DEFAULT_RELAYS));
    await publish({ ...page, label: "Forged", updatedAt: NOW + 2 }, DEFAULT_RELAYS, stranger);
    expect(await fetchPage(ref)).toMatchObject({
      status: "found",
      page: { label: "Studio" },
      relays: DEFAULT_RELAYS
    });
  });

  it("tells removed, newer, not found and unreachable apart", async () => {
    expect(await fetchPage(ref)).toEqual({ status: "notFound" });
    for (const relay of fewestDownOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    expect(await fetchPage(ref)).toEqual({ status: "unreachable" });
    relays.resetRelays();
    await publish(page);
    const newer = { ...page, version: 2, updatedAt: NOW + 1 } as unknown as PageRecord;
    await publish(newer);
    expect(await fetchPage(ref)).toEqual({ status: "newer" });
    await publish(removedPage(page, NOW + 2));
    expect(await fetchPage(ref)).toEqual({
      status: "removed",
      page: removedPage(page, NOW + 2),
      relays: DEFAULT_RELAYS
    });
  });

  it("is followed over the account's changes of relays, PAGE_RELAY_MOVES at most", async () => {
    const lists = Array.from({ length: PAGE_RELAY_MOVES + 2 }, (_, index) =>
      OWN.map((relay) => relay.replace(".example", `${index}.example`))
    );
    const at = (index: number): PageRef => ({ ...ref, relays: lists[index]! });
    for (const [index, list] of lists.entries()) {
      await publish({ ...page, relays: lists[index + 1] ?? list }, list);
    }
    expect(await fetchPage(at(1))).toMatchObject({ status: "found", relays: lists.at(-1) });
    expect(await fetchPage(at(0))).toEqual({ status: "notFound" });
  });

  it("is read where a retired relay's replacement took its place", async () => {
    const [retired, next] = [...RETIRED_RELAYS][0]!;
    await publish({ ...page, relays: [next, ...OWN] }, [next, ...OWN]);
    expect(await fetchPage({ ...ref, relays: [retired, ...OWN] })).toMatchObject({
      status: "found"
    });
  });
});

describe("a payment page's lot", () => {
  const addresses = [taprootAddress(1), taprootAddress(2)];
  const lot: Parameters<typeof pageLotEvent>[2] = {
    addresses,
    tags: ["0a".repeat(8), "0b".repeat(8)],
    updatedAt: NOW
  };
  const read = () => fetchPageLot(ref, keys, "mainnet", DEFAULT_RELAYS, 1000);
  const call = { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 } as const;

  it("is read from a majority of the page's relays", async () => {
    expect(await read()).toBeNull();
    await publishToRelays(pageLotEvent(team, keys, lot), call);
    expect(await read()).toEqual({ version: 1, ...lot });
    for (const relay of fewestDownOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    expect(await read()).toBeNull();
  });

  it("is refused of another author, of another network, or not in its form", () => {
    const open = (
      value: Partial<typeof lot>,
      by = team,
      network: "mainnet" | "regtest" = "mainnet"
    ) => openPageLot(pageLotEvent(by, keys, { ...lot, ...value }), team.publicKey, keys, network);
    expect(open({})).toMatchObject({ status: "ok" });
    expect(open({ addresses: [], tags: [] })).toMatchObject({ status: "ok" });
    // An address left it, paid.
    expect(open({ paid: true })).toMatchObject({ status: "ok", value: { paid: true } });
    expect(open({}, stranger)).toBeNull();
    expect(open({}, team, "regtest")).toBeNull();
    expect(open({ tags: [lot.tags[0]!] })).toBeNull();
    expect(open({ tags: ["zz", "0b"] })).toBeNull();
    expect(open({ addresses: [addresses[0]!, addresses[0]!] })).toBeNull();
    const many = Array.from({ length: PAGE_LOT_SIZE + 1 }, (_, index) => taprootAddress(index + 1));
    expect(open({ addresses: many, tags: many.map(() => lot.tags[0]!) })).toBeNull();
  });
});

describe("the leases of an address, from the outside", () => {
  const REGISTRY_KEY = hexToBytes("ab".repeat(32));
  const address = taprootAddress(4);
  const registryOf = (fill: number) =>
    saleRegistry(
      { key: REGISTRY_KEY, reader: team.publicKey, owner: stranger.publicKey },
      new Uint8Array(32).fill(fill),
      DEFAULT_RELAYS
    );
  const terms: LeaseTerms = {
    address,
    sats: 50_000n,
    expiresAt: NOW + 600,
    invoice: null,
    createdAt: NOW,
    confirmed: false
  };
  const sale = { fiat: { minor: 2_500, digits: 2, currency: "EUR" }, note: "" };
  const call = { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 } as const;
  const holders = async () =>
    (await leaseHoldersOf(REGISTRY_KEY, [address], NOW, call))?.get(address) ?? null;

  it("name who holds it, until withdrawn", async () => {
    expect(await holders()).toEqual([]);
    const [a, b] = [registryOf(1), registryOf(2)];
    await publishToRelays(leaseEvent(a, terms, sale, NOW), call);
    await publishToRelays(leaseEvent(b, terms, sale, NOW), call);
    expect(new Set(await holders())).toEqual(
      new Set([a.saleKeys.nostr.publicKey, b.saleKeys.nostr.publicKey])
    );
    await publishToRelays(withdrawalEvent(b, address, NOW + 1), call);
    expect(await holders()).toEqual([a.saleKeys.nostr.publicKey]);
  });

  it("are not told by fewer than a majority", async () => {
    for (const relay of fewestDownOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    expect(await leaseHoldersOf(REGISTRY_KEY, [address], NOW, call)).toBeNull();
  });
});

describe("a sale's on-chain tag", () => {
  const sale = {
    version: 3,
    businessName: "Atelier Lumen",
    lightningAddress: "lumen@breez.tips",
    fiat: { minor: 2_500, digits: 2, currency: "EUR" },
    note: "",
    onchainAddress: taprootAddress(3),
    endsAt: NOW + 600,
    registryKey: "ab".repeat(32),
    registryReader: team.publicKey,
    owner: stranger.publicKey
  };
  const read = (value: object) => parsePaymentLinkPayload(value, "bc")?.sale;

  it("goes with its address, back and forth", () => {
    const tagged = read({ ...sale, onchainTag: "0a".repeat(8) });
    expect(tagged?.onchainTag).toBe("0a".repeat(8));
    expect(payloadOfSale(tagged!)).toMatchObject({ onchainTag: "0a".repeat(8) });
  });

  it("is left aside without its address or in another form: the link stays valid", () => {
    expect(read(sale)).toBeDefined();
    for (const value of [
      { ...sale, onchainAddress: null, onchainTag: "0a".repeat(8) },
      { ...sale, onchainTag: "zz" },
      { ...sale, onchainTag: 12 }
    ]) {
      const parsed = read(value);
      expect(parsed).toBeDefined();
      expect(parsed).not.toHaveProperty("onchainTag");
    }
  });
});
