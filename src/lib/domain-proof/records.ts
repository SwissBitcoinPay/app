import { DOMAIN_PROOF_TIMEOUT_MS } from "@/config/domain-proof";
import { majority } from "@/config/registry";
import { lightningAddressUrl } from "@/lib/lightning/lnurl";
import type { NostrEvent } from "@/lib/nostr/event";
import { eachRelayAnswer, publishToQuorum, queryRelays, type RelayCall } from "@/lib/nostr/pool";
import {
  NewerRecordError,
  RECORD_KIND,
  newestRecord,
  openRecord,
  sealRecord,
  type OpenedRecord
} from "@/lib/nostr/record";

import { isDomain } from "./domain";
import {
  claimAddress,
  claimEncryptionKey,
  domainProofAuthor,
  domainProofAuthorSecret,
  voucherAddress,
  voucherEncryptionKey
} from "./keys";

/*
 * The records of the proof of a domain on the account's relays (src/lib/nostr/record.ts), signed
 * by the author of the proof (keys.ts), which only the owner holds the secret of:
 * - the claim, one per business (its `d` tag derives from the link owner key): the domain the
 *   owner proves (null: removed) and the account's Lightning address, where the payers' pages ask
 *   their invoices. A link that names the business's owner key with another Lightning address
 *   (one a third party made, to receive elsewhere) gets no badge.
 * - a voucher per on-chain address the owner hands out (to its point of sale, its employees' and
 *   its assistants' lots): a link with an on-chain address gets the badge only if the owner vouched
 *   for it. Nothing to revoke when an employee leaves: its addresses stay the business's.
 * Neither expires, as the payment links; deleting the account erases them by author.
 *
 * IRREVERSIBLE: the types, the format (`version` 1) and what is in it.
 */

/** What the records are (record.ts). */
const CLAIM_TYPE = "domain-claim";
const VOUCHER_TYPE = "domain-voucher";

/** Format of the claim and of the vouchers. A change of what they hold needs a new version. */
export const DOMAIN_PROOF_VERSION = 1;

/** The claim of a business: what its owner proves, and where its payments go. */
export type DomainClaim = {
  /** The domain proven (domain.ts); null once removed. */
  domain: string | null;
  /** The account's Lightning address (LUD-16), as the payment links name it. */
  lightningAddress: string;
};

/** At most this many vouchers per read: relays bound the size of a filter. */
const VOUCHERS_PER_READ = 50;

/** The claim of a record's value; null when invalid. Throws NewerRecordError above version 1. */
function parseClaim(value: unknown): DomainClaim | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > DOMAIN_PROOF_VERSION) {
    throw new NewerRecordError();
  }
  if (
    v.version !== DOMAIN_PROOF_VERSION ||
    Object.keys(v).length !== 3 ||
    !(v.domain === null || isDomain(v.domain)) ||
    typeof v.lightningAddress !== "string" ||
    lightningAddressUrl(v.lightningAddress) === null
  ) {
    return null;
  }
  return { domain: v.domain, lightningAddress: v.lightningAddress };
}

/** The address of a voucher's value; null when invalid. Throws NewerRecordError above version 1. */
function parseVoucher(value: unknown): string | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > DOMAIN_PROOF_VERSION) {
    throw new NewerRecordError();
  }
  if (v.version !== DOMAIN_PROOF_VERSION || Object.keys(v).length !== 2) return null;
  return typeof v.address === "string" ? v.address : null;
}

/** The claim of the owner of `ownerSecret` (its link owner key's secret), dated `createdAt`. */
export function claimEvent(
  ownerSecret: Uint8Array,
  owner: string,
  claim: DomainClaim,
  createdAt: number
): NostrEvent {
  return sealRecord({
    type: CLAIM_TYPE,
    value: { version: DOMAIN_PROOF_VERSION, ...claim },
    signer: domainProofAuthorSecret(ownerSecret),
    encryptionKey: claimEncryptionKey(owner),
    address: claimAddress(owner),
    createdAt
  });
}

/** The voucher of the on-chain address `address` (lower case) by the owner of `ownerSecret`. */
export function voucherEvent(
  ownerSecret: Uint8Array,
  owner: string,
  address: string,
  createdAt: number
): NostrEvent {
  return sealRecord({
    type: VOUCHER_TYPE,
    value: { version: DOMAIN_PROOF_VERSION, address },
    signer: domainProofAuthorSecret(ownerSecret),
    encryptionKey: voucherEncryptionKey(owner, address),
    address: voucherAddress(owner, address),
    createdAt
  });
}

/** What a relay sent, if it is the claim of `owner` (its author's, at its address). */
export function openClaim(value: unknown, owner: string): OpenedRecord<DomainClaim> | null {
  return openRecord(value, {
    type: CLAIM_TYPE,
    encryptionKey: claimEncryptionKey(owner),
    address: claimAddress(owner),
    author: domainProofAuthor(owner),
    parse: parseClaim
  });
}

/** What a relay sent, if it is the voucher of `address` by `owner`. */
export function openVoucher(
  value: unknown,
  owner: string,
  address: string
): OpenedRecord<string> | null {
  return openRecord(value, {
    type: VOUCHER_TYPE,
    encryptionKey: voucherEncryptionKey(owner, address),
    address: voucherAddress(owner, address),
    author: domainProofAuthor(owner),
    parse: (value) => (parseVoucher(value) === address ? address : null)
  });
}

/** The author of `owner`'s proof; null for an owner key that is not one (no proof possible). */
function authorOf(owner: string): string | null {
  try {
    return domainProofAuthor(owner);
  } catch {
    return null;
  }
}

export type ReadOptions = { timeoutMs?: number };

function callOf(relays: readonly string[], timeoutMs: number): RelayCall {
  // Relays that ask for authentication get the connection's own key (relay.ts).
  return { channel: "anonymous", relays: [...new Set(relays)], timeoutMs };
}

/**
 * Asks every relay of `call` for `filter`, in parallel, handing each answer to `onAnswer`: resolves
 * with "majority" as soon as a majority answered, or with true once `onAnswer` does (a copy found),
 * with "unknown" once a majority can no longer answer. Never rejects.
 */
function untilMajority(
  filter: Parameters<typeof eachRelayAnswer>[0],
  call: RelayCall,
  onAnswer: (relay: string, events: unknown[]) => boolean
): Promise<"found" | "majority" | "unknown"> {
  const needed = majority(call.relays.length);
  let answered = 0;
  let failed = 0;
  return new Promise((resolve) => {
    let done = false;
    const finish = (result: "found" | "majority" | "unknown") => {
      if (done) return;
      done = true;
      resolve(result);
    };
    void eachRelayAnswer(
      filter,
      call,
      (relay, events) => {
        answered += 1;
        if (onAnswer(relay, events)) finish("found");
        else if (answered >= needed) finish("majority");
      },
      () => {
        failed += 1;
        if (call.relays.length - failed < needed) finish("unknown");
      },
      { quorum: "majority" }
    ).then(() => finish(answered >= needed ? "majority" : "unknown"));
  });
}

/** What the relays hold of a claim. */
export type ClaimRead =
  | {
      status: "read";
      /** The newest readable claim of a majority's answers; null when none. */
      claim: DomainClaim | null;
      /** Its `created_at`; null when none. */
      createdAt: number | null;
      /** A claim of a newer format is as new or newer: never written over, never trusted. */
      newer: boolean;
    }
  /** Fewer than a majority of the relays answered. */
  | { status: "unknown" };

/**
 * The claim of `owner` on `relays`: the newest of a majority's answers (a relay late on a removal
 * is outvoted), as soon as a majority answered. Never rejects.
 */
export async function readClaim(
  owner: string,
  relays: readonly string[],
  { timeoutMs = DOMAIN_PROOF_TIMEOUT_MS }: ReadOptions = {}
): Promise<ClaimRead> {
  const author = authorOf(owner);
  if (author === null) return { status: "read", claim: null, createdAt: null, newer: false };
  const answers = new Map<string, unknown[]>();
  const outcome = await untilMajority(
    { kinds: [RECORD_KIND], authors: [author], "#d": [claimAddress(owner)] },
    callOf(relays, timeoutMs),
    (relay, events) => {
      answers.set(relay, events);
      return false;
    }
  );
  if (outcome === "unknown") return { status: "unknown" };
  const { newest, newestUnreadable } = newestRecord(answers, (value) => openClaim(value, owner));
  const createdAt = newest?.event.created_at ?? null;
  return {
    status: "read",
    claim: newest?.value ?? null,
    createdAt,
    newer: newestUnreadable !== null && newestUnreadable >= (createdAt ?? -1)
  };
}

/** Whether a voucher of the address is on the relays. */
export type VoucherLookup =
  /** A valid copy, on any relay: vouchers are never withdrawn. */
  | "found"
  /** A majority of the relays answered without one (vouchers are written to a majority). */
  | "absent"
  /** Fewer did, none with a valid copy. */
  | "unknown";

/** Whether `owner` vouched for the on-chain address `address` (lower case) on `relays`. */
export async function hasVoucher(
  owner: string,
  address: string,
  relays: readonly string[],
  { timeoutMs = DOMAIN_PROOF_TIMEOUT_MS }: ReadOptions = {}
): Promise<VoucherLookup> {
  const author = authorOf(owner);
  if (author === null) return "absent";
  const outcome = await untilMajority(
    { kinds: [RECORD_KIND], authors: [author], "#d": [voucherAddress(owner, address)] },
    callOf(relays, timeoutMs),
    (_, events) => events.some((value) => openVoucher(value, owner, address)?.status === "ok")
  );
  return outcome === "found" ? "found" : outcome === "majority" ? "absent" : "unknown";
}

/**
 * The addresses among `addresses` (lower case) `owner` vouched for on the relays that answered;
 * null when fewer than a majority of `relays` answered a read (what is missing is not known).
 */
export async function vouchedAddresses(
  owner: string,
  addresses: readonly string[],
  relays: readonly string[],
  { timeoutMs = DOMAIN_PROOF_TIMEOUT_MS }: ReadOptions = {}
): Promise<Set<string> | null> {
  const author = domainProofAuthor(owner);
  const call = callOf(relays, timeoutMs);
  const vouched = new Set<string>();
  const unique = [...new Set(addresses)];
  for (let start = 0; start < unique.length; start += VOUCHERS_PER_READ) {
    const chunk = unique.slice(start, start + VOUCHERS_PER_READ);
    const byTag = new Map(chunk.map((address) => [voucherAddress(owner, address), address]));
    const answers = await queryRelays(
      { kinds: [RECORD_KIND], authors: [author], "#d": [...byTag.keys()] },
      call,
      { quorum: "majority" }
    );
    if (answers.size < majority(call.relays.length)) return null;
    for (const events of answers.values()) {
      for (const value of events) {
        const tags = (value as { tags?: unknown } | null)?.tags;
        const tag = Array.isArray(tags)
          ? (tags as unknown[]).find(
              (item): item is [string, string] =>
                Array.isArray(item) && item[0] === "d" && typeof item[1] === "string"
            )?.[1]
          : undefined;
        const address = tag === undefined ? undefined : byTag.get(tag);
        if (address === undefined || vouched.has(address)) continue;
        if (openVoucher(value, owner, address)?.status === "ok") vouched.add(address);
      }
    }
  }
  return vouched;
}

/**
 * Publishes a claim or a voucher, signed by the author whose secret is `authorSecret`, to every
 * relay of `relays` in parallel. Resolves once a majority took it (the others go on in the
 * background), rejects as soon as they no longer can: a reader of any majority finds it.
 */
export function publishDomainRecord(
  event: NostrEvent,
  authorSecret: Uint8Array,
  relays: readonly string[],
  { timeoutMs = DOMAIN_PROOF_TIMEOUT_MS }: ReadOptions = {}
): Promise<void> {
  const call = { ...callOf(relays, timeoutMs), authKey: authorSecret };
  return publishToQuorum(event, call, majority(call.relays.length));
}
