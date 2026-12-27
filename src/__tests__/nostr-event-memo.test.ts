import { schnorr } from "@noble/curves/secp256k1.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { isValidEvent, resetVerifiedEvents, signEvent, type NostrEvent } from "@/lib/nostr/event";
import { randomNostrKeys } from "@/lib/nostr/keys";
import { BoundedMap } from "@/lib/nostr/memo";
import { nostrWork, resetNostrWork } from "@/lib/nostr/work";

const keys = randomNostrKeys();
const signed = (content = "sealed"): NostrEvent =>
  signEvent({ kind: 30078, created_at: 1790000000, tags: [["d", "x"]], content }, keys.secretKey);
/** As a relay sends it: another object of the same content. */
const received = (event: NostrEvent): unknown => JSON.parse(JSON.stringify(event));

const checks = () => {
  const { checked, known } = nostrWork();
  return { checked, known };
};

beforeEach(() => {
  resetVerifiedEvents();
  resetNostrWork();
});

describe("the signatures known to be valid", () => {
  it("are checked once, whichever relay sends the event again", () => {
    const event = signed();
    resetVerifiedEvents();
    expect(isValidEvent(received(event))).toBe(true);
    expect(checks()).toEqual({ checked: 1, known: 0 });
    expect(isValidEvent(received(event))).toBe(true);
    expect(checks()).toEqual({ checked: 1, known: 1 });
  });

  it("hold the events signed here, without a check", () => {
    expect(isValidEvent(received(signed()))).toBe(true);
    expect(checks()).toEqual({ checked: 0, known: 1 });
  });

  it("never let another signature pass under a known id, nor keep it", () => {
    const event = signed();
    const forged = { ...event, sig: signed("another").sig };
    expect(isValidEvent(forged)).toBe(false);
    expect(isValidEvent(forged)).toBe(false);
    expect(checks()).toEqual({ checked: 2, known: 0 });
    expect(isValidEvent(event)).toBe(true);
    expect(checks()).toEqual({ checked: 2, known: 1 });
  });

  it("take another valid signature of the same event, once checked", () => {
    const event = signed();
    const again = {
      ...event,
      sig: bytesToHex(schnorr.sign(hexToBytes(event.id), keys.secretKey, new Uint8Array(32)))
    };
    expect(isValidEvent(again)).toBe(true);
    expect(checks()).toEqual({ checked: 1, known: 0 });
  });

  it("never let anything altered pass under a known id and signature", () => {
    const event = signed();
    for (const altered of [
      { content: "other" },
      { created_at: event.created_at + 1 },
      { kind: 1 },
      { tags: [["d", "y"]] },
      { pubkey: randomNostrKeys().publicKey }
    ]) {
      expect(isValidEvent({ ...event, ...altered })).toBe(false);
    }
    expect(checks()).toEqual({ checked: 0, known: 0 });
  });
});

describe("BoundedMap", () => {
  it("drops the oldest entry past its bound, and tells it", () => {
    const dropped: string[] = [];
    const map = new BoundedMap<string>(2, (value) => dropped.push(value));
    map.set("a", "1");
    map.set("b", "2");
    expect(dropped).toEqual([]);
    map.set("c", "3");
    expect(dropped).toEqual(["1"]);
    expect([map.get("a"), map.get("b"), map.get("c")]).toEqual([undefined, "2", "3"]);
    map.clear();
    expect(dropped).toEqual(["1", "2", "3"]);
    expect(map.get("c")).toBeUndefined();
  });
});
