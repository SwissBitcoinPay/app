import { useSyncExternalStore } from "react";

import { majority } from "@/config/registry";
import { getAccountSettings, getAccountTeamKeys } from "@/features/account/session";
import { nowUnix } from "@/lib/clock";
import {
  featurePreviewsEvent,
  featurePreviewsFilter,
  featurePreviewsOf,
  holdsAll,
  mergeKnown,
  type PreviewsKnown
} from "@/lib/feature-previews/record";
import { loadStoredPreviews, saveStoredPreviews } from "@/lib/feature-previews/state-store";
import { logFailure } from "@/lib/log/log";
import {
  copyEveryEvent,
  publishAgainToQuorum,
  queryRelays,
  type RelayCall
} from "@/lib/nostr/pool";
import { signedAt } from "@/lib/nostr/record";
import { activeSlot } from "@/lib/profiles/slots";
import { sameRelayList } from "@/lib/relays/list";
import { deriveFeaturePreviewKeys, type FeaturePreviewKeys, type TeamKeys } from "@/lib/team/keys";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";

/*
 * What the profile shown knows of the feature previews (src/lib/feature-previews/): "unknown" until
 * proven, and nothing shows while it is (a preview not read yet is never one not seen).
 *
 * An account's: read from its relays at each opening and each return of the app to the
 * foreground (usePreviews.ts). A majority of them must answer; the union of every copy they hold and
 * of the device's copy is then known, saved on the device, and published again when a majority of
 * the relays does not hold all of it (dated after the newest copy). A copy of a newer format leaves
 * it unknown, never written over. A preview closed or tried (markPreviewSeen) leaves at once, is
 * saved on the device first, then published the same way; a failure is logged and the next sync
 * publishes it.
 *
 * An employee's profile has no account: the device's copy alone, read from its slot's store.
 */

/** Whose previews: the account's (its relays and the device), or the device's copy alone. */
export type PreviewsSource = "account" | "device";

/** What a device of no profile knows: nothing seen, shown from any version. */
const NOTHING: PreviewsKnown = { since: null, seen: [] };

type Run = {
  /** Whose: the account's team key, or the slot of the device's copy. */
  scope: string;
  /** Null: unknown. */
  known: PreviewsKnown | null;
};

let run: Run | null = null;
/** One read or write at a time: a sync and a preview closed never cross. */
let queue: Promise<void> = Promise.resolve();
/** The open account whose writes "Delete account" holds (holdFeaturePreviews). */
let held: TeamKeys | null = null;
/** The dates this device signed the record at (signedAt). */
const signed = new Map<string, number>();
const listeners = new Set<() => void>();

function scopeOf(source: PreviewsSource): string | null {
  if (source === "device") return `slot:${activeSlot()}`;
  const team = getAccountTeamKeys();
  return team ? `account:${team.publicKey}` : null;
}

function setKnown(scope: string, known: PreviewsKnown | null): void {
  if (run?.scope === scope && run.known === known) return;
  run = { scope, known };
  for (const listener of listeners) listener();
}

function knownIn(scope: string): PreviewsKnown | null {
  return run?.scope === scope ? run.known : null;
}

function enqueue(task: () => Promise<void>): Promise<void> {
  const next = queue.then(task).catch((error: unknown) => {
    logFailure("Syncing the feature previews failed", error);
  });
  queue = next;
  return next;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** What the profile of `source` knows of its previews; null while unknown. */
export function useKnownPreviews(source: PreviewsSource): PreviewsKnown | null {
  const read = () => {
    const scope = scopeOf(source);
    return scope === null ? null : knownIn(scope);
  };
  return useSyncExternalStore(subscribe, read, read);
}

function sameKnown(a: PreviewsKnown, b: PreviewsKnown): boolean {
  return a.since === b.since && a.seen.length === b.seen.length && holdsAll(a, b);
}

/** The device's copy (null: none), or "foreign" (unreadable: nothing shown, never written). */
async function readDevice(): Promise<PreviewsKnown | null | "foreign"> {
  return loadStoredPreviews();
}

function relayCall(keys: FeaturePreviewKeys, relays: readonly string[]): RelayCall {
  return {
    relays,
    channel: "account",
    timeoutMs: TEAM_TIMEOUT_MS.background,
    authKey: keys.nostr.secretKey
  };
}

async function syncDevice(scope: string): Promise<void> {
  const stored = await readDevice();
  if (stored === "foreign") {
    setKnown(scope, null);
    return;
  }
  const memory = knownIn(scope);
  setKnown(scope, memory ? mergeKnown(stored ?? NOTHING, memory) : (stored ?? NOTHING));
}

async function syncAccount(scope: string): Promise<void> {
  const team = getAccountTeamKeys();
  const settings = getAccountSettings();
  if (!team || !settings || scopeOf("account") !== scope) return;
  const stored = await readDevice();
  if (stored === "foreign") {
    setKnown(scope, null);
    return;
  }
  const keys = deriveFeaturePreviewKeys(team);
  const relays = settings.relays;
  const quorum = majority(relays.length);
  const call = relayCall(keys, relays);
  const answers = await queryRelays(featurePreviewsFilter(keys), call, { quorum: "majority" });
  // Closed, or another account opened, meanwhile: what was read is not this one's any more.
  if (scopeOf("account") !== scope) return;
  if (answers.size < quorum) return;
  const read = featurePreviewsOf(keys, answers);
  if (read.newer) {
    setKnown(scope, null);
    return;
  }
  // The relays' `since` first (the account's creation), then the device's; every id of the three.
  let known = mergeKnown(read.known ?? NOTHING, stored ?? NOTHING);
  const memory = knownIn(scope);
  if (memory) known = mergeKnown(known, memory);
  if (!stored || !sameKnown(known, stored)) await saveStoredPreviews(known);
  setKnown(scope, known);
  const holding = [...read.copies.values()].filter((copy) => copy && holdsAll(copy, known));
  if (holding.length >= quorum || held === team) return;
  const at = signedAt(signed, keys.address, Math.max(nowUnix(), (read.newestAt ?? -1) + 1));
  const took = await publishAgainToQuorum(
    featurePreviewsEvent(keys, { ...known, updatedAt: at }),
    call,
    quorum
  );
  if (!took) logFailure("Publishing the feature previews seen: no majority of the relays took it");
}

/**
 * Reads what the profile of `source` knows (see above): the account's relays and the device's copy,
 * or the device's copy alone. One at a time. Never rejects; without an open account, nothing.
 */
export function syncFeaturePreviews(source: PreviewsSource): Promise<void> {
  return enqueue(async () => {
    const scope = scopeOf(source);
    if (scope === null) return;
    await (source === "account" ? syncAccount(scope) : syncDevice(scope));
  });
}

/**
 * The preview `id` closed or tried: it leaves at once, saved on the device, then on the account's
 * relays (`source` "account"). Nothing while the profile's previews are unknown (none shows then).
 * Never rejects.
 */
export function markPreviewSeen(id: string, source: PreviewsSource): Promise<void> {
  const scope = scopeOf(source);
  const known = scope === null ? null : knownIn(scope);
  if (scope === null || known === null || known.seen.includes(id)) return Promise.resolve();
  setKnown(scope, mergeKnown(known, { since: null, seen: [id] }));
  return enqueue(async () => {
    const stored = await readDevice();
    if (stored === "foreign") return;
    await saveStoredPreviews(mergeKnown(stored ?? NOTHING, { since: null, seen: [id] }));
    if (source === "account") await syncAccount(scope);
  });
}

/**
 * Stops the open account's writes to its relays ("Delete account", account-deletion.ts): a record
 * published after its deletion requests would outlive them. Waits for the sync running. Returns the
 * function that lets them go on again (the deletion failed). Another account opened afterwards (its
 * own keys) writes as usual. Never rejects.
 */
export async function holdFeaturePreviews(): Promise<() => void> {
  const team = getAccountTeamKeys();
  if (!team) return () => {};
  held = team;
  await queue;
  return () => {
    if (held === team) held = null;
  };
}

/**
 * Copies the record to the relays `next` after a change of the account's relays (changeRelays), as
 * it is (copyEveryEvent). Resolves with whether a majority of `next` holds it. Never rejects.
 */
export async function copyFeaturePreviews(
  team: TeamKeys,
  before: readonly string[],
  next: readonly string[]
): Promise<boolean> {
  if (sameRelayList(before, next)) return true;
  try {
    const keys = deriveFeaturePreviewKeys(team);
    const copied = await copyEveryEvent(featurePreviewsFilter(keys), relayCall(keys, before), next);
    if (!copied) logFailure("Copying the feature previews seen: the new relays do not hold them");
    return copied;
  } catch (error) {
    logFailure("Copying the feature previews seen to the new relays failed", error);
    return false;
  }
}

/** As at the app's launch: nothing known (tests, between them). */
export function resetFeaturePreviews(): void {
  run = null;
  queue = Promise.resolve();
  held = null;
  signed.clear();
  for (const listener of listeners) listener();
}
