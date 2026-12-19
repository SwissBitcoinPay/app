import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { CONTACT_LABEL_MAX_LENGTH } from "@/config/contacts";
import type { NostrEvent } from "@/lib/nostr/event";
import { NewerRecordError, RECORD_KIND, openRecord, sealRecord } from "@/lib/nostr/record";
import type { RelayFilter } from "@/lib/nostr/relay";
import {
  ADDRESS_SCRIPTS,
  parseExtendedKey,
  scriptOfPrefix,
  type AddressScript
} from "@/lib/onchain/extended-key";
import { secureRandomBytes } from "@/lib/random";
import type { OwnerRecordKeys } from "@/lib/team/keys";

/*
 * The wallet's contacts ("Send"): one sealed record each (src/lib/nostr/record.ts), signed by the
 * contacts' author (deriveContactKeys), on the account's relays. Listed by author: a reader asks
 * for that author's events, then checks each `d` tag against the contact's id. Written and read by
 * the owner's devices only (src/features/contacts/contacts.ts).
 *
 * A contact names where it is paid: a Lightning address, an LNURL-pay, a Bitcoin address (a Silent
 * Payments one included: a different output at each payment anyway), a Spark address, or an
 * extended public key, whose next address to pay (`nextIndex`) the record keeps: it only grows,
 * merged as the highest at each write (contacts.ts). Never an invoice: it is paid once.
 *
 * Changing a contact publishes its record again, dated later (relays keep the newest event of an
 * address); removing it publishes a removal at its address (`ContactRemoval`), never a NIP-09
 * deletion, which no relay is bound to honour.
 *
 * IRREVERSIBLE: the keys (deriveContactKeys), the address and the format (CONTACT_VERSION; vectors
 * in contacts-record.test.ts): a change needs a new version, which older readers read as newer.
 */

const RECORD_TYPE = "wallet-contact";

/** Format of a contact's value. */
export const CONTACT_VERSION = 1;

/** Plaintexts are padded to multiples of this: the size tells little of the contact. */
const BLOCK = 512;

/** Where a contact is paid. */
export type ContactTarget =
  | { kind: "lightningAddress"; address: string }
  | { kind: "lnurlPay"; lnurl: string }
  /** A Bitcoin address, a Silent Payments one (sp1…) included. */
  | { kind: "bitcoinAddress"; address: string }
  | { kind: "sparkAddress"; address: string }
  | {
      kind: "extendedKey";
      /** An xpub, ypub or zpub (parseExtendedKey). */
      key: string;
      script: AddressScript;
      /** The index of the next address of its receiving chain to pay. */
      nextIndex: number;
      /** Unix seconds: when `nextIndex` last changed. */
      indexedAt: number;
    };

export type Contact = {
  version: typeof CONTACT_VERSION;
  /** 32 hex digits, random: its `d` tag derives from it. */
  id: string;
  /** Trimmed, filled, at most CONTACT_LABEL_MAX_LENGTH characters. */
  label: string;
  /** An id of CONTACT_ICONS; an unknown one (a newer app's) shows the default and stays as it is. */
  icon: string;
  /** An id of CONTACT_COLORS; as `icon`. */
  color: string;
  target: ContactTarget;
  /** Unix seconds: when it was added. */
  createdAt: number;
  /** Unix seconds: its last change, strictly increasing: the record is dated then. */
  updatedAt: number;
};

/** A contact removed: what its address holds from then on. */
export type ContactRemoval = {
  version: typeof CONTACT_VERSION;
  id: string;
  removed: true;
  /** Unix seconds: when it was removed, after its last change. The record is dated then. */
  updatedAt: number;
};

export type ContactEntry = Contact | ContactRemoval;

export function isContactRemoval(entry: ContactEntry): entry is ContactRemoval {
  return "removed" in entry;
}

const ID = /^[0-9a-f]{32}$/;
/** An icon's or a colour's id. */
const CHOICE = /^[a-z0-9-]{1,32}$/;
const LIGHTNING_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Base58 or bech32 (a Silent Payments address of version 0 has 116 characters). */
const BITCOIN_ADDRESS = /^[A-Za-z0-9]{14,128}$/;
const SPARK_ADDRESS = /^[a-z0-9]{10,128}$/;
/** An LNURL as the SDK reads it: bech32, a LUD-17 scheme or an http(s) URL. No whitespace. */
const LNURL = /^\S{1,1024}$/;
const MAX_LIGHTNING_ADDRESS_LENGTH = 320;
const MAX_INDEX = 2 ** 31 - 1;

/** A new contact's id: 16 random bytes, hex. */
export function newContactId(): string {
  return bytesToHex(secureRandomBytes(16));
}

/** The opaque `d` tag of contact `id`: a relay cannot tell a contact from any other record. */
export function contactAddress(keys: Pick<OwnerRecordKeys, "addressKey">, id: string): string {
  return bytesToHex(hmac(sha256, keys.addressKey, utf8ToBytes(`contact/${id}`)));
}

function isUnixSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isLabel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() === value &&
    value !== "" &&
    value.length <= CONTACT_LABEL_MAX_LENGTH
  );
}

const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);

/** A target as a record holds it; null when out of shape. */
export function parseContactTarget(value: unknown): ContactTarget | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  switch (v.kind) {
    case "lightningAddress":
      return matches(v.address, LIGHTNING_ADDRESS) &&
        v.address.length <= MAX_LIGHTNING_ADDRESS_LENGTH
        ? { kind: v.kind, address: v.address }
        : null;
    case "lnurlPay":
      return matches(v.lnurl, LNURL) ? { kind: v.kind, lnurl: v.lnurl } : null;
    case "bitcoinAddress":
      return matches(v.address, BITCOIN_ADDRESS) ? { kind: v.kind, address: v.address } : null;
    case "sparkAddress":
      return matches(v.address, SPARK_ADDRESS) ? { kind: v.kind, address: v.address } : null;
    case "extendedKey": {
      if (typeof v.key !== "string") return null;
      const parsed = parseExtendedKey(v.key);
      const script = ADDRESS_SCRIPTS.find((known) => known === v.script);
      if (
        !parsed ||
        parsed.key !== v.key ||
        script === undefined ||
        // An xpub's record may name any script; a ypub's and a zpub's, their own.
        (parsed.prefix !== "xpub" && scriptOfPrefix(parsed.prefix) !== script) ||
        typeof v.nextIndex !== "number" ||
        !Number.isSafeInteger(v.nextIndex) ||
        v.nextIndex < 0 ||
        v.nextIndex > MAX_INDEX ||
        !isUnixSeconds(v.indexedAt)
      ) {
        return null;
      }
      return {
        kind: v.kind,
        key: v.key,
        script,
        nextIndex: v.nextIndex,
        indexedAt: v.indexedAt
      };
    }
    default:
      return null;
  }
}

/**
 * What a contact's record holds, the contact or its removal; null when invalid. Throws
 * NewerRecordError for a newer version.
 */
export function parseContactEntry(value: unknown): ContactEntry | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > CONTACT_VERSION) throw new NewerRecordError();
  if (v.version !== CONTACT_VERSION || !matches(v.id, ID) || !isUnixSeconds(v.updatedAt)) {
    return null;
  }
  if (v.removed !== undefined) {
    return v.removed === true
      ? { version: CONTACT_VERSION, id: v.id, removed: true, updatedAt: v.updatedAt }
      : null;
  }
  const target = parseContactTarget(v.target);
  if (
    !target ||
    !isLabel(v.label) ||
    !matches(v.icon, CHOICE) ||
    !matches(v.color, CHOICE) ||
    !isUnixSeconds(v.createdAt) ||
    v.updatedAt < v.createdAt
  ) {
    return null;
  }
  return {
    version: CONTACT_VERSION,
    id: v.id,
    label: v.label,
    icon: v.icon,
    color: v.color,
    target,
    createdAt: v.createdAt,
    updatedAt: v.updatedAt
  };
}

/**
 * The signed record of a contact or of its removal, dated by its last change. Throws RangeError
 * for an entry its reader would refuse: nothing out of shape is ever written.
 */
export function contactEvent(keys: OwnerRecordKeys, entry: ContactEntry): NostrEvent {
  if (parseContactEntry(entry) === null) throw new RangeError("A contact's record out of shape");
  return sealRecord({
    type: RECORD_TYPE,
    value: entry,
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: contactAddress(keys, entry.id),
    createdAt: entry.updatedAt,
    block: BLOCK
  });
}

/** Every contact's record (by author). */
export function contactsFilter(keys: OwnerRecordKeys): RelayFilter {
  return { kinds: [RECORD_KIND], authors: [keys.nostr.publicKey] };
}

/** An entry as relays hold it: the newest copy of its address that opened. */
export type ContactCopy = { event: NostrEvent; entry: ContactEntry };

/**
 * The entries (contacts and removals) among the events relays sent: each copy checked (openRecord:
 * author, decryption, type, `d` tag against its id, signature); of an entry on several relays, the
 * newest copy. `newer`: the addresses holding a record of a newer format, with the date of the
 * newest there.
 */
export function contactEntriesOf(
  keys: OwnerRecordKeys,
  events: readonly unknown[]
): { copies: Map<string, ContactCopy>; newer: Map<string, number> } {
  const copies = new Map<string, ContactCopy>();
  const newer = new Map<string, number>();
  for (const value of events) {
    const opened = openRecord(value, {
      type: RECORD_TYPE,
      encryptionKey: keys.encryptionKey,
      address: () => true,
      author: keys.nostr.publicKey,
      parse: (payload, event) => {
        const entry = parseContactEntry(payload);
        const address = event.tags.find(([name]) => name === "d")?.[1];
        return entry && address === contactAddress(keys, entry.id) ? entry : null;
      }
    });
    if (!opened) continue;
    if (opened.status === "newer") {
      const address = opened.event.tags.find(([name]) => name === "d")?.[1];
      if (address !== undefined) {
        newer.set(address, Math.max(newer.get(address) ?? 0, opened.event.created_at));
      }
      continue;
    }
    const known = copies.get(opened.value.id);
    if (
      !known ||
      opened.event.created_at > known.event.created_at ||
      (opened.event.created_at === known.event.created_at && opened.event.id < known.event.id)
    ) {
      copies.set(opened.value.id, { event: opened.event, entry: opened.value });
    }
  }
  return { copies, newer };
}

/**
 * The text a contact's target is read from ("Send" reads it as typed: parseSendInput), and that a
 * recipient typed is compared with (sameTargetText). An extended key's own: never paid as it is.
 */
export function targetText(target: ContactTarget): string {
  switch (target.kind) {
    case "lnurlPay":
      return target.lnurl;
    case "extendedKey":
      return target.key;
    default:
      return target.address;
  }
}

/** Bech32's prefixes, case-insensitive (BIP-173): Bitcoin, Silent Payments, Spark and LNURL. */
const BECH32 = /^(bc1|sp1|spark1|lnurl1)/i;

/**
 * A recipient's text as compared with a contact's (sameTargetText): a Lightning address and a
 * bech32 string in lowercase, any other as it is (base58 is case-sensitive).
 */
function comparable(text: string, lowercase: boolean): string {
  const trimmed = text.trim();
  return lowercase || BECH32.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

/** Whether `text`, a recipient read, is where `target` is paid (an extended key's: never). */
export function sameTargetText(target: ContactTarget, text: string): boolean {
  if (target.kind === "extendedKey") return false;
  const lowercase = target.kind === "lightningAddress";
  return comparable(targetText(target), lowercase) === comparable(text, lowercase);
}
