import { RETIRED_RELAYS } from "@/config/relays";
import * as eventModule from "@/lib/nostr/event";
import { signEvent, type NostrEvent } from "@/lib/nostr/event";
import { clearLog, readLog, resetLog } from "@/lib/log/log";
import {
  MAX_PAGES,
  PAGE_FLOOR,
  WATCH_RETRY_MAX_MS,
  WATCH_RETRY_MIN_MS,
  copyEvents,
  copyEveryEvent,
  newestEvents,
  probeEachRelay,
  publishAgain,
  publishAgainToQuorum,
  publishToQuorum,
  publishToRelays,
  queryRelays,
  queryRelaysPaged,
  watchRelays
} from "@/lib/nostr/pool";
import { MAX_INVALID_EVENTS } from "@/lib/nostr/relay-bounds";
import { setCurrentRelays } from "@/lib/relays/current";

import type * as RelaysFake from "../../jest/nostr-relays";

// The in-memory relays of jest.setup.ts.
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const RELAY = "wss://relay.example.com";
const AUTHOR = "a".repeat(64);
const CALL = {
  relays: [RELAY],
  channel: "account" as const,
  timeoutMs: 1000,
  authKey: new Uint8Array(32).fill(1)
};

/** `count` events of AUTHOR, the n-th dated `createdAt(n)`. */
function store(count: number, createdAt: (n: number) => number) {
  const events = Array.from({ length: count }, (_, n): NostrEvent => ({
    id: n.toString(16).padStart(64, "0"),
    pubkey: AUTHOR,
    created_at: createdAt(n),
    kind: 30078,
    tags: [["d", n.toString(16)]],
    content: "",
    sig: "0".repeat(128)
  }));
  relays.stored.set(RELAY, events);
  return events;
}

const ids = (events: unknown[] | undefined) =>
  new Set((events ?? []).map((event) => (event as NostrEvent).id));

beforeEach(() => {
  relays.resetRelays();
  jest.restoreAllMocks();
});

describe("paged reads", () => {
  it("get every event past what a relay sends for one filter, page after page", async () => {
    const events = store(250, (n) => 1_000_000 + n);
    const filter = { kinds: [30078], authors: [AUTHOR] };

    // One filter: the relay's cap, the newest.
    const once = await queryRelays(filter, CALL);
    expect(once.get(RELAY)).toHaveLength(relays.MAX_EVENTS_PER_FILTER);

    const paged = await queryRelaysPaged(filter, CALL);
    expect(ids(paged.get(RELAY))).toEqual(ids(events));
    expect(paged.get(RELAY)).toHaveLength(250);
  });

  it("keep the filter's own bounds on every page", async () => {
    store(250, (n) => 1_000_000 + n);
    const paged = await queryRelaysPaged(
      { kinds: [30078], authors: [AUTHOR], since: 1_000_050, until: 1_000_199 },
      CALL
    );
    expect(paged.get(RELAY)).toHaveLength(150);
  });

  it("go on past a second that holds more events than a page, missing only its rest", async () => {
    // 150 events of one second, between older and newer ones.
    const events = store(260, (n) =>
      n < 60 ? 1_000_000 + n : n < 210 ? 1_000_100 : 1_000_200 + n
    );
    const paged = await queryRelaysPaged({ kinds: [30078], authors: [AUTHOR] }, CALL);
    const read = ids(paged.get(RELAY));
    // Every event of another second, and as many of that second as the relay sends at once.
    for (const { id, created_at } of events) {
      if (created_at !== 1_000_100) expect(read.has(id)).toBe(true);
    }
    expect(read.size).toBe(60 + relays.MAX_EVENTS_PER_FILTER + 50);
  });

  it("stop after an empty page, and after MAX_PAGES pages of a relay that never ends", async () => {
    store(5, (n) => 1_000_000 + n);
    await queryRelaysPaged({ kinds: [30078], authors: [AUTHOR] }, CALL);
    // The page, the second of its oldest event again, then the empty page before it.
    expect(relays.calls.filter(({ operation }) => operation === "query")).toHaveLength(3);

    relays.resetRelays();
    const fake = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
    let page = 0;
    jest.spyOn(fake, "queryEvents").mockImplementation(async () => {
      page += 1;
      // A new event at each page, always of the same second.
      return [
        {
          id: page.toString(16).padStart(64, "0"),
          pubkey: AUTHOR,
          created_at: 1_000_000,
          kind: 30078,
          tags: [],
          content: "",
          sig: "0".repeat(128)
        }
      ];
    });
    const endless = await queryRelaysPaged({ kinds: [30078] }, CALL);
    expect(endless.get(RELAY)).toHaveLength(MAX_PAGES);
  });

  it("keep the pages a relay sent before it stopped answering, and leave out one that never did", async () => {
    store(250, (n) => 1_000_000 + n);
    const fake = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
    const real = fake.queryEvents;
    let calls = 0;
    jest.spyOn(fake, "queryEvents").mockImplementation((url, filter, options) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error("timeout")) : real(url, filter, options);
    });
    const paged = await queryRelaysPaged({ kinds: [30078], authors: [AUTHOR] }, CALL);
    expect(paged.get(RELAY)).toHaveLength(relays.MAX_EVENTS_PER_FILTER);

    relays.unreachable.add(RELAY);
    expect((await queryRelaysPaged({ kinds: [30078] }, CALL)).size).toBe(0);
  });

  describe("of whole answers only", () => {
    const FILTER = { kinds: [30078], authors: [AUTHOR] };
    const WHOLE = { whole: true };
    const fake = () => jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

    it("keep a relay that answered to the end, one second shorter than PAGE_FLOOR included", async () => {
      const events = store(250, (n) => 1_000_000 + n);
      expect(ids((await queryRelaysPaged(FILTER, CALL, WHOLE)).get(RELAY))).toEqual(ids(events));

      // Five events of one second: the page, then the same five again, shorter than PAGE_FLOOR.
      relays.resetRelays();
      const few = store(5, () => 1_000_000);
      expect(ids((await queryRelaysPaged(FILTER, CALL, WHOLE)).get(RELAY))).toEqual(ids(few));
      expect(PAGE_FLOOR).toBeLessThanOrEqual(relays.MAX_EVENTS_PER_FILTER);
    });

    it("keep a second shorter than the longest page the relay sent: it was not cut", async () => {
      // A relay that sends 300 events at once: 200 of their own seconds, then 150 of one second.
      const events = store(350, (n) => (n < 150 ? 1_000_000 : 1_000_000 + n));
      jest.spyOn(fake(), "queryEvents").mockImplementation(async (_, filter) =>
        events
          .filter(({ created_at }) => filter.until === undefined || created_at <= filter.until)
          .sort((a, b) => b.created_at - a.created_at)
          .slice(0, 300)
      );
      const paged = await queryRelaysPaged(FILTER, CALL, WHOLE);
      expect(ids(paged.get(RELAY))).toEqual(ids(events));
    });

    it("leave out a relay whose second may hold more events than it sends at once", async () => {
      // 150 events of one second, between older and newer ones: a page cannot hold them all.
      store(260, (n) => (n < 60 ? 1_000_000 + n : n < 210 ? 1_000_100 : 1_000_200 + n));
      expect((await queryRelaysPaged(FILTER, CALL)).get(RELAY)?.length).toBeGreaterThan(0);
      expect((await queryRelaysPaged(FILTER, CALL, WHOLE)).size).toBe(0);
    });

    it("leave out a relay that failed after its first page, sent what cannot be paged, or never ended", async () => {
      store(250, (n) => 1_000_000 + n);
      const real = fake().queryEvents;
      let calls = 0;
      const spy = jest.spyOn(fake(), "queryEvents").mockImplementation((url, filter, options) => {
        calls += 1;
        return calls === 2 ? Promise.reject(new Error("timeout")) : real(url, filter, options);
      });
      expect((await queryRelaysPaged(FILTER, CALL, WHOLE)).size).toBe(0);

      // A second page of nothing but what has neither id nor date.
      calls = 0;
      spy.mockImplementation((url, filter, options) => {
        calls += 1;
        // What a relay sends is unchecked: anything may come.
        const junk = [{ junk: true }] as unknown as NostrEvent[];
        return calls === 2 ? Promise.resolve(junk) : real(url, filter, options);
      });
      expect((await queryRelaysPaged(FILTER, CALL)).get(RELAY)).toHaveLength(100);
      calls = 0;
      expect((await queryRelaysPaged(FILTER, CALL, WHOLE)).size).toBe(0);

      // A new event at each page, always of the same second: MAX_PAGES pages and more.
      let page = 0;
      spy.mockImplementation(async () => {
        page += 1;
        return [
          {
            id: page.toString(16).padStart(64, "0"),
            pubkey: AUTHOR,
            created_at: 1_000_000,
            kind: 30078,
            tags: [],
            content: "",
            sig: "0".repeat(128)
          }
        ];
      });
      expect((await queryRelaysPaged(FILTER, CALL, WHOLE)).size).toBe(0);
    });
  });
});

describe("copies to other relays", () => {
  const FROM = ["wss://old-a.example.com", "wss://old-b.example.com"];
  const TO = "wss://new.example.com";
  const key = new Uint8Array(32).fill(7);
  const sign = (d: string, createdAt: number) =>
    signEvent({ kind: 30078, created_at: createdAt, tags: [["d", d]], content: d }, key);

  it("give the newest copy of each address, as it is, and nothing that does not check out", async () => {
    const older = sign("profile", 1_000_000);
    const newer = sign("profile", 1_000_100);
    const sale = sign("sale", 1_000_050);
    const forged = { ...sign("forged", 1_000_200), content: "altered" };
    relays.stored.set(FROM[0], [older, sale]);
    relays.stored.set(FROM[1], [newer, sale, forged]);
    const author = older.pubkey;

    const copied = await copyEvents(
      { kinds: [30078], authors: [author] },
      { relays: FROM, channel: "account", timeoutMs: 1000, authKey: key },
      [TO]
    );
    expect(copied).toBe(2);
    expect(new Set(relays.stored.get(TO)?.map(({ id }) => id))).toEqual(
      new Set([newer.id, sale.id])
    );
    // Again: the relay holds them already, nothing is lost.
    await expect(
      copyEvents(
        { kinds: [30078], authors: [author] },
        { relays: FROM, channel: "account", timeoutMs: 1000, authKey: key },
        [TO]
      )
    ).resolves.toBe(2);
  });

  it("give an event a relay sent altered under its id, from the relays that sent it whole", async () => {
    const sale = sign("sale", 1_000_050);
    // The first relay answers first, with the same id over another content.
    relays.stored.set(FROM[0], [{ ...sale, content: "altered" }]);
    relays.stored.set(FROM[1], [sale]);
    await expect(
      copyEvents(
        { kinds: [30078], authors: [sale.pubkey] },
        { relays: FROM, channel: "account", timeoutMs: 1000, authKey: key },
        [TO]
      )
    ).resolves.toBe(1);
    expect(relays.stored.get(TO)?.map(({ id, content }) => [id, content])).toEqual([
      [sale.id, "sale"]
    ]);
  });

  it("say whether the copy is whole: every event on a majority, from a majority's answers", async () => {
    const sale = sign("sale", 1_000_050);
    relays.stored.set(FROM[0], [sale]);
    relays.stored.set(FROM[1], [sale]);
    const filter = { kinds: [30078], authors: [sale.pubkey] };
    const from = { relays: FROM, channel: "account" as const, timeoutMs: 1000, authKey: key };
    // The relay to copy to refuses it: not whole.
    relays.readOnly.add(TO);
    await expect(copyEveryEvent(filter, from, [TO])).resolves.toBe(false);
    relays.readOnly.delete(TO);
    await expect(copyEveryEvent(filter, from, [TO])).resolves.toBe(true);
    // Fewer than a majority of the relays to copy from answered: what the others hold is unknown.
    for (const relay of FROM) relays.unreachable.add(relay);
    await expect(copyEveryEvent(filter, from, [TO])).resolves.toBe(false);
  });

  it("leave unchecked the rest of what a relay sent once it sent too much that does not check out", () => {
    const signedBy = (secret: number, d: string) =>
      signEvent(
        { kind: 30078, created_at: 1_790_000_000, tags: [["d", d]], content: "" },
        new Uint8Array(32).fill(secret)
      );
    const forged = Array.from({ length: MAX_INVALID_EVENTS + 20 }, (_, n) => ({
      ...signedBy(3, `forged ${n}`),
      sig: "0".repeat(128)
    }));
    const kept = signedBy(3, "kept");
    const elsewhere = signedBy(4, "elsewhere");
    const checks = jest.spyOn(eventModule, "isValidEvent");
    const events = newestEvents(
      new Map<string, unknown[]>([
        // Below the bound, a relay's valid events still count.
        [FROM[0]!, [...forged.slice(0, MAX_INVALID_EVENTS - 1), kept]],
        [FROM[1]!, [...forged, signedBy(3, "too late")]],
        [TO, [elsewhere]]
      ])
    );
    expect(events.map(({ tags }) => tags[0]![1])).toEqual(["kept", "elsewhere"]);
    expect(checks).toHaveBeenCalledTimes(MAX_INVALID_EVENTS - 1 + 1 + MAX_INVALID_EVENTS + 1);
  });

  it("say when no relay to copy from answered", async () => {
    for (const relay of FROM) relays.unreachable.add(relay);
    await expect(
      copyEvents(
        { kinds: [30078] },
        { relays: FROM, channel: "account", timeoutMs: 1000, authKey: key },
        [TO]
      )
    ).resolves.toBeNull();
    expect(relays.stored.get(TO)).toBeUndefined();
  });
});

describe("watches", () => {
  const SECRET = new Uint8Array(32).fill(7);
  const signed = (d: string, createdAt = 1_790_000_000) =>
    signEvent({ kind: 30078, created_at: createdAt, tags: [["d", d]], content: "" }, SECRET);
  const OTHER = "wss://other.example.com";
  const watches = () => relays.calls.filter(({ operation }) => operation === "watch");

  afterEach(() => {
    jest.useRealTimers();
  });

  it("hand over what each relay holds, then each event it takes, checked, until stopped", async () => {
    const held = signed("held");
    relays.stored.set(RELAY, [held, { ...signed("forged"), sig: "0".repeat(128) }]);
    const received: [string, string][] = [];
    const stop = watchRelays(
      { kinds: [30078] },
      { ...CALL, relays: [RELAY, OTHER] },
      (event, relay) => received.push([event.tags[0][1], relay])
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(received).toEqual([["held", RELAY]]);

    // Published later: each relay that takes it sends it at once.
    await relays.publishEvent(OTHER, signed("later"), {
      channel: "account",
      timeoutMs: 1000
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(received).toEqual([
      ["held", RELAY],
      ["later", OTHER]
    ]);

    stop();
    expect(relays.watches.size).toBe(0);
    await relays.publishEvent(OTHER, signed("after", 1_790_000_001), {
      channel: "account",
      timeoutMs: 1000
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(received).toHaveLength(2);
  });

  it("connect a relay again after a lost connection, waiting longer each time, up to a minute", async () => {
    jest.useFakeTimers();
    relays.unreachable.add(RELAY);
    const stop = watchRelays({}, CALL, () => undefined);
    await jest.advanceTimersByTimeAsync(0);
    expect(watches()).toHaveLength(1);

    // 1 s, 2 s, 4 s… then a minute at most between two attempts.
    const delays: number[] = [];
    let last = Date.now();
    while (delays.length < 9) {
      await jest.advanceTimersByTimeAsync(1000);
      if (watches().length > delays.length + 1) {
        delays.push(Date.now() - last);
        last = Date.now();
      }
    }
    expect(delays).toEqual([1, 2, 4, 8, 16, 32, 60, 60, 60].map((s) => s * 1000));
    expect(WATCH_RETRY_MIN_MS).toBe(1000);
    expect(WATCH_RETRY_MAX_MS).toBe(60_000);

    // Back: the watch holds; a connection lost after a long while is tried again within a second.
    relays.unreachable.delete(RELAY);
    await jest.advanceTimersByTimeAsync(WATCH_RETRY_MAX_MS);
    expect(relays.watches.size).toBe(1);
    const count = watches().length;
    await jest.advanceTimersByTimeAsync(10 * WATCH_RETRY_MAX_MS);
    relays.dropWatches(RELAY);
    await jest.advanceTimersByTimeAsync(WATCH_RETRY_MIN_MS);
    expect(watches()).toHaveLength(count + 1);
    expect(relays.watches.size).toBe(1);

    // Stopped: no connection left, none tried again.
    stop();
    expect(relays.watches.size).toBe(0);
    await jest.advanceTimersByTimeAsync(10 * WATCH_RETRY_MAX_MS);
    expect(watches()).toHaveLength(count + 1);
  });

  it("hand over each event once, whichever relays send it and however often", async () => {
    const held = signed("held");
    relays.stored.set(RELAY, [held]);
    relays.stored.set(OTHER, [held]);
    const received: string[] = [];
    const stop = watchRelays({ kinds: [30078] }, { ...CALL, relays: [RELAY, OTHER] }, (event) =>
      received.push(event.id)
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(received).toEqual([held.id]);
    stop();
  });

  it("check no signature outside the filter, and give up for a while a relay that sends what does not check out", async () => {
    jest.useFakeTimers();
    const author = signed("x").pubkey;
    const filter = { kinds: [30078], authors: [author] };
    const checks = jest.spyOn(eventModule, "isValidEvent");
    const received: [string, string][] = [];
    const stop = watchRelays(filter, { ...CALL, relays: [RELAY, OTHER] }, (event, relay) =>
      received.push([event.tags[0]![1]!, relay])
    );
    await jest.advanceTimersByTimeAsync(0);
    const watchesOf = (relay: string) => watches().filter((call) => call.relay === relay).length;

    // Signed, by another author: outside the filter, never checked.
    const stranger = signEvent(
      { kind: 30078, created_at: 1_790_000_000, tags: [["d", "stranger"]], content: "" },
      new Uint8Array(32).fill(9)
    );
    relays.sendToWatches(RELAY, [stranger]);
    expect(checks).not.toHaveBeenCalled();

    // Its id right, its signature forged: each a full check, as many as the bound allows.
    const forged = (n: number) => ({ ...signed(`forged ${n}`), sig: "0".repeat(128) });
    relays.sendToWatches(
      RELAY,
      Array.from({ length: MAX_INVALID_EVENTS + 20 }, (_, n) => forged(n))
    );
    expect(checks).toHaveBeenCalledTimes(MAX_INVALID_EVENTS - 1);
    expect(watchesOf(RELAY)).toBe(1);
    expect([...relays.watches].map(({ relay }) => relay)).toEqual([OTHER]);

    // The other relay goes on.
    await relays.publishEvent(OTHER, signed("sound"), { channel: "account", timeoutMs: 1000 });
    await jest.advanceTimersByTimeAsync(0);
    expect(received).toEqual([["sound", OTHER]]);

    // Connected again later, as after a lost connection: the same lies cost the same bound again.
    await jest.advanceTimersByTimeAsync(WATCH_RETRY_MIN_MS);
    expect(watchesOf(RELAY)).toBe(2);
    checks.mockClear();
    relays.sendToWatches(
      RELAY,
      Array.from({ length: MAX_INVALID_EVENTS + 20 }, (_, n) => forged(n))
    );
    expect(checks).toHaveBeenCalledTimes(MAX_INVALID_EVENTS);
    await jest.advanceTimersByTimeAsync(WATCH_RETRY_MIN_MS);
    expect(watchesOf(RELAY)).toBe(2);
    await jest.advanceTimersByTimeAsync(WATCH_RETRY_MIN_MS);
    expect(watchesOf(RELAY)).toBe(3);
    stop();
  });

  it("stop with the call's signal", async () => {
    const controller = new AbortController();
    watchRelays({}, { ...CALL, signal: controller.signal }, () => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(relays.watches.size).toBe(1);
    controller.abort();
    expect(relays.watches.size).toBe(0);
  });
});

describe("writes the relays did not take", () => {
  const LIST = ["wss://a.example.com", "wss://b.example.com", "wss://c.example.com"];
  const key = new Uint8Array(32).fill(7);
  const record = (createdAt: number) =>
    signEvent({ kind: 30078, created_at: createdAt, tags: [["d", "x"]], content: "" }, key);
  const call = { relays: LIST, channel: "account" as const, timeoutMs: 1000, authKey: key };

  beforeEach(() => {
    resetLog();
    // The device's list, whose order "Relay N of M" follows.
    setCurrentRelays(LIST);
  });

  afterEach(() => {
    setCurrentRelays(null);
  });

  const writes = () =>
    readLog().entries.filter((entry) => / did not take a write$/.test(entry.event));

  /** The journal's entries about the relays' writes: event, kind, code, message. */
  const journaled = () =>
    writes()
      .map(({ event, error }) => [event, error?.kind, error?.code, error?.message])
      .sort();

  /** The levels of those entries, by event. */
  const levels = () => Object.fromEntries(writes().map(({ event, level }) => [event, level]));

  it("names each relay by its rank in the list, never its address, with how it failed", async () => {
    relays.readOnly.add(LIST[1]!);
    relays.unreachable.add(LIST[2]!);
    await expect(publishToQuorum(record(1_000), call, 2)).rejects.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(journaled()).toEqual([
      ["Relay 2 of 3 did not take a write", "RelayRefusal", "blocked", null],
      ["Relay 3 of 3 did not take a write", "RelayTimeout", null, null]
    ]);
    expect(levels()).toEqual({
      "Relay 2 of 3 did not take a write": "warning",
      "Relay 3 of 3 did not take a write": "warning"
    });
    expect(JSON.stringify(readLog().entries)).not.toContain("example.com");
  });

  /** Each kind of write, to `list`, a majority of it deciding: settled, its relays all through. */
  const WRITES: [string, (event: NostrEvent, list?: readonly string[]) => Promise<unknown>][] = [
    ["publishToRelays", (event, list = LIST) => publishToRelays(event, { ...call, relays: list })],
    ["publishAgain", (event, list = LIST) => publishAgain(event, { ...call, relays: list })],
    [
      "publishAgainToQuorum",
      (event, list = LIST) => publishAgainToQuorum(event, { ...call, relays: list }, 2)
    ],
    [
      "publishToQuorum",
      (event, list = LIST) => publishToQuorum(event, { ...call, relays: list }, 2).catch(() => null)
    ]
  ];
  const REFUSED = ["Relay 3 of 3 did not take a write", "RelayRefusal", "blocked", null];
  const HOUR = 60 * 60_000;
  /** What was left out of the journal, and that no entry says yet. */
  const leftOut = () => readLog().leftOut.map(({ event, count }) => [event, count]);
  const entries = () => readLog().entries.map(({ event, skipped }) => [event, skipped]);
  let date = 1_000;

  /** Writes a new record with `write`, until each relay answered. */
  async function writeNow(write = WRITES[0]![1], list: readonly string[] = LIST) {
    date += 1;
    await write(record(date), list);
    await jest.advanceTimersByTimeAsync(0);
  }

  describe("that reached their quorum", () => {
    beforeEach(() => {
      jest.useFakeTimers({ now: Date.parse("2026-10-15T08:00:00Z") });
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it.each(WRITES)("name a relay once, then count it (%s)", async (_, write) => {
      relays.readOnly.add(LIST[2]!);
      for (let n = 0; n < 3; n += 1) await writeNow(write);
      expect(journaled()).toEqual([REFUSED]);
      expect(leftOut()).toEqual([[REFUSED[0], 2]]);
    });

    it("name it once for hours of outage, whatever the kind of write", async () => {
      relays.readOnly.add(LIST[2]!);
      for (let n = 0; n < 24; n += 1) {
        await writeNow(WRITES[n % WRITES.length]![1]);
        await jest.advanceTimersByTimeAsync(HOUR / 2);
      }
      expect(journaled()).toEqual([REFUSED]);
      expect(leftOut()).toEqual([[REFUSED[0], 23]]);
    });

    it("name it again once it took a write and an hour passed, with how many were left out", async () => {
      relays.readOnly.add(LIST[2]!);
      for (let n = 0; n < 3; n += 1) await writeNow();
      relays.readOnly.delete(LIST[2]!);
      await writeNow();
      await jest.advanceTimersByTimeAsync(HOUR);
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      expect(entries()).toEqual([
        [REFUSED[0], 0],
        [REFUSED[0], 2]
      ]);
      expect(leftOut()).toEqual([]);
    });

    it("do not name again within the hour a relay that takes one write of two", async () => {
      for (let n = 0; n < 20; n += 1) {
        if (n % 2 === 0) relays.readOnly.add(LIST[2]!);
        else relays.readOnly.delete(LIST[2]!);
        await writeNow();
        await jest.advanceTimersByTimeAsync(2 * 60_000);
      }
      expect(journaled()).toEqual([REFUSED]);
      expect(leftOut()).toEqual([[REFUSED[0], 9]]);
    });

    it("count a relay that holds a newer version as one that works", async () => {
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      relays.readOnly.delete(LIST[2]!);
      await writeNow();
      const newest = date;
      relays.readOnly.add(LIST[2]!);
      await jest.advanceTimersByTimeAsync(HOUR / 2);
      await writeNow();
      relays.readOnly.delete(LIST[2]!);
      // Older than what each relay holds: "replaced:".
      await publishAgain(record(newest - 1), call);
      await jest.advanceTimersByTimeAsync(HOUR / 2);
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      expect(entries()).toEqual([
        [REFUSED[0], 0],
        [REFUSED[0], 1]
      ]);
    });

    it("name it for another kind of failure, and under another rank", async () => {
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      relays.unreachable.add(LIST[2]!);
      await writeNow();
      await writeNow();
      relays.unreachable.delete(LIST[2]!);
      setCurrentRelays([LIST[2]!, LIST[0]!, LIST[1]!]);
      await writeNow();
      expect(journaled()).toEqual([
        ["Relay 1 of 3 did not take a write", "RelayRefusal", "blocked", null],
        REFUSED,
        ["Relay 3 of 3 did not take a write", "RelayTimeout", null, null]
      ]);
    });

    it("follow each relay out of the device's list apart, without its address", async () => {
      const left = ["wss://left-a.example.com", "wss://left-b.example.com"];
      for (const relay of left) relays.readOnly.add(relay);
      for (let n = 0; n < 3; n += 1) await writeNow(WRITES[0]![1], [...LIST, ...left]);
      const event = "A relay out of the device's list did not take a write";
      expect(entries()).toEqual([
        [event, 0],
        [event, 0]
      ]);
      expect(leftOut()).toEqual([[event, 4]]);
      expect(JSON.stringify(readLog())).not.toContain("example.com");
    });

    it("say nothing before their outcome, which a failure come first waits for", async () => {
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      // Refused at once, the others late: not known yet whether the write is lost.
      for (const relay of LIST.slice(0, 2)) relays.latency.set(relay, 500);
      const reached = publishToRelays(record((date += 1)), call);
      await jest.advanceTimersByTimeAsync(100);
      expect(leftOut()).toEqual([]);
      await jest.advanceTimersByTimeAsync(400);
      await reached;
      expect(journaled()).toEqual([REFUSED]);
      expect(leftOut()).toEqual([[REFUSED[0], 1]]);
    });

    it("are told apart from a write that did not, whose every failure is written", async () => {
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      relays.readOnly.add(LIST[1]!);
      const second = ["Relay 2 of 3 did not take a write", "RelayRefusal", "blocked", null];
      await writeNow();
      await writeNow();
      expect(journaled()).toEqual([second, second, REFUSED, REFUSED, REFUSED]);
      expect(leftOut()).toEqual([]);
      // The write that decides comes late: the failure waits, then is written, though known.
      relays.readOnly.delete(LIST[1]!);
      relays.latency.set(LIST[1]!, Infinity);
      const lost = publishToQuorum(record((date += 1)), call, 3).catch(() => "lost");
      await jest.advanceTimersByTimeAsync(0);
      expect(await lost).toBe("lost");
      expect(journaled().filter(([event]) => event === REFUSED[0])).toHaveLength(4);
    });

    it("name again a relay that failed before the journal was removed", async () => {
      relays.readOnly.add(LIST[2]!);
      await writeNow();
      clearLog();
      await writeNow();
      expect(journaled()).toEqual([REFUSED]);
      expect(leftOut()).toEqual([]);
    });
  });

  it("ranks a relay in the device's list, not in a call over a part of it", async () => {
    relays.readOnly.add(LIST[2]!);
    // Two relays of three, as a majority still lacking a record (relaysLacking, session.ts).
    await publishToRelays(record(1_000), { ...call, relays: [LIST[0]!, LIST[2]!] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(journaled()).toEqual([
      ["Relay 3 of 3 did not take a write", "RelayRefusal", "blocked", null]
    ]);
    expect(JSON.stringify(readLog().entries)).not.toContain("example.com");
  });

  it("tells a relay out of the device's list apart, without a rank", async () => {
    const left = "wss://left.example.com";
    relays.readOnly.add(left);
    relays.unreachable.add(LIST[1]!);
    // The device's list and a relay it left, as the backup and the notice of a move go.
    await publishToRelays(record(1_000), { ...call, relays: [...LIST, left] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(journaled()).toEqual([
      ["A relay out of the device's list did not take a write", "RelayRefusal", "blocked", null],
      ["Relay 2 of 3 did not take a write", "RelayTimeout", null, null]
    ]);
    expect(JSON.stringify(readLog().entries)).not.toContain("example.com");
  });

  it("names no relay that holds a newer version, nor a write aborted", async () => {
    await publishToRelays(record(2_000), call);
    // Older than what the relays hold: "replaced:", the record is there.
    await publishAgain(record(1_000), call);
    const controller = new AbortController();
    controller.abort();
    await publishToRelays(record(3_000), { ...call, signal: controller.signal });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(journaled()).toEqual([]);
  });

  describe("of a relay sattle.me retired", () => {
    const [retired] = [...RETIRED_RELAYS.keys()] as [string];
    const list = [LIST[0]!, retired, LIST[2]!];

    /** The journal names no relay's address. */
    function expectNoAddress() {
      const journal = JSON.stringify(readLog());
      for (const relay of [...LIST, retired]) {
        expect(journal).not.toContain(relay.slice("wss://".length));
      }
    }

    it("are told apart by its rank, as an info, a relay in service staying a warning", async () => {
      setCurrentRelays(list);
      relays.readOnly.add(retired);
      relays.unreachable.add(LIST[2]!);
      await publishToRelays(record(1_000), { ...call, relays: list });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(journaled()).toEqual([
        ["Relay 3 of 3 did not take a write", "RelayTimeout", null, null],
        ["Retired relay 2 of 3 did not take a write", "RelayRefusal", "blocked", null]
      ]);
      expect(levels()).toEqual({
        "Relay 3 of 3 did not take a write": "warning",
        "Retired relay 2 of 3 did not take a write": "info"
      });
      expectNoAddress();
    });

    it("are told without a rank once it is out of the device's list, as an info", async () => {
      relays.readOnly.add(retired);
      await publishToRelays(record(1_000), { ...call, relays: [...LIST, retired] });
      await new Promise((resolve) => setTimeout(resolve, 0));
      const event = "A retired relay out of the device's list did not take a write";
      expect(journaled()).toEqual([[event, "RelayRefusal", "blocked", null]]);
      expect(levels()).toEqual({ [event]: "info" });
      expectNoAddress();
    });

    describe("one after the other", () => {
      const event = "Retired relay 2 of 3 did not take a write";

      beforeEach(() => {
        jest.useFakeTimers({ now: Date.parse("2026-10-15T08:00:00Z") });
        setCurrentRelays(list);
        relays.readOnly.add(retired);
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it("are told once, then counted, while the others reach the quorum", async () => {
        for (let n = 0; n < 3; n += 1) await writeNow(WRITES[0]![1], list);
        expect(entries()).toEqual([[event, 0]]);
        expect(levels()).toEqual({ [event]: "info" });
        expect(leftOut()).toEqual([[event, 2]]);
        expectNoAddress();
      });

      it("are each told, as an info, when the write missed its quorum", async () => {
        relays.readOnly.add(LIST[2]!);
        for (let n = 0; n < 3; n += 1) await writeNow(WRITES[0]![1], list);
        expect(entries().filter(([name]) => name === event)).toEqual([
          [event, 0],
          [event, 0],
          [event, 0]
        ]);
        expect(levels()).toEqual({ [event]: "info", [REFUSED[0]!]: "warning" });
        expect(leftOut()).toEqual([]);
        expectNoAddress();
      });
    });

    it("are not told when it holds a newer version, nor when the write is aborted", async () => {
      setCurrentRelays(list);
      await publishToRelays(record(2_000), { ...call, relays: list }, { quorum: "all" });
      await publishAgain(record(1_000), { ...call, relays: list });
      const controller = new AbortController();
      controller.abort();
      await publishToRelays(record(3_000), { ...call, relays: list, signal: controller.signal });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(journaled()).toEqual([]);
      expectNoAddress();
    });
  });
});

describe("the probe of each relay (Test the connection)", () => {
  const LIST = ["wss://a.example.com", "wss://b.example.com", "wss://c.example.com"];
  const key = new Uint8Array(32).fill(9);
  const event = signEvent({ kind: 30078, created_at: 1_000, tags: [["d", "t"]], content: "" }, key);

  it("tells each relay's read, write or failure, and how many took the write", async () => {
    relays.readOnly.add(LIST[1]!);
    relays.unreachable.add(LIST[2]!);
    const heard: string[] = [];
    const written = await probeEachRelay(
      { kinds: [30078], authors: ["b".repeat(64)] },
      event,
      { relays: LIST, channel: "single", timeoutMs: 1000, authKey: key },
      {
        onRead: (relay) => heard.push(`read ${relay}`),
        onWritten: (relay) => heard.push(`written ${relay}`),
        onFailure: (relay, error, read) =>
          heard.push(`${read ? "write" : "read"} failed ${relay}: ${(error as Error).name}`)
      }
    );
    expect(written).toBe(1);
    expect(heard.sort()).toEqual(
      [
        `read ${LIST[0]}`,
        `written ${LIST[0]}`,
        `read ${LIST[1]}`,
        `write failed ${LIST[1]}: RelayRefusal`,
        `read failed ${LIST[2]}: RelayTimeout`
      ].sort()
    );
  });
});
