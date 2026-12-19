import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { CONTACT_LABEL_MAX_LENGTH } from "@/config/contacts";
import type { NostrEvent } from "@/lib/nostr/event";
import { queryRelays, type RelayCall } from "@/lib/nostr/pool";
import { NewerRecordError, RECORD_KIND, openRecord, sealRecord } from "@/lib/nostr/record";
import type { RelayFilter } from "@/lib/nostr/relay";
import type { OwnerRecordKeys } from "@/lib/team/keys";

/*
 * The contact a sending of the wallet paid ("Wallet" and "Export" name it on its row, the contact
 * removed since included): the payment's id (the SDK's), the contact's id, and its name, icon and
 * colour of the time. Written once by the owner's device that sent it, as soon as its payment
 * left (src/features/contacts/contact-payments.ts), never again.
 *
 * One sealed record per payment, at an opaque address of its id: a relay sees when a payment was
 * made, never to whom. Owner only (deriveContactPaymentKeys).
 *
 * IRREVERSIBLE: the keys (deriveContactPaymentKeys), the address and the format
 * (CONTACT_PAYMENT_VERSION; vectors in contacts-record.test.ts).
 */

const RECORD_TYPE = "contact-payment";

export const CONTACT_PAYMENT_VERSION = 1;

/** Records are padded to multiples of this many bytes: they all look alike. */
const BLOCK = 256;

/** An SDK payment's id, as the wallet gives it. */
const PAYMENT_ID = /^[\x21-\x7e]{1,200}$/;
const ID = /^[0-9a-f]{32}$/;
const CHOICE = /^[a-z0-9-]{1,32}$/;

/** The contact a payment went to, as it was then. */
export type ContactPayment = {
  /** The wallet's payment (WalletPayment.id). */
  payment: string;
  /** The contact's id. */
  contact: string;
  label: string;
  icon: string;
  color: string;
  /** Unix seconds: when it was recorded, as its payment left. */
  at: number;
};

/** The opaque `d` tag of the note of payment `payment`. */
export function contactPaymentAddress(
  keys: Pick<OwnerRecordKeys, "addressKey">,
  payment: string
): string {
  return bytesToHex(hmac(sha256, keys.addressKey, utf8ToBytes(`contact-payment/${payment}`)));
}

const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);

/** A note's value checked whole; null otherwise. Throws NewerRecordError for a newer version. */
export function parseContactPayment(value: unknown): ContactPayment | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > CONTACT_PAYMENT_VERSION) {
    throw new NewerRecordError();
  }
  if (
    v.version !== CONTACT_PAYMENT_VERSION ||
    !matches(v.payment, PAYMENT_ID) ||
    !matches(v.contact, ID) ||
    typeof v.label !== "string" ||
    v.label.trim() !== v.label ||
    v.label === "" ||
    v.label.length > CONTACT_LABEL_MAX_LENGTH ||
    !matches(v.icon, CHOICE) ||
    !matches(v.color, CHOICE) ||
    typeof v.at !== "number" ||
    !Number.isSafeInteger(v.at) ||
    v.at < 0
  ) {
    return null;
  }
  return {
    payment: v.payment,
    contact: v.contact,
    label: v.label,
    icon: v.icon,
    color: v.color,
    at: v.at
  };
}

/** The signed note of `note`, dated by it. Throws RangeError for one out of shape. */
export function contactPaymentEvent(keys: OwnerRecordKeys, note: ContactPayment): NostrEvent {
  const value = { version: CONTACT_PAYMENT_VERSION, ...note };
  if (parseContactPayment(value) === null) throw new RangeError("A payment's note out of shape");
  return sealRecord({
    type: RECORD_TYPE,
    value,
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: contactPaymentAddress(keys, note.payment),
    createdAt: note.at,
    block: BLOCK
  });
}

/** Every note (a change of relays copies them all). */
export function contactPaymentsFilter(keys: OwnerRecordKeys): RelayFilter {
  return { kinds: [RECORD_KIND], authors: [keys.nostr.publicKey] };
}

/**
 * The notes among `events`, by payment, each checked against its address and its date. Of two
 * copies of one, the one of the lower id, which relays keep (NIP-01). A newer format is left out.
 */
export function contactPaymentsOf(
  keys: OwnerRecordKeys,
  events: readonly unknown[]
): Map<string, ContactPayment> {
  const notes = new Map<string, { note: ContactPayment; id: string }>();
  for (const value of events) {
    const opened = openRecord(value, {
      type: RECORD_TYPE,
      encryptionKey: keys.encryptionKey,
      address: () => true,
      author: keys.nostr.publicKey,
      parse: (payload, event) => {
        const note = parseContactPayment(payload);
        const address = event.tags.find(([name]) => name === "d")?.[1];
        return note &&
          event.created_at === note.at &&
          address === contactPaymentAddress(keys, note.payment)
          ? note
          : null;
      }
    });
    if (opened?.status !== "ok") continue;
    const known = notes.get(opened.value.payment);
    if (!known || opened.event.id < known.id) {
      notes.set(opened.value.payment, { note: opened.value, id: opened.event.id });
    }
  }
  return new Map([...notes].map(([payment, { note }]) => [payment, note]));
}

/** Addresses asked at once (a relay's filter stays short). */
const ADDRESSES_AT_ONCE = 100;

/**
 * The notes of the payments `payments`, read by their addresses from the relays of `call`.
 * `answered`: how many relays answered every part of the read. Never rejects.
 */
export async function fetchContactPayments(
  keys: OwnerRecordKeys,
  call: RelayCall,
  payments: readonly string[]
): Promise<{ notes: Map<string, ContactPayment>; answered: number }> {
  const ids = [...new Set(payments)].filter((id) => PAYMENT_ID.test(id));
  if (ids.length === 0) return { notes: new Map(), answered: call.relays.length };
  const events: unknown[] = [];
  let answered = Infinity;
  for (let start = 0; start < ids.length; start += ADDRESSES_AT_ONCE) {
    const part = ids.slice(start, start + ADDRESSES_AT_ONCE);
    const answers = await queryRelays(
      { ...contactPaymentsFilter(keys), "#d": part.map((id) => contactPaymentAddress(keys, id)) },
      call
    );
    answered = Math.min(answered, answers.size);
    for (const found of answers.values()) events.push(...found);
  }
  return { notes: contactPaymentsOf(keys, events), answered };
}
