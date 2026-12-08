import { schnorr } from "@noble/curves/secp256k1.js";
import { bytesToHex, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { DNS_RESOLVERS } from "@/config/domain-proof";
import { DEFAULT_RELAYS } from "@/config/relays";
import { base64UrlToBytes } from "@/lib/base64";
import { checkDns, lookupTxt } from "@/lib/domain-proof/dns";
import { encodeTxtQuery } from "@/lib/domain-proof/dns-message";
import { isDomain, parseDomain } from "@/lib/domain-proof/domain";
import {
  claimAddress,
  claimEncryptionKey,
  dnsFingerprint,
  dnsRecordOf,
  domainProofAuthor,
  domainProofAuthorSecret,
  voucherAddress,
  voucherEncryptionKey
} from "@/lib/domain-proof/keys";
import {
  claimEvent,
  hasVoucher,
  openClaim,
  openVoucher,
  publishDomainRecord,
  readClaim,
  voucherEvent,
  vouchedAddresses,
  type DomainClaim
} from "@/lib/domain-proof/records";
import { verifySale, type SaleToVerify } from "@/lib/domain-proof/verify";
import { RECORD_KIND, sealRecord } from "@/lib/nostr/record";
import { saleOwnerPublicKey } from "@/lib/payment-link/owner-key";

import { taprootAddress } from "../../jest/bitcoin";
import * as dns from "../../jest/dns-resolvers";
import type * as RelaysFake from "../../jest/nostr-relays";

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const RELAYS = DEFAULT_RELAYS;
const NOW = 1790000000;
const DOMAIN = "cafedulac.ch";
const LIGHTNING_ADDRESS = "sattleme02c6047f94@breez.tips";

/** The business's link owner key: secret and public half (x-only, hex). */
const OWNER_SECRET = new Uint8Array(32).fill(7);
const OWNER = bytesToHex(schnorr.getPublicKey(OWNER_SECRET));
/** Another business's. */
const OTHER_SECRET = new Uint8Array(32).fill(8);
const OTHER = bytesToHex(schnorr.getPublicKey(OTHER_SECRET));

const ADDRESS = taprootAddress(1);
const OTHER_ADDRESS = taprootAddress(2);

/*
 * Computed apart (Python: hashlib, hmac's RFC 5869 HKDF, pure secp256k1 arithmetic) for the owner
 * key of the secret 0x07…07: Q = lift_x(P) + t·G with t = SHA-256("sattle.me/domain-proof/author/
 * v1" ‖ P); the fingerprint SHA-256("sattle.me/domain-proof/dns/v1" ‖ P); the addresses and keys
 * HKDF-SHA256(P, "sattle.me/domain-proof", info).
 */
const VECTORS = {
  owner: "989c0b76cb563971fdc9bef31ec06c3560f3249d6ee9e5d83c57625596e05f6f",
  author: "116948438e9761e63ac31fd0689b7fbde5380d1db43747ff7afe716023cc5b83",
  fingerprint: "7d9f044b2580b8e76acd79323f7445794e79893ff995cd7568e9fb6dc91e81a8",
  claimAddress: "5158776b39081bdd4f2c340617152950cfb28802616fac518f55f59d715c2b79",
  claimKey: "b99941a254d23066e0cfbc5f9723d1060a38970c59db03a86a25987d26dab768",
  voucherOf: "bc1p5d7rjq7g6rdk2yhzks9smlaqtedr4dekq08ge8ztwac72sfr9rusxg3297",
  voucherAddress: "2bfea0f21ecbcf6c9c4280053c266dd00458f11f0f164310e63959366f665a8c",
  voucherKey: "7aced95745494fa97deeaaa0b17bdb3929c07ee36a598bad9b121ce0780ee30f"
};

const AUTHOR_SECRET = domainProofAuthorSecret(OWNER_SECRET);
const RECORD = dnsRecordOf(DOMAIN, OWNER);

beforeEach(() => relays.resetRelays());

/** Publishes the claim of the owner key of `secret`, dated `createdAt`, to every relay. */
async function publishClaim(
  claim: DomainClaim,
  createdAt: number = NOW,
  secret: Uint8Array = OWNER_SECRET
): Promise<void> {
  const owner = bytesToHex(schnorr.getPublicKey(secret));
  await publishDomainRecord(
    claimEvent(secret, owner, claim, createdAt),
    domainProofAuthorSecret(secret),
    RELAYS
  );
}

/** The owner's voucher of `address`, published to every relay. */
async function vouch(address: string): Promise<void> {
  await publishDomainRecord(voucherEvent(OWNER_SECRET, OWNER, address, NOW), AUTHOR_SECRET, RELAYS);
}

/** A record signed by the author of the proof at the claim's address, its value `value`. */
function claimLike(value: unknown, signer: Uint8Array = AUTHOR_SECRET, createdAt = NOW) {
  return sealRecord({
    type: "domain-claim",
    value,
    signer,
    encryptionKey: claimEncryptionKey(OWNER),
    address: claimAddress(OWNER),
    createdAt
  });
}

describe("the keys of the proof of a domain", () => {
  it("never change: every DNS record created and every record published derives from them", () => {
    expect(OWNER).toBe(VECTORS.owner);
    expect(domainProofAuthor(OWNER)).toBe(VECTORS.author);
    expect(dnsFingerprint(OWNER)).toBe(VECTORS.fingerprint);
    expect(dnsRecordOf("cafedulac.ch", OWNER)).toEqual({
      name: "_sattleme.cafedulac.ch",
      value: `sattleme-domain-verification=${VECTORS.fingerprint}`
    });
    expect(claimAddress(OWNER)).toBe(VECTORS.claimAddress);
    expect(bytesToHex(claimEncryptionKey(OWNER))).toBe(VECTORS.claimKey);
    expect(voucherAddress(OWNER, VECTORS.voucherOf)).toBe(VECTORS.voucherAddress);
    expect(bytesToHex(voucherEncryptionKey(OWNER, VECTORS.voucherOf))).toBe(VECTORS.voucherKey);
  });

  it("signs as the author anyone with the owner key computes, whatever the parity", () => {
    const message = utf8ToBytes("claim of a domain");
    for (let n = 1; n <= 12; n += 1) {
      const secret = new Uint8Array(32).fill(n);
      const owner = bytesToHex(schnorr.getPublicKey(secret));
      const author = domainProofAuthor(owner);
      const authorSecret = domainProofAuthorSecret(secret);
      expect(bytesToHex(schnorr.getPublicKey(authorSecret))).toBe(author);
      expect(schnorr.verify(schnorr.sign(message, authorSecret), message, hexToBytes(author))).toBe(
        true
      );
    }
  });

  it("is a key of its own: neither the owner key, nor a sale's owner key", () => {
    const author = domainProofAuthor(OWNER);
    expect(author).not.toBe(OWNER);
    expect(author).not.toBe(saleOwnerPublicKey(OWNER, new Uint8Array(32)));
    expect(domainProofAuthor(OTHER)).not.toBe(author);
    // What the relays see (the author, the addresses) never names the fingerprint the DNS holds.
    expect([author, claimAddress(OWNER)]).not.toContain(dnsFingerprint(OWNER));
  });

  it("gives each address its own voucher, apart from the claim", () => {
    const a = voucherAddress(OWNER, ADDRESS);
    const b = voucherAddress(OWNER, OTHER_ADDRESS);
    expect(a).not.toBe(b);
    expect([a, b]).not.toContain(claimAddress(OWNER));
    expect(voucherAddress(OTHER, ADDRESS)).not.toBe(a);
    expect(bytesToHex(voucherEncryptionKey(OWNER, ADDRESS))).not.toBe(
      bytesToHex(voucherEncryptionKey(OWNER, OTHER_ADDRESS))
    );
  });

  it("refuses an owner key that is not one", () => {
    expect(() => domainProofAuthor("ab")).toThrow();
    expect(() => domainProofAuthor("ff".repeat(32))).toThrow();
    expect(() => dnsFingerprint(OWNER.toUpperCase())).toThrow();
    expect(() => claimAddress("")).toThrow();
  });
});

describe("parseDomain", () => {
  it("takes a domain as typed or pasted, in its one spelling", () => {
    expect(parseDomain("cafedulac.ch")).toBe("cafedulac.ch");
    expect(parseDomain("  CafeDuLac.CH  ")).toBe("cafedulac.ch");
    expect(parseDomain("https://www.cafedulac.ch/menu?table=4#top")).toBe("www.cafedulac.ch");
    expect(parseDomain("http://cafedulac.ch:8080")).toBe("cafedulac.ch");
    expect(parseDomain("cafedulac.ch.")).toBe("cafedulac.ch");
    expect(parseDomain("cafedulac.ch/")).toBe("cafedulac.ch");
    // A subdomain is a domain of its own.
    expect(parseDomain("shop.cafedulac.ch")).toBe("shop.cafedulac.ch");
    // An IDN in its xn-- form, its top-level label too.
    expect(parseDomain("XN--CAF-DMA.ch")).toBe("xn--caf-dma.ch");
    expect(parseDomain("example.xn--p1ai")).toBe("example.xn--p1ai");
    expect(parseDomain("a-b.c-d.ch")).toBe("a-b.c-d.ch");
  });

  it("refuses what is not a domain of the Internet", () => {
    for (const input of [
      "",
      "   ",
      "https://",
      "cafedulac",
      "localhost",
      "shop.localhost",
      "192.168.1.20",
      "[::1]",
      "café.ch",
      "-cafe.ch",
      "cafe-.ch",
      "cafe..ch",
      ".cafe.ch",
      "cafe.c",
      "cafe.c1",
      "cafe.123",
      "cafe_lac.ch",
      "cafe lac.ch",
      "user@cafedulac.ch",
      "cafedulac.ch:port",
      `${"a".repeat(64)}.ch`
    ]) {
      expect(parseDomain(input)).toBeNull();
    }
  });

  it("takes 253 characters, no more", () => {
    const labels = [...Array.from({ length: 3 }, () => "a".repeat(63)), "a".repeat(58)];
    const longest = `${labels.join(".")}.ch`;
    expect(longest).toHaveLength(253);
    expect(parseDomain(longest)).toBe(longest);
    expect(parseDomain(`a${longest}`)).toBeNull();
    expect(parseDomain(`${"a".repeat(63)}.${"a".repeat(63)}.ch`)).not.toBeNull();
  });

  it("tells a domain in its one spelling (isDomain)", () => {
    expect(isDomain("cafedulac.ch")).toBe(true);
    expect(isDomain("CafeDuLac.ch")).toBe(false);
    expect(isDomain(" cafedulac.ch")).toBe(false);
    expect(isDomain("https://cafedulac.ch")).toBe(false);
    expect(isDomain("cafedulac.ch.")).toBe(false);
    expect(isDomain(42)).toBe(false);
    expect(isDomain(null)).toBe(false);
  });
});

/** A fetch that answers every request with `response`. */
function answering(response: () => Response): jest.Mock<Promise<Response>> {
  return jest.fn(() => Promise.resolve(response()));
}

/** A fetch that never answers, until its request is aborted. */
function hanging(): typeof fetch {
  return ((_: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Aborted")));
    })) as typeof fetch;
}

describe("lookupTxt", () => {
  it("asks the resolver by GET, the query in the URL, as a simple request", async () => {
    dns.setTxt(RECORD.name, [RECORD.value]);
    await expect(lookupTxt(DNS_RESOLVERS[0], RECORD.name)).resolves.toEqual([RECORD.value]);
    const [url] = dns.dnsResolvers.requests;
    expect(url.startsWith(`${DNS_RESOLVERS[0]}?dns=`)).toBe(true);
    // Unpadded base64url of the query (RFC 8484 §4.1).
    const query = new URL(url).searchParams.get("dns") ?? "";
    expect(query).not.toContain("=");
    expect(base64UrlToBytes(query)).toEqual(encodeTxtQuery(RECORD.name));
    const fetchImpl = answering(() => new Response("", { status: 404 }));
    await lookupTxt("https://dns.example/query?ct", RECORD.name, { fetchImpl });
    const [asked, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(asked.startsWith("https://dns.example/query?ct&dns=")).toBe(true);
    // No header but Accept (no preflight), and no redirection followed.
    expect(init.headers).toEqual({ Accept: "application/dns-message" });
    expect(init.redirect).toBe("error");
  });

  it("gives a value of more than 255 bytes whole", async () => {
    const long = `${RECORD.value} ${"x".repeat(400)}`;
    dns.setTxt(RECORD.name, [long, "other"]);
    await expect(lookupTxt(DNS_RESOLVERS[1], RECORD.name)).resolves.toEqual([long, "other"]);
  });

  it("gives no records for a name without any", async () => {
    await expect(lookupTxt(DNS_RESOLVERS[2], RECORD.name)).resolves.toEqual([]);
  });

  it("gives nothing for an answer that does not check out, never rejecting", async () => {
    const lookup = (fetchImpl: typeof fetch, timeoutMs?: number) =>
      lookupTxt(DNS_RESOLVERS[0], RECORD.name, { fetchImpl, timeoutMs });
    // An error of the resolver.
    await expect(lookup(answering(() => new Response("", { status: 503 })))).resolves.toBeNull();
    // A redirection followed all the same.
    const redirected = answering(() => {
      const response = new Response(new Uint8Array(12), { status: 200 });
      Object.defineProperty(response, "redirected", { value: true });
      return response;
    });
    await expect(lookup(redirected)).resolves.toBeNull();
    // Garbage.
    await expect(
      lookup(answering(() => new Response(new Uint8Array([1, 2, 3]), { status: 200 })))
    ).resolves.toBeNull();
    // A body announced longer than any answer: never read.
    const arrayBuffer = jest.fn();
    const oversize = answering(
      () =>
        ({
          status: 200,
          redirected: false,
          headers: new Headers({ "Content-Length": "1000000" }),
          arrayBuffer
        }) as unknown as Response
    );
    await expect(lookup(oversize)).resolves.toBeNull();
    expect(arrayBuffer).not.toHaveBeenCalled();
    // The network down, a resolver that never answers.
    await expect(lookup(jest.fn(() => Promise.reject(new TypeError("Offline"))))).resolves.toBe(
      null
    );
    await expect(lookup(hanging(), 20)).resolves.toBeNull();
  });
});

describe("checkDns", () => {
  /** The proof's record on the resolvers `found`, another value on `other`, nothing elsewhere. */
  function records(found: readonly string[], other: readonly string[] = []) {
    dns.setTxt(RECORD.name, [RECORD.value], found);
    dns.setTxt(RECORD.name, ["v=spf1 -all"], other);
  }

  it("is verified once two resolvers of three give the record's value", async () => {
    records(DNS_RESOLVERS);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("verified");
    records(DNS_RESOLVERS.slice(0, 2), DNS_RESOLVERS.slice(2));
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("verified");
    dns.resetDnsResolvers();
    records(DNS_RESOLVERS.slice(1));
    dns.setResolverDown(DNS_RESOLVERS[0]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("verified");
  });

  it("is absent once two of them answered without it", async () => {
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("absent");
    records(DNS_RESOLVERS.slice(0, 1), DNS_RESOLVERS.slice(1, 2));
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("absent");
    // Another business's record: not this one's proof.
    dns.setTxt(RECORD.name, [dnsRecordOf(DOMAIN, OTHER).value]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("absent");
    // The record at the domain itself, not at its `_sattleme` name.
    dns.resetDnsResolvers();
    dns.setTxt(DOMAIN, [RECORD.value]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("absent");
  });

  it("is unknown when fewer than two agree either way", async () => {
    records(DNS_RESOLVERS.slice(0, 1), DNS_RESOLVERS.slice(1, 2));
    dns.setResolverDown(DNS_RESOLVERS[1]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("unknown");
    dns.resetDnsResolvers();
    records(DNS_RESOLVERS.slice(0, 1));
    dns.setResolverDown(DNS_RESOLVERS[1]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("unknown");
    for (const resolver of DNS_RESOLVERS) dns.setResolverDown(resolver);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("unknown");
  });

  it("counts a resolver that does not answer in time as silent, waiting for it only if needed", async () => {
    records(DNS_RESOLVERS.slice(0, 1), DNS_RESOLVERS.slice(1, 2));
    const slow = DNS_RESOLVERS[2];
    const fetchImpl = ((input: string, init?: RequestInit) =>
      input.startsWith(slow) ? hanging()(input, init) : fetch(input, init)) as typeof fetch;
    jest.useFakeTimers();
    try {
      const check = checkDns(DOMAIN, OWNER, { fetchImpl, timeoutMs: 5_000 });
      let outcome: string | null = null;
      void check.then((value) => (outcome = value));
      await jest.advanceTimersByTimeAsync(4_999);
      expect(outcome).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      await expect(check).resolves.toBe("unknown");
      // Two agree: the third is not waited for.
      records(DNS_RESOLVERS.slice(0, 2));
      await expect(checkDns(DOMAIN, OWNER, { fetchImpl, timeoutMs: 5_000 })).resolves.toBe(
        "verified"
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it("takes the value with spaces around it, never another one", async () => {
    dns.setTxt(RECORD.name, [` ${RECORD.value}  `, "v=spf1 -all"]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("verified");
    dns.setTxt(RECORD.name, [`${RECORD.value}0`, RECORD.value.toUpperCase()]);
    await expect(checkDns(DOMAIN, OWNER)).resolves.toBe("absent");
  });

  it("asks each resolver of the list given, once", async () => {
    const fetchImpl = answering(() => new Response("", { status: 503 }));
    const resolvers = ["https://a.example/dns-query", "https://b.example/dns-query"];
    await expect(checkDns(DOMAIN, OWNER, { resolvers, fetchImpl })).resolves.toBe("unknown");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});

describe("the claim", () => {
  const claim: DomainClaim = { domain: DOMAIN, lightningAddress: LIGHTNING_ADDRESS };

  it("goes to the relays signed by the proof's author, readable with the owner key only", async () => {
    const event = claimEvent(OWNER_SECRET, OWNER, claim, NOW);
    expect(event.kind).toBe(RECORD_KIND);
    expect(event.pubkey).toBe(domainProofAuthor(OWNER));
    expect(event.tags).toEqual([["d", claimAddress(OWNER)]]);
    // Nothing of it in clear for a relay.
    expect(event.content).not.toContain(DOMAIN);
    expect(event.content).not.toContain("sattleme02");
    await publishDomainRecord(event, AUTHOR_SECRET, RELAYS);
    for (const relay of RELAYS) expect(relays.stored.get(relay)).toEqual([event]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toEqual({
      status: "read",
      claim,
      createdAt: NOW,
      newer: false
    });
    // Another business's owner key reads nothing of it.
    await expect(readClaim(OTHER, RELAYS)).resolves.toEqual({
      status: "read",
      claim: null,
      createdAt: null,
      newer: false
    });
  });

  it("is published to relays that take an author's events from that author only", async () => {
    for (const relay of RELAYS) relays.authorOnly.add(relay);
    await publishClaim(claim);
    await expect(readClaim(OWNER, RELAYS)).resolves.toMatchObject({ claim });
  });

  it("is not published unless a majority took it", async () => {
    for (const relay of RELAYS.slice(2)) relays.readOnly.add(relay);
    await expect(publishClaim(claim)).rejects.toThrow();
  });

  it("is the newest a majority holds: a relay late on a removal is outvoted", async () => {
    const kept = claimEvent(OWNER_SECRET, OWNER, claim, NOW);
    const removed = claimEvent(OWNER_SECRET, OWNER, { ...claim, domain: null }, NOW + 10);
    for (const relay of RELAYS.slice(0, 3)) relays.stored.set(relay, [removed]);
    for (const relay of RELAYS.slice(3)) relays.stored.set(relay, [kept]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toMatchObject({
      claim: { domain: null },
      createdAt: NOW + 10
    });
    // The majority that answers holds one copy of the removal at least.
    relays.unreachable.add(RELAYS[0]);
    relays.unreachable.add(RELAYS[1]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toMatchObject({ claim: { domain: null } });
  });

  it("is never another key's, at the same address", async () => {
    const forged = claimLike(
      { version: 1, ...claim, lightningAddress: "thief@evil.example" },
      new Uint8Array(32).fill(9)
    );
    expect(openClaim(forged, OWNER)).toBeNull();
    for (const relay of RELAYS) relays.stored.set(relay, [forged]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toMatchObject({ claim: null });
  });

  it("is read only in its format, a newer one never trusted", async () => {
    expect(openClaim(claimLike({ version: 1, ...claim }), OWNER)?.status).toBe("ok");
    for (const invalid of [
      { version: 1, domain: "CafeDuLac.ch", lightningAddress: LIGHTNING_ADDRESS },
      { version: 1, domain: DOMAIN, lightningAddress: "not an address" },
      { version: 1, domain: DOMAIN },
      { version: 1, ...claim, extra: true },
      { version: 0, ...claim },
      [1, DOMAIN],
      null
    ]) {
      expect(openClaim(claimLike(invalid), OWNER)).toBeNull();
    }
    const newer = claimLike({ version: 2, ...claim, more: "of a newer app" });
    expect(openClaim(newer, OWNER)?.status).toBe("newer");
    for (const relay of RELAYS) relays.stored.set(relay, [newer]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toEqual({
      status: "read",
      claim: null,
      createdAt: null,
      newer: true
    });
  });

  it("is unknown when fewer than a majority of the relays answer", async () => {
    await publishClaim(claim);
    for (const relay of RELAYS.slice(2)) relays.unreachable.add(relay);
    await expect(readClaim(OWNER, RELAYS)).resolves.toEqual({ status: "unknown" });
    // A majority that answers without one: there is none.
    relays.resetRelays();
    relays.unreachable.add(RELAYS[0]);
    relays.unreachable.add(RELAYS[1]);
    await expect(readClaim(OWNER, RELAYS)).resolves.toEqual({
      status: "read",
      claim: null,
      createdAt: null,
      newer: false
    });
  });

  it("is none for an owner key that is not one", async () => {
    await expect(readClaim("ff".repeat(32), RELAYS)).resolves.toMatchObject({ claim: null });
    expect(relays.calls).toEqual([]);
  });
});

describe("the vouchers", () => {
  it("each opens for its own address only", () => {
    const voucher = voucherEvent(OWNER_SECRET, OWNER, ADDRESS, NOW);
    expect(voucher.pubkey).toBe(domainProofAuthor(OWNER));
    expect(voucher.content).not.toContain(ADDRESS);
    expect(openVoucher(voucher, OWNER, ADDRESS)).toMatchObject({ status: "ok", value: ADDRESS });
    expect(openVoucher(voucher, OWNER, OTHER_ADDRESS)).toBeNull();
    expect(openVoucher(voucher, OTHER, ADDRESS)).toBeNull();
    // At the other address, with its key, but naming the first one: not the other's voucher.
    const moved = sealRecord({
      type: "domain-voucher",
      value: { version: 1, address: ADDRESS },
      signer: AUTHOR_SECRET,
      encryptionKey: voucherEncryptionKey(OWNER, OTHER_ADDRESS),
      address: voucherAddress(OWNER, OTHER_ADDRESS),
      createdAt: NOW
    });
    expect(openVoucher(moved, OWNER, OTHER_ADDRESS)).toBeNull();
  });

  it("is found on the relays, or absent from a majority's answers", async () => {
    await vouch(ADDRESS);
    await expect(hasVoucher(OWNER, ADDRESS, RELAYS)).resolves.toBe("found");
    await expect(hasVoucher(OWNER, OTHER_ADDRESS, RELAYS)).resolves.toBe("absent");
    await expect(hasVoucher(OTHER, ADDRESS, RELAYS)).resolves.toBe("absent");
    // On the majority it was written to, the others down.
    for (const relay of RELAYS.slice(3)) relays.unreachable.add(relay);
    await expect(hasVoucher(OWNER, ADDRESS, RELAYS)).resolves.toBe("found");
  });

  it("is unknown when fewer than a majority answer without it", async () => {
    for (const relay of RELAYS.slice(2)) relays.unreachable.add(relay);
    await expect(hasVoucher(OWNER, ADDRESS, RELAYS)).resolves.toBe("unknown");
  });

  it("tells which addresses the owner vouched for", async () => {
    const third = taprootAddress(3);
    await vouch(ADDRESS);
    await vouch(third);
    await expect(vouchedAddresses(OWNER, [ADDRESS, OTHER_ADDRESS, third], RELAYS)).resolves.toEqual(
      new Set([ADDRESS, third])
    );
    await expect(vouchedAddresses(OWNER, [], RELAYS)).resolves.toEqual(new Set());
    // Read in several filters: relays bound their size.
    const many = Array.from({ length: 60 }, (_, index) => taprootAddress(10 + index));
    await expect(vouchedAddresses(OWNER, [...many, ADDRESS], RELAYS)).resolves.toEqual(
      new Set([ADDRESS])
    );
    for (const relay of RELAYS.slice(2)) relays.unreachable.add(relay);
    await expect(vouchedAddresses(OWNER, [ADDRESS], RELAYS)).resolves.toBeNull();
  });
});

describe("verifySale", () => {
  const sale = (more: Partial<SaleToVerify> = {}): SaleToVerify => ({
    owner: OWNER,
    lightningAddress: LIGHTNING_ADDRESS,
    onchainAddress: ADDRESS,
    relays: RELAYS,
    ...more
  });

  /** The owner's proof whole: its claim, its voucher of ADDRESS, its DNS record. */
  async function prove(): Promise<void> {
    await publishClaim({ domain: DOMAIN, lightningAddress: LIGHTNING_ADDRESS });
    await vouch(ADDRESS);
    dns.setTxt(RECORD.name, [RECORD.value]);
  }

  it("gives the domain of a sale whose proof holds whole", async () => {
    await prove();
    await expect(verifySale(sale())).resolves.toEqual({ status: "verified", domain: DOMAIN });
    // A Lightning only sale needs no voucher.
    await expect(verifySale(sale({ onchainAddress: null }))).resolves.toEqual({
      status: "verified",
      domain: DOMAIN
    });
  });

  it("gives nothing to a link a third party made with the business's owner key", async () => {
    await prove();
    // Its own Lightning address: the payments would go elsewhere.
    await expect(
      verifySale(sale({ lightningAddress: "thief@evil.example", onchainAddress: null }))
    ).resolves.toEqual({ status: "unverified" });
    // Its own on-chain address, which the owner never vouched for.
    await expect(verifySale(sale({ onchainAddress: OTHER_ADDRESS }))).resolves.toEqual({
      status: "unverified"
    });
    // Another business's owner key, with this one's addresses.
    await expect(verifySale(sale({ owner: OTHER }))).resolves.toEqual({ status: "unverified" });
  });

  it("gives nothing once the domain is removed, its DNS record still there", async () => {
    await prove();
    await publishClaim({ domain: null, lightningAddress: LIGHTNING_ADDRESS }, NOW + 1);
    await expect(verifySale(sale())).resolves.toEqual({ status: "unverified" });
    // The resolvers were not even asked.
    expect(dns.dnsResolvers.requests).toEqual([]);
  });

  it("gives nothing once the DNS record is gone, or names another domain", async () => {
    await prove();
    dns.setTxt(RECORD.name, []);
    await expect(verifySale(sale())).resolves.toEqual({ status: "unverified" });
    dns.setTxt(dnsRecordOf("other.example", OWNER).name, [RECORD.value]);
    await expect(verifySale(sale())).resolves.toEqual({ status: "unverified" });
  });

  it("gives nothing without a claim", async () => {
    dns.setTxt(RECORD.name, [RECORD.value]);
    await expect(verifySale(sale({ onchainAddress: null }))).resolves.toEqual({
      status: "unverified"
    });
  });

  it("is unknown when the resolvers or the relays cannot tell", async () => {
    await prove();
    for (const resolver of DNS_RESOLVERS) dns.setResolverDown(resolver);
    await expect(verifySale(sale())).resolves.toEqual({ status: "unknown" });
    for (const resolver of DNS_RESOLVERS) dns.setResolverDown(resolver, false);
    for (const relay of RELAYS) relays.unreachable.add(relay);
    await expect(verifySale(sale())).resolves.toEqual({ status: "unknown" });
  });

  it("is unknown when the claim is of a newer format", async () => {
    await prove();
    const newer = claimLike({ version: 2, domain: DOMAIN }, AUTHOR_SECRET, NOW + 1);
    for (const relay of RELAYS) relays.stored.set(relay, [newer]);
    await expect(verifySale(sale({ onchainAddress: null }))).resolves.toEqual({
      status: "unknown"
    });
  });
});
