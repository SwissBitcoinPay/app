import type { NostrEvent } from "@/lib/nostr/event";
import { NewerRecordError, openRecord, RECORD_KIND, sealRecord } from "@/lib/nostr/record";
import type { RelayFilter } from "@/lib/nostr/relay";
import type { FeaturePreviewKeys } from "@/lib/team/keys";

/*
 * The feature previews the account saw (src/features/feature-previews/: the small windows that
 * present a version's new features), closed or tried on any of its devices, in one sealed record
 * on the account's relays (src/lib/nostr/record.ts, channel "account"), apart from the settings:
 * a window closed is no change of the settings (their backup is not written again for it, and an
 * older app on another device never meets a settings format it cannot open). Its own author and
 * keys (deriveFeaturePreviewKeys), at one opaque address.
 *
 * Every device publishes the union of what it knows (the copies the relays hold and its own):
 * an id seen is never lost, even one this app does not know (a newer app wrote it), and two
 * devices writing at once end with the union at their next read.
 *
 * IRREVERSIBLE: the keys (deriveFeaturePreviewKeys), the type and the format
 * (FEATURE_PREVIEWS_VERSION): a change needs a new version, which older readers read as newer and
 * never write over.
 */

const RECORD_TYPE = "feature-previews";

/** 1: the version the account started from, the previews seen, when it was written. */
export const FEATURE_PREVIEWS_VERSION = 1;

/** Records are padded to multiples of this many bytes (record.ts). */
const BLOCK = 1024;

/** Most ids a record keeps: the oldest go first beyond it. */
export const MAX_SEEN = 256;

/** A preview's id (scripts/release-notes.js, PREVIEW_ID). */
export const PREVIEW_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** A released version's number (1.2.3), as `since` holds it. */
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,9}$/;

/** What an account knows of its previews. */
export type PreviewsKnown = {
  /** The app's version when the account was created; null for an account of before. */
  since: string | null;
  /** The ids of the previews seen, the oldest first, each once. At most MAX_SEEN. */
  seen: string[];
};

/** The record's value: what the account knows, and when it was written (its `created_at`). */
export type FeaturePreviewsRecord = PreviewsKnown & { updatedAt: number };

/** Whether `value` is a version `since` may hold. */
export function isSinceVersion(value: unknown): value is string {
  return typeof value === "string" && VERSION.test(value);
}

/**
 * The ids of `seen`, checked: each a preview's id, kept once, the oldest first, at most MAX_SEEN
 * (the latest). Null when one is no id.
 */
export function parseSeen(seen: unknown): string[] | null {
  if (!Array.isArray(seen)) return null;
  const ids: string[] = [];
  for (const id of seen as unknown[]) {
    if (typeof id !== "string" || !PREVIEW_ID.test(id)) return null;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids.slice(-MAX_SEEN);
}

/**
 * Everything `a` and `b` know: `a`'s ids, then those of `b` it lacks (at most MAX_SEEN, the latest
 * kept); `a`'s `since`, else `b`'s.
 */
export function mergeKnown(a: PreviewsKnown, b: PreviewsKnown): PreviewsKnown {
  const seen = [...a.seen];
  for (const id of b.seen) if (!seen.includes(id)) seen.push(id);
  return { since: a.since ?? b.since, seen: seen.slice(-MAX_SEEN) };
}

/** Whether `copy` holds all that `known` does: its `since`, and every id it saw. */
export function holdsAll(copy: PreviewsKnown, known: PreviewsKnown): boolean {
  return (
    (known.since === null || copy.since === known.since) &&
    known.seen.every((id) => copy.seen.includes(id))
  );
}

/** A record's value checked whole; null otherwise. Throws NewerRecordError for a newer version. */
export function parseFeaturePreviews(value: unknown): FeaturePreviewsRecord | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > FEATURE_PREVIEWS_VERSION) {
    throw new NewerRecordError();
  }
  if (
    v.version !== FEATURE_PREVIEWS_VERSION ||
    !(v.since === null || isSinceVersion(v.since)) ||
    !Array.isArray(v.seen) ||
    v.seen.length > MAX_SEEN ||
    typeof v.updatedAt !== "number" ||
    !Number.isSafeInteger(v.updatedAt) ||
    v.updatedAt < 0
  ) {
    return null;
  }
  const seen = parseSeen(v.seen);
  return seen ? { since: v.since, seen, updatedAt: v.updatedAt } : null;
}

/** The signed record of `record`, dated its `updatedAt`. */
export function featurePreviewsEvent(
  keys: FeaturePreviewKeys,
  record: FeaturePreviewsRecord
): NostrEvent {
  return sealRecord({
    type: RECORD_TYPE,
    value: {
      version: FEATURE_PREVIEWS_VERSION,
      since: record.since,
      seen: record.seen.slice(-MAX_SEEN),
      updatedAt: record.updatedAt
    },
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: keys.address,
    createdAt: record.updatedAt,
    block: BLOCK
  });
}

/** What relays hold of the record: its author's events at its address. */
export function featurePreviewsFilter(keys: FeaturePreviewKeys): RelayFilter {
  return { kinds: [RECORD_KIND], authors: [keys.nostr.publicKey], "#d": [keys.address] };
}

/** What relays sent of the record (featurePreviewsOf). */
export type FeaturePreviewsRead = {
  /** The union of every valid copy; null when no relay holds one. */
  known: PreviewsKnown | null;
  /** A relay holds a copy of a newer format: nothing is told nor written over. */
  newer: boolean;
  /** The newest copy's `created_at`, readable or not: a copy written next is dated after it. */
  newestAt: number | null;
  /** By relay that answered: the union of the copies it sent (null: none). */
  copies: Map<string, PreviewsKnown | null>;
};

/**
 * The record among what each relay sent (openRecord: kind, author, address, signature, and its
 * value's date as its event's): every valid copy is taken in (seen ids are united; `since` is the
 * newest copy's that has one), a damaged one is ignored.
 */
export function featurePreviewsOf(
  keys: FeaturePreviewKeys,
  answers: ReadonlyMap<string, readonly unknown[]>
): FeaturePreviewsRead {
  const checked = new Map<string, ReturnType<typeof open>>();
  const open = (value: unknown) =>
    openRecord(value, {
      type: RECORD_TYPE,
      encryptionKey: keys.encryptionKey,
      address: keys.address,
      author: keys.nostr.publicKey,
      parse: (payload, event) => {
        const record = parseFeaturePreviews(payload);
        return record && record.updatedAt === event.created_at ? record : null;
      }
    });
  const records: FeaturePreviewsRecord[] = [];
  const copies = new Map<string, PreviewsKnown | null>();
  let newer = false;
  let newestAt: number | null = null;
  for (const [relay, events] of answers) {
    let held: PreviewsKnown | null = null;
    for (const value of events) {
      const key = JSON.stringify(value) ?? "";
      let copy = checked.get(key);
      if (copy === undefined) {
        copy = open(value);
        checked.set(key, copy);
      }
      if (!copy) continue;
      newestAt = Math.max(newestAt ?? -1, copy.event.created_at);
      if (copy.status === "newer") {
        newer = true;
        continue;
      }
      records.push(copy.value);
      held = held
        ? mergeKnown(held, copy.value)
        : { since: copy.value.since, seen: copy.value.seen };
    }
    copies.set(relay, held);
  }
  // The newest copy's `since` first (one written when the account was created wins over none).
  records.sort((a, b) => b.updatedAt - a.updatedAt);
  let known: PreviewsKnown | null = null;
  for (const record of records) {
    const copy = { since: record.since, seen: record.seen };
    known = known ? mergeKnown(known, copy) : copy;
  }
  return { known, newer, newestAt, copies };
}
