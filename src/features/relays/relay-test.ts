import { bytesToHex } from "@noble/hashes/utils.js";
import { useSyncExternalStore } from "react";

import {
  LOCAL_NETWORK_PROMPT_TIMEOUT_MS,
  RELAY_TEST_RECORD_LIFETIME_S,
  RELAY_TEST_TIMEOUT_MS
} from "@/config/relays";
import { nowUnix } from "@/lib/clock";
import type { NostrEvent } from "@/lib/nostr/event";
import { randomNostrKeys } from "@/lib/nostr/keys";
import { askLocalNetworkAccess } from "@/lib/nostr/local-network";
import {
  localNetworkPermission,
  recordLocalNetworkPermission,
  subscribeLocalNetworkPermission,
  type LocalNetworkPermission
} from "@/lib/nostr/local-network-permission";
import { probeEachRelay } from "@/lib/nostr/pool";
import { RelayRefusal, RelayTimeout, refusesReads } from "@/lib/nostr/relay-errors";
import { RECORD_KIND, sealRecord } from "@/lib/nostr/record";
import { secureRandomBytes } from "@/lib/random";
import { mayBeOnLocalNetwork } from "@/lib/relays/list";

/*
 * "Test the connection": each relay of a list is read, then written to, over a connection of the
 * test's own (probeEachRelay), as the app reads and writes there. Reachable ("Connected") only once
 * it answered the read (NIP-01 EOSE, after its authentication when it asks for one) and took the
 * write (NIP-01 `OK` true): a relay that answers reads while it refuses writes (a full disk, a
 * write policy) or never confirms them, lets the app read and nothing more, and every record the
 * app writes to a majority fails once a majority of the list is so. The light of each relay: green
 * reachable, yellow not tested or being tested, red read-only, unreachable or restricted; and how
 * long it took. Kept in memory for the launch, so that the lists shown elsewhere show the last
 * test.
 *
 * Restricted: the relay answered, but refused the query for whom it comes
 * from (refusesReads). The read names the records of a key that is not the one the call
 * authenticates as (the test's key, which signs the write): as a point of sale reads the
 * catalogue, an employee's device its channel, a payer a link or the
 * registry, with keys that never signed what they read. A relay that gives an author's events to
 * that author only (NIP-42 lets a relay restrict reads so), or to the keys it lets in, refuses it,
 * as it would refuse them. Nothing announces it beforehand (NIP-11 tells restricted writes and
 * required authentication, never restricted reads): only such a query shows it. Its write is then
 * not tried.
 *
 * The write: a record as the app seals every one (kind 30078, an opaque random address, NIP-44
 * content padded), of a key made for the test and of no account, that the relays drop
 * RELAY_TEST_RECORD_LIFETIME_S later (NIP-40). Never deleted: its expiration is enough. A relay
 * that takes the app's records only from keys it knows refuses it, rightly: the app writes with new
 * keys (sales, employees, payment links).
 */

export type RelayStatus =
  "untested" | "testing" | "reachable" | "readonly" | "unreachable" | "restricted";

/**
 * Why a relay that answered the read did not take the write: it refused it (NIP-01 `OK` false),
 * did not confirm it within RELAY_TEST_TIMEOUT_MS, or its connection ended first.
 */
export type WriteFailure = "refused" | "timeout" | "lost";

export type RelayTest = {
  status: RelayStatus;
  /**
   * Once tested: the milliseconds from the test's start to the relay's last answer or failure,
   * connection included (the test opens a connection of its own, relay.ts: what the app's first
   * call to the relay costs). Null before.
   */
  elapsedMs: number | null;
  /** "testing": true once the relay answered the read, its write under way. */
  read?: true;
  /** "readonly": why its write failed. */
  write?: WriteFailure;
};

/** The `t` of the record each test writes (record.ts): nobody ever opens it. */
const TEST_RECORD_TYPE = "relay-test";

const UNTESTED: RelayTest = { status: "untested", elapsedMs: null };
const TESTING: RelayTest = { status: "testing", elapsedMs: null };
const READ: RelayTest = { status: "testing", elapsedMs: null, read: true };

let tests: ReadonlyMap<string, RelayTest> = new Map();
/** Each relay's latest test, so that an earlier one ending later never overwrites its light. */
const runs = new Map<string, symbol>();
const listeners = new Set<() => void>();

function set(next: ReadonlyMap<string, RelayTest>) {
  tests = next;
  for (const listener of listeners) listener();
}

/**
 * `relays` "testing" from now on: a test of them still under way no longer changes their lights
 * (testRelaysAskingAccess, while the browser asks: an earlier test ending then would show its
 * outcome as this one's).
 */
function setTesting(relays: readonly string[]) {
  for (const relay of relays) runs.delete(relay);
  set(new Map([...tests, ...relays.map((relay) => [relay, TESTING] as const)]));
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The status of `relay`: the last test's, "untested" before any. */
export function relayStatus(relay: string): RelayStatus {
  return relayTest(relay).status;
}

/** The last test of `relay`: its status and how long it took. */
export function relayTest(relay: string): RelayTest {
  return tests.get(relay) ?? UNTESTED;
}

/** The tests of the relays, followed: the editor shows their lights and how long they took. */
export function useRelayTests(): (relay: string) => RelayTest {
  const current = useSyncExternalStore(subscribe, () => tests);
  return (relay) => current.get(relay) ?? UNTESTED;
}

/** The statuses of the relays, followed: the screens show their lights. */
export function useRelayStatuses(): (relay: string) => RelayStatus {
  const test = useRelayTests();
  return (relay) => test(relay).status;
}

/** Unreachable because it did not answer within RELAY_TEST_TIMEOUT_MS (not a failure sooner). */
export function timedOut(test: RelayTest): boolean {
  return (
    test.status === "unreachable" &&
    test.elapsedMs !== null &&
    test.elapsedMs >= RELAY_TEST_TIMEOUT_MS
  );
}

/**
 * The browser's local network permission as the last request for it left it ("Test the
 * connection", or a connection to a relay it may count as local), followed: null in the apps.
 */
export function useLocalNetworkPermission(): LocalNetworkPermission | null {
  return useSyncExternalStore(subscribeLocalNetworkPermission, localNetworkPermission);
}

/** Why a write failed after the read answered (WriteFailure). */
function writeFailureOf(error: unknown): WriteFailure {
  if (error instanceof RelayRefusal) return "refused";
  return error instanceof RelayTimeout ? "timeout" : "lost";
}

/** The record the test writes, signed by `signer` (see above). */
export function testRecord(signer: Uint8Array): NostrEvent {
  const createdAt = nowUnix();
  return sealRecord({
    type: TEST_RECORD_TYPE,
    value: null,
    signer,
    // Opened by nobody: a key of its own, gone with it.
    encryptionKey: secureRandomBytes(32),
    address: bytesToHex(secureRandomBytes(32)),
    createdAt,
    expiresAt: createdAt + RELAY_TEST_RECORD_LIFETIME_S
  });
}

/**
 * Tests the relays of `relays`, in parallel, each read then written to within RELAY_TEST_TIMEOUT_MS
 * a step: they are "testing" meanwhile (`read` once the read answered), then each "reachable",
 * "readonly", "restricted" or "unreachable" as soon as it took the write, failed it, refused the
 * read or failed it, without waiting for the others (else the lights would change all at
 * once, with the slowest relay), with the time it took (RelayTest). Resolves with whether all of
 * them took the write. Never rejects.
 */
export async function testRelays(relays: readonly string[]): Promise<boolean> {
  if (relays.length === 0) return true;
  setTesting(relays);
  const run = Symbol("relay test");
  for (const relay of relays) runs.set(relay, run);
  // The monotonic clock: a change of the device's clock during the test changes nothing. Read
  // again right before the relays' calls start their timers (the test key made first), so that a
  // relay timed out is the one past RELAY_TEST_TIMEOUT_MS (timedOut).
  let started = performance.now();
  const settle = (relay: string, outcome: Omit<RelayTest, "elapsedMs">) => {
    if (runs.get(relay) !== run) return;
    runs.delete(relay);
    const elapsedMs = Math.max(0, Math.round(performance.now() - started));
    set(new Map([...tests, [relay, { ...outcome, elapsedMs }]]));
  };
  const read = (relay: string) => {
    if (runs.get(relay) !== run) return;
    set(new Map([...tests, [relay, READ]]));
  };
  let written = 0;
  let key: Uint8Array | null = null;
  try {
    const keys = randomNostrKeys();
    key = keys.secretKey;
    // Another key's records: the test key authenticates and signs, never the author read.
    const filter = { kinds: [RECORD_KIND], authors: [randomNostrKeys().publicKey], limit: 1 };
    const call = {
      channel: "single" as const,
      relays,
      timeoutMs: RELAY_TEST_TIMEOUT_MS,
      authKey: keys.secretKey
    };
    const event = testRecord(keys.secretKey);
    started = performance.now();
    written = await probeEachRelay(filter, event, call, {
      onRead: read,
      onWritten: (relay) => settle(relay, { status: "reachable" }),
      onFailure: (relay, error, answered) =>
        settle(
          relay,
          answered
            ? { status: "readonly", write: writeFailureOf(error) }
            : { status: refusesReads(error) ? "restricted" : "unreachable" }
        )
    });
  } catch {
    // Not expected (it never rejects; the test key cannot be made): a relay still "testing" turns
    // red below.
  } finally {
    // Its calls are done (probeEachRelay waits for every relay): it signs nothing more.
    key?.fill(0);
  }
  for (const relay of relays) settle(relay, { status: "unreachable" });
  return written === relays.length;
}

/**
 * "Test the connection": on the web, when `list` holds a relay the
 * browser may count as one of the local network (mayBeOnLocalNetwork: a Tailscale name, a name of
 * the local network), first asks the browser for local network access (askLocalNetworkAccess, which
 * waits for the merchant's answer), so that the test can reach it; then tests `list` (testRelays).
 * The relays are "testing" meanwhile. Nothing is asked in the apps, nor without such a relay.
 */
export async function testRelaysAskingAccess(list: readonly string[]): Promise<boolean> {
  const local = list.filter(mayBeOnLocalNetwork);
  if (local.length > 0) {
    setTesting(list);
    let permission: LocalNetworkPermission | null = null;
    try {
      permission = await askLocalNetworkAccess(local, LOCAL_NETWORK_PROMPT_TIMEOUT_MS);
    } catch {
      // Never expected (it never rejects): the test goes on.
    }
    recordLocalNetworkPermission(permission);
  }
  return testRelays(list);
}

/** Tests only: forgets the statuses. */
export function resetRelayStatuses(): void {
  runs.clear();
  set(new Map());
  recordLocalNetworkPermission(null);
}
