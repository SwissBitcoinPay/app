import { DEFAULT_RELAYS, FORMER_DEFAULT_RELAYS, MAX_RELAYS, RETIRED_RELAYS } from "@/config/relays";
import { majority } from "@/config/registry";
import { normalizeRelayUrl, parseRelayList } from "@/lib/relays/list";
import {
  chosenRelays,
  extendedRelays,
  keptRelays,
  liveRelays,
  replaceRetiredRelays,
  updatedRelays
} from "@/lib/relays/retired";

const TABLE = new Map([
  ["wss://dead.example.com", "wss://new.example.com"],
  ["wss://old.example.com", "wss://new.example.com"],
  ["wss://former.example.com", "wss://relay.nostr.net"]
]);

/** DEFAULT_RELAYS of the versions released before the table last changed (3.0.3 and before). */
const RETIRING_DEFAULT_RELAYS: readonly string[] = [
  "wss://relay.nostr.net",
  "wss://nostr.oxtr.dev",
  "wss://relay.coinos.io",
  "wss://relay.nostrfeed.com",
  "wss://no.str.cr"
];

describe("the table of the relays sattle.me retired", () => {
  it("names relays in their one spelling, each replaced by a relay that is not retired", () => {
    for (const [retired, replacement] of RETIRED_RELAYS) {
      expect(normalizeRelayUrl(retired)).toBe(retired);
      expect(normalizeRelayUrl(replacement)).toBe(replacement);
      expect(replacement).not.toBe(retired);
      // One step only: a list replaced once holds no retired relay any more.
      expect(RETIRED_RELAYS.has(replacement)).toBe(false);
    }
  });

  it("is not in the default lists: a new account never starts with a retired relay", () => {
    for (const relay of DEFAULT_RELAYS) expect(RETIRED_RELAYS.has(relay)).toBe(false);
    for (const relay of FORMER_DEFAULT_RELAYS) expect(RETIRED_RELAYS.has(relay)).toBe(false);
  });

  it("makes the list it retired relays of the former default list, in its order", () => {
    expect(replaceRetiredRelays(RETIRING_DEFAULT_RELAYS)).toEqual(FORMER_DEFAULT_RELAYS);
    // A relay the merchant added stays, in its place.
    expect(
      replaceRetiredRelays(["wss://relay.bakery.example", ...RETIRING_DEFAULT_RELAYS])
    ).toEqual(["wss://relay.bakery.example", ...FORMER_DEFAULT_RELAYS]);
  });

  it("moves an account on the list it retired relays of to the default list of now, at once", () => {
    expect(updatedRelays(RETIRING_DEFAULT_RELAYS)).toEqual(DEFAULT_RELAYS);
    // A relay the merchant added: their list, its retired relays replaced, and no more.
    expect(updatedRelays(["wss://relay.bakery.example", ...RETIRING_DEFAULT_RELAYS])).toEqual([
      "wss://relay.bakery.example",
      ...FORMER_DEFAULT_RELAYS
    ]);
  });

  it("keeps the relays of the list it retired relays of, the move reading them", () => {
    const kept = keptRelays(RETIRING_DEFAULT_RELAYS);
    for (const relay of kept) {
      expect(FORMER_DEFAULT_RELAYS).toContain(relay);
      expect(DEFAULT_RELAYS).toContain(relay);
    }
    // What the move reads and writes on the list it leaves, a majority of which it needs: both.
    expect(liveRelays(RETIRING_DEFAULT_RELAYS)).toEqual([
      "wss://relay.nostr.net",
      "wss://relay.coinos.io"
    ]);
  });
});

describe("the default list of the versions before", () => {
  it("keeps a majority of its relays in the default list of now, without any retired relay", () => {
    const kept = FORMER_DEFAULT_RELAYS.filter((relay) => DEFAULT_RELAYS.includes(relay));
    // A new device reads both lists at a sign-in (session.ts): a majority of each is enough.
    expect(kept.length).toBeGreaterThanOrEqual(majority(FORMER_DEFAULT_RELAYS.length));
    // The one left out stays a relay like any other: never retired.
    expect(FORMER_DEFAULT_RELAYS.filter((relay) => !DEFAULT_RELAYS.includes(relay))).toEqual([
      "wss://nostr-01.yakihonne.com"
    ]);
    expect(RETIRED_RELAYS.has("wss://nostr-01.yakihonne.com")).toBe(false);
    expect(DEFAULT_RELAYS.length).toBeGreaterThan(FORMER_DEFAULT_RELAYS.length);
    expect(DEFAULT_RELAYS.length).toBeLessThanOrEqual(MAX_RELAYS);
    expect(parseRelayList([...FORMER_DEFAULT_RELAYS])).toEqual(FORMER_DEFAULT_RELAYS);
    expect(liveRelays(FORMER_DEFAULT_RELAYS)).toEqual(FORMER_DEFAULT_RELAYS);
  });

  it("becomes the default list of now by itself, exactly", () => {
    expect(extendedRelays(FORMER_DEFAULT_RELAYS)).toEqual(DEFAULT_RELAYS);
    expect(updatedRelays(FORMER_DEFAULT_RELAYS)).toEqual(DEFAULT_RELAYS);
    // A copy: nothing the caller does to it changes DEFAULT_RELAYS.
    expect(updatedRelays(FORMER_DEFAULT_RELAYS)).not.toBe(DEFAULT_RELAYS);
  });

  it("is the only list that does: any other one is the merchant's choice", () => {
    const [first, ...others] = FORMER_DEFAULT_RELAYS;
    for (const list of [
      DEFAULT_RELAYS,
      // In another order.
      [...others, first],
      [...FORMER_DEFAULT_RELAYS].reverse(),
      // With a relay of the merchant's, before or after.
      [...FORMER_DEFAULT_RELAYS, "wss://relay.bakery.example"],
      ["wss://relay.bakery.example", ...FORMER_DEFAULT_RELAYS],
      // With one of the relays the default list of now adds.
      [...FORMER_DEFAULT_RELAYS, DEFAULT_RELAYS[FORMER_DEFAULT_RELAYS.length]],
      // Some of them only.
      FORMER_DEFAULT_RELAYS.slice(0, -1),
      others,
      [first],
      ["wss://relay.bakery.example"]
    ]) {
      expect(extendedRelays(list)).toBeNull();
      expect(updatedRelays(list)).toBeNull();
    }
  });

  it("is saved as the merchant's choice when they choose it, never extended then", () => {
    const [first, ...others] = FORMER_DEFAULT_RELAYS;
    const chosen = chosenRelays(FORMER_DEFAULT_RELAYS);
    // The same relays, the first one last.
    expect(chosen).toEqual([...others, first]);
    expect(parseRelayList(chosen)).toEqual(chosen);
    expect(updatedRelays(chosen)).toBeNull();
    // Chosen again, as the editor gives it back: it stays.
    expect(chosenRelays(chosen)).toEqual(chosen);
  });

  it("leaves any other list the merchant chooses as it is", () => {
    for (const list of [
      DEFAULT_RELAYS,
      FORMER_DEFAULT_RELAYS.slice(0, -1),
      [...FORMER_DEFAULT_RELAYS, "wss://relay.bakery.example"],
      ["wss://relay.bakery.example"]
    ]) {
      const chosen = chosenRelays(list);
      expect(chosen).toEqual(list);
      expect(chosen).not.toBe(list);
    }
  });
});

describe("a list's retired relays", () => {
  it("are replaced where they stood, the merchant's own relays untouched", () => {
    expect(
      replaceRetiredRelays(
        ["wss://relay.bakery.example", "wss://dead.example.com", "wss://relay.coinos.io"],
        TABLE
      )
    ).toEqual(["wss://relay.bakery.example", "wss://new.example.com", "wss://relay.coinos.io"]);
  });

  it("leave a list without any as it is (null: nothing to move)", () => {
    expect(replaceRetiredRelays(DEFAULT_RELAYS, TABLE)).toBeNull();
    expect(replaceRetiredRelays(["wss://relay.bakery.example"], TABLE)).toBeNull();
  });

  it("are dropped when their replacement is in the list already, before or after them", () => {
    expect(
      replaceRetiredRelays(
        ["wss://dead.example.com", "wss://a.example.com", "wss://new.example.com"],
        TABLE
      )
    ).toEqual(["wss://a.example.com", "wss://new.example.com"]);
    expect(
      replaceRetiredRelays(["wss://new.example.com", "wss://dead.example.com"], TABLE)
    ).toEqual(["wss://new.example.com"]);
    // Two retired for the same replacement: it comes once.
    expect(
      replaceRetiredRelays(["wss://dead.example.com", "wss://old.example.com"], TABLE)
    ).toEqual(["wss://new.example.com"]);
    // A replacement among the default relays the account kept.
    expect(
      replaceRetiredRelays(["wss://relay.nostr.net", "wss://former.example.com"], TABLE)
    ).toEqual(["wss://relay.nostr.net"]);
  });

  it("are replaced as the list becomes by itself (updatedRelays), the default list of now aside", () => {
    expect(
      updatedRelays(
        ["wss://relay.bakery.example", "wss://dead.example.com", "wss://relay.coinos.io"],
        TABLE
      )
    ).toEqual(["wss://relay.bakery.example", "wss://new.example.com", "wss://relay.coinos.io"]);
    expect(updatedRelays(["wss://relay.bakery.example"], TABLE)).toBeNull();
    // A damaged table moves nothing.
    expect(
      updatedRelays(["wss://dead.example.com"], new Map([["wss://dead.example.com", "x"]]))
    ).toBeNull();
  });

  it("never make a list longer, nor an invalid one", () => {
    const full = Array.from({ length: MAX_RELAYS - 1 }, (_, n) => `wss://r${n}.example.com`);
    expect(replaceRetiredRelays([...full, "wss://dead.example.com"], TABLE)).toEqual([
      ...full,
      "wss://new.example.com"
    ]);
    // A damaged table moves nothing.
    expect(
      replaceRetiredRelays(["wss://dead.example.com"], new Map([["wss://dead.example.com", "x"]]))
    ).toBeNull();
  });

  it("are left out of what the move reads and writes on the list it leaves", () => {
    expect(
      keptRelays(
        ["wss://dead.example.com", "wss://a.example.com", "wss://former.example.com"],
        TABLE
      )
    ).toEqual(["wss://a.example.com"]);
    expect(keptRelays(["wss://dead.example.com"], TABLE)).toEqual([]);
  });
});
