import { RELAY_TEST_RECORD_LIFETIME_S, RELAY_TEST_TIMEOUT_MS } from "@/config/relays";
import {
  relayStatus,
  relayTest,
  resetRelayStatuses,
  testRecord,
  testRelays,
  testRelaysAskingAccess,
  timedOut
} from "@/features/relays/relay-test";
import { nowUnix } from "@/lib/clock";
import { isValidEvent, type NostrEvent } from "@/lib/nostr/event";
import { nostrKeys } from "@/lib/nostr/keys";
import * as localNetwork from "@/lib/nostr/local-network";
import type { RelayFilter, RelayOptions } from "@/lib/nostr/relay";
import { QueryClosed, RelayClosed, RelayTimeout } from "@/lib/nostr/relay-errors";
import { RECORD_KIND } from "@/lib/nostr/record";
import { secureRandomBytes } from "@/lib/random";

import type * as RelaysFake from "../../jest/nostr-relays";

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

/*
 * "Test the connection": each relay is read, then written to, and its light changes as soon as
 * that relay took the write or failed, not once the slowest one did. Green only for a relay that
 * does both.
 */

const FAST = "wss://fast.example.com";
const SLOW = "wss://slow.example.com";
const DOWN = "wss://down.example.com";

/** Lets the pending promises run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Holds the next probe of each relay of `held` until the returned function is called. */
function holdProbes(...relaysHeld: string[]): () => void {
  const held = new Set(relaysHeld);
  let release = () => undefined as void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const probe = relays.probeRelay;
  const spy = jest.spyOn(relays, "probeRelay").mockImplementation(async (url, ...args) => {
    if (held.delete(url)) await released;
    return probe(url, ...args);
  });
  return () => {
    release();
    spy.mockRestore();
  };
}

/** Each relay's probe rejects as `outcome` says: after its read answered, or before. */
function failProbes(outcome: (url: string) => { read: boolean; error: Error }) {
  return jest
    .spyOn(relays, "probeRelay")
    .mockImplementation(async (url, _filter, _event, _options, onRead) => {
      const { read, error } = outcome(url);
      if (read) onRead();
      throw error;
    });
}

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  resetRelayStatuses();
  relays.resetRelays();
});

describe("testing the relays", () => {
  it("shows each relay's outcome as soon as it is known", async () => {
    relays.unreachable.add(DOWN);
    const release = holdProbes(SLOW);
    const test = testRelays([FAST, SLOW, DOWN]);
    expect([FAST, SLOW, DOWN].map(relayStatus)).toEqual(["testing", "testing", "testing"]);

    await settle();
    // The slow relay has not answered yet: the others already show theirs.
    expect([FAST, SLOW, DOWN].map(relayStatus)).toEqual(["reachable", "testing", "unreachable"]);

    release();
    await expect(test).resolves.toBe(false);
    expect([FAST, SLOW, DOWN].map(relayStatus)).toEqual(["reachable", "reachable", "unreachable"]);
  });

  it("tells a relay that answers reads but refuses writes from a reachable one", async () => {
    // A full disk, a write policy: the relay serves the read, then refuses the record.
    relays.readOnly.add(SLOW);
    await expect(testRelays([FAST, SLOW])).resolves.toBe(false);
    expect([FAST, SLOW].map(relayStatus)).toEqual(["reachable", "readonly"]);
    expect(relayTest(SLOW)).toMatchObject({ status: "readonly", write: "refused" });
    expect(relayTest(SLOW).elapsedMs).not.toBeNull();
    expect(timedOut(relayTest(SLOW))).toBe(false);
  });

  it("counts a write not confirmed in time as one the relay does not take", async () => {
    jest.useFakeTimers();
    // It never answers a write, its reads served at once.
    relays.writeLatency.set(SLOW, Infinity);
    const test = testRelays([FAST, SLOW]);
    await jest.advanceTimersByTimeAsync(0);
    expect(relayStatus(FAST)).toBe("reachable");
    // Read, its write under way.
    expect(relayTest(SLOW)).toEqual({ status: "testing", elapsedMs: null, read: true });

    // The write gets its own RELAY_TEST_TIMEOUT_MS, after the read.
    await jest.advanceTimersByTimeAsync(RELAY_TEST_TIMEOUT_MS - 1);
    expect(relayStatus(SLOW)).toBe("testing");
    await jest.advanceTimersByTimeAsync(1);
    await expect(test).resolves.toBe(false);
    expect(relayTest(SLOW)).toMatchObject({ status: "readonly", write: "timeout" });
    // Not unreachable: it answered the read.
    expect(timedOut(relayTest(SLOW))).toBe(false);
  });

  it("counts a connection cut after the read as a relay that does not take the write", async () => {
    failProbes((url) => ({ read: true, error: new RelayClosed(url) }));
    await testRelays([SLOW]);
    expect(relayTest(SLOW)).toMatchObject({ status: "readonly", write: "lost" });

    failProbes((url) => ({ read: true, error: new RelayTimeout(url) }));
    await testRelays([SLOW]);
    expect(relayTest(SLOW)).toMatchObject({ status: "readonly", write: "timeout" });
  });

  it("shows a relay whose read answered as testing until its write is known", async () => {
    const release = relays.holdPublishes();
    const test = testRelays([FAST]);
    await settle();
    expect(relayTest(FAST)).toEqual({ status: "testing", elapsedMs: null, read: true });
    release();
    await expect(test).resolves.toBe(true);
    expect(relayStatus(FAST)).toBe("reachable");
  });

  it("tells a relay that gives an author's records to that author only from an unreachable one", async () => {
    // It answers, but closes the test's query ("restricted:"): the test reads a key's records as
    // another key, as a point of sale, an employee's device or a payer reads the app's records.
    relays.authorReads.add(SLOW);
    relays.unreachable.add(DOWN);
    await expect(testRelays([FAST, SLOW, DOWN])).resolves.toBe(false);
    expect([FAST, SLOW, DOWN].map(relayStatus)).toEqual(["reachable", "restricted", "unreachable"]);
    expect(relayTest(SLOW).elapsedMs).not.toBeNull();
    expect(timedOut(relayTest(SLOW))).toBe(false);
    // Its read refused: no write tried.
    expect(
      relays.calls.filter((call) => call.relay === SLOW).map((call) => call.operation)
    ).toEqual(["query"]);
  });

  it("counts a relay that still asks to authenticate once the test did as restricted", async () => {
    failProbes((url) => ({
      read: false,
      error: new QueryClosed(url, "auth-required: members only")
    }));
    await testRelays([SLOW]);
    expect(relayStatus(SLOW)).toBe("restricted");
  });

  it("counts a relay that closed the query for another reason as unreachable", async () => {
    failProbes((url) => ({ read: false, error: new QueryClosed(url, "rate-limited: slow down") }));
    await testRelays([SLOW]);
    expect(relayStatus(SLOW)).toBe("unreachable");
  });

  it("resolves with whether every relay took the write", async () => {
    await expect(testRelays([FAST, SLOW])).resolves.toBe(true);
    relays.unreachable.add(SLOW);
    await expect(testRelays([FAST, SLOW])).resolves.toBe(false);
    relays.unreachable.delete(SLOW);
    relays.readOnly.add(SLOW);
    await expect(testRelays([FAST, SLOW])).resolves.toBe(false);
  });

  it("reads then writes each relay once, over a connection of its own", async () => {
    const probe = jest.spyOn(relays, "probeRelay");
    await testRelays([FAST, SLOW]);
    expect(probe.mock.calls.map(([url]) => url).sort()).toEqual([FAST, SLOW]);
    for (const relay of [FAST, SLOW]) {
      const calls = relays.calls.filter((call) => call.relay === relay);
      expect(calls.map(({ operation, channel }) => [operation, channel])).toEqual([
        ["query", "single"],
        ["publish", "single"]
      ]);
    }
  });

  it("writes a sealed record of a key of its own, which the relays drop an hour later", async () => {
    const probe = jest.spyOn(relays, "probeRelay");
    const before = nowUnix();
    await testRelays([FAST, SLOW]);
    const [, filter, event, options] = probe.mock.calls[0]! as [
      string,
      RelayFilter,
      NostrEvent,
      RelayOptions,
      () => void
    ];
    // One record for every relay.
    expect(probe.mock.calls.every(([, , other]) => other === event)).toBe(true);
    expect(isValidEvent(event)).toBe(true);
    expect(event.kind).toBe(RECORD_KIND);
    expect(event.created_at).toBeGreaterThanOrEqual(before);
    expect(event.created_at).toBeLessThanOrEqual(nowUnix());
    const tags = Object.fromEntries(event.tags);
    // An opaque address, and its end (NIP-40).
    expect(tags.d).toMatch(/^[0-9a-f]{64}$/);
    expect(Number(tags.expiration)).toBe(event.created_at + RELAY_TEST_RECORD_LIFETIME_S);
    // Sealed: nothing readable in it.
    expect(event.content).not.toContain("relay-test");
    // The relays keep it: it is stored as any record.
    expect(relays.stored.get(FAST)).toEqual([event]);

    // Signed by the key the test authenticates as, which is not the author it reads: a relay that
    // gives an author's events to that author only refuses the read, as for the app's readers.
    expect(options.channel).toBe("single");
    expect(options.timeoutMs).toBe(RELAY_TEST_TIMEOUT_MS);
    expect(options.authKeys).toHaveLength(1);
    expect(filter).toEqual({ kinds: [RECORD_KIND], authors: [expect.any(String)], limit: 1 });
    expect(filter.authors![0]).not.toBe(event.pubkey);
    // Wiped once the test is done.
    expect(options.authKeys![0]).toEqual(new Uint8Array(32));
  });

  it("seals the record with the signer's key, each time at another address", () => {
    const signer = secureRandomBytes(32);
    const first = testRecord(signer);
    const second = testRecord(signer);
    expect(first.pubkey).toBe(nostrKeys(signer).publicKey);
    expect(first.tags[0]![1]).not.toBe(second.tags[0]![1]);
  });

  it("never lets an earlier test that ends later overwrite a relay's light", async () => {
    const release = holdProbes(SLOW);
    const first = testRelays([SLOW]);
    await settle();
    // Tested again meanwhile, out of reach now: red, whatever the first test finds after.
    relays.unreachable.add(SLOW);
    await testRelays([SLOW]);
    expect(relayStatus(SLOW)).toBe("unreachable");

    relays.unreachable.delete(SLOW);
    release();
    await first;
    expect(relayStatus(SLOW)).toBe("unreachable");
  });

  it("keeps a relay testing while the browser is asked, whatever an earlier test finds", async () => {
    const LOCAL = "wss://umbrel-1.example.ts.net:8443";
    const release = holdProbes(LOCAL);
    const first = testRelays([LOCAL]);
    await settle();
    let answer = (_: null) => undefined as void;
    jest
      .spyOn(localNetwork, "askLocalNetworkAccess")
      .mockImplementation(() => new Promise((resolve) => (answer = resolve)));
    const second = testRelaysAskingAccess([LOCAL]);
    expect(relayStatus(LOCAL)).toBe("testing");

    // The earlier test ends while the browser asks: not this test's outcome.
    release();
    await first;
    expect(relayStatus(LOCAL)).toBe("testing");

    relays.unreachable.add(LOCAL);
    answer(null);
    await expect(second).resolves.toBe(false);
    expect(relayStatus(LOCAL)).toBe("unreachable");
  });

  // How long each relay took, on the monotonic clock.
  it("measures how long each relay took to answer or fail", async () => {
    relays.unreachable.add(DOWN);
    const release = holdProbes(SLOW, DOWN);
    let clock = 1_000;
    jest.spyOn(performance, "now").mockImplementation(() => clock);
    const test = testRelays([FAST, SLOW, DOWN]);
    expect(relayTest(SLOW)).toEqual({ status: "testing", elapsedMs: null });
    await settle();
    expect(relayTest(FAST)).toEqual({ status: "reachable", elapsedMs: 0 });

    clock += RELAY_TEST_TIMEOUT_MS;
    release();
    await test;
    expect(relayTest(SLOW)).toEqual({ status: "reachable", elapsedMs: RELAY_TEST_TIMEOUT_MS });
    expect(relayTest(DOWN)).toEqual({ status: "unreachable", elapsedMs: RELAY_TEST_TIMEOUT_MS });
    // Unreachable for want of an answer in time, not for a failure sooner.
    expect(timedOut(relayTest(DOWN))).toBe(true);
    expect(timedOut(relayTest(SLOW))).toBe(false);
    expect(timedOut({ status: "unreachable", elapsedMs: 120 })).toBe(false);
    expect(relayTest("wss://never.example.com")).toEqual({ status: "untested", elapsedMs: null });
  });
});
