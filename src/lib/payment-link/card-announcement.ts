import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { majority } from "@/config/registry";
import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import type { NostrEvent } from "@/lib/nostr/event";
import { deriveKey } from "@/lib/nostr/keys";
import { publishToQuorum, queryRelays, watchRelays } from "@/lib/nostr/pool";
import { NewerRecordError, RECORD_KIND, openRecord, sealRecord } from "@/lib/nostr/record";
import { secureRandomBytes } from "@/lib/random";
import { nowUnix } from "@/lib/rates/snapshot";
import { deriveSaleKeys } from "@/lib/registry/registry";

import type { LinkCard } from "./payload";

/*
 * The payer's return from Stripe's page, announced: a payment link that takes a bank card
 * (payload.ts, `card`) names the hash of a secret only Stripe is given, in the address it sends the
 * payer back to once they paid. The payer's page that comes back with it publishes it on the link's
 * relays, for every page open on the link and the business's devices.
 *
 * A signal, never a proof: nothing tells that Stripe kept that address from the browser before the
 * payment. It says "Card payment sent", and has the business's devices that hold the Stripe key
 * read the link at Stripe at once (card-settle.ts): only that reading says "paid".
 *
 * One record per sale, signed by the sale's own keys (whoever holds the link can write it, hence
 * the secret), at an address and under a key derived from the sale's key. Never change the type,
 * the prefix, the salt nor the `info` strings once released (`card-announcement.test.ts` locks
 * them).
 */

/** What the record is (src/lib/nostr/record.ts). */
const RECORD_TYPE = "payment-link-card";

/** Format of the value: a change of what it holds needs a new one. */
const CARD_ANNOUNCEMENT_VERSION = 1;

/** Domain of the keys of a link's announcement, from the sale's own key. */
const SALT = "sattle.me/payment-link-card";

/** Prefix of the hash a link names of its return's secret. */
const RETURN_PREFIX = utf8ToBytes("sattle.me/payment-link/card-return/v1");

/** Bytes of a return's secret, and of the hash kept of it. */
const RETURN_LENGTH = 16;

/** Per relay, connection included (as a payment link's read). */
const CARD_ANNOUNCEMENT_TIMEOUT_MS = 10_000;

/** Links read in one query (each adds an author and a `d` tag to it). */
const LINKS_PER_READ = 50;

/** The hash a link names of its return's `secret` (base64url), null when that is not one. */
export function cardReturnHash(secret: string): string | null {
  const bytes = base64UrlToBytes(secret);
  if (bytes?.length !== RETURN_LENGTH) return null;
  return bytesToBase64Url(sha256(concatBytes(RETURN_PREFIX, bytes)).slice(0, RETURN_LENGTH));
}

/** A new link's return: the secret Stripe gets, and its hash, which the link names. */
export function newCardReturn(): { secret: string; back: string } {
  const secret = bytesToBase64Url(secureRandomBytes(RETURN_LENGTH));
  return { secret, back: cardReturnHash(secret)! };
}

/** The `d` tag of the announcement of the sale whose own key is `saleKey`. */
export function cardAnnouncementAddress(saleKey: Uint8Array): string {
  return bytesToHex(deriveKey(saleKey, SALT, "address/v1"));
}

/** The key the announcement of the sale whose own key is `saleKey` is sealed with (NIP-44). */
function encryptionKeyOf(saleKey: Uint8Array): Uint8Array {
  return deriveKey(saleKey, SALT, "encryption-key/v1");
}

/** The announcement of the sale whose own key is `saleKey`, with its return's `secret`. */
export function cardAnnouncementEvent(
  saleKey: Uint8Array,
  secret: string,
  createdAt: number
): NostrEvent {
  return sealRecord({
    type: RECORD_TYPE,
    value: { version: CARD_ANNOUNCEMENT_VERSION, secret },
    signer: deriveSaleKeys(saleKey).nostr.secretKey,
    encryptionKey: encryptionKeyOf(saleKey),
    address: cardAnnouncementAddress(saleKey),
    createdAt
  });
}

/** A link whose announcement is read: the sale's key, and the hash its card names. */
export type AnnouncedLink = { key: Uint8Array } & Pick<LinkCard, "back">;

/** Whether what a relay sent is `link`'s announcement: with the secret whose hash it names. */
export function isCardAnnouncement(value: unknown, { key, back }: AnnouncedLink): boolean {
  const opened = openRecord(value, {
    type: RECORD_TYPE,
    encryptionKey: encryptionKeyOf(key),
    address: cardAnnouncementAddress(key),
    author: deriveSaleKeys(key).nostr.publicKey,
    parse: (record) => {
      const v = record as { version?: unknown; secret?: unknown } | null;
      if (typeof v?.version === "number" && v.version > CARD_ANNOUNCEMENT_VERSION) {
        throw new NewerRecordError();
      }
      if (v?.version !== CARD_ANNOUNCEMENT_VERSION || typeof v.secret !== "string") return null;
      return cardReturnHash(v.secret) === back ? true : null;
    }
  });
  return opened?.status === "ok";
}

/**
 * Publishes the announcement of the sale whose own key is `saleKey` on its link's `relays`: done
 * once a majority took it, rejects otherwise.
 */
export function publishCardAnnouncement(
  saleKey: Uint8Array,
  secret: string,
  relays: readonly string[]
): Promise<void> {
  return publishToQuorum(
    cardAnnouncementEvent(saleKey, secret, nowUnix()),
    {
      channel: "anonymous",
      relays,
      timeoutMs: CARD_ANNOUNCEMENT_TIMEOUT_MS,
      authKey: deriveSaleKeys(saleKey).nostr.secretKey
    },
    majority(relays.length)
  );
}

/** What asks the relays for the announcements of `links`, and which link an author's is of. */
function announcementsOf<L extends AnnouncedLink>(links: readonly L[]) {
  const byAuthor = new Map(links.map((link) => [deriveSaleKeys(link.key).nostr.publicKey, link]));
  return {
    filter: {
      kinds: [RECORD_KIND],
      authors: [...byAuthor.keys()],
      "#d": links.map(({ key }) => cardAnnouncementAddress(key))
    },
    linkOf: (value: unknown): L | null => {
      const pubkey = (value as { pubkey?: unknown } | null)?.pubkey;
      const link = typeof pubkey === "string" ? byAuthor.get(pubkey) : undefined;
      return link && isCardAnnouncement(value, link) ? link : null;
    }
  };
}

function* batches<T>(items: readonly T[]): Generator<readonly T[]> {
  for (let start = 0; start < items.length; start += LINKS_PER_READ) {
    yield items.slice(start, start + LINKS_PER_READ);
  }
}

/**
 * Those of `links` whose announcement one of `relays` holds. The others are not known to be
 * announced, whatever the reason: nothing is ever told from an absence. Never rejects.
 */
export async function readCardAnnouncements<L extends AnnouncedLink>(
  links: readonly L[],
  relays: readonly string[]
): Promise<Set<L>> {
  const announced = new Set<L>();
  await Promise.all(
    [...batches(links)].map(async (batch) => {
      const { filter, linkOf } = announcementsOf(batch);
      const answers = await queryRelays(
        filter,
        // A sale's own record, as its payment link's: never as the account's keys.
        { relays, channel: "anonymous", timeoutMs: CARD_ANNOUNCEMENT_TIMEOUT_MS },
        { quorum: "majority" }
      );
      for (const value of [...answers.values()].flat()) {
        const link = linkOf(value);
        if (link) announced.add(link);
      }
    })
  );
  return announced;
}

/**
 * Keeps subscriptions open on `relays` to the announcements of `links` (watchRelays): each goes to
 * `onAnnounced` as soon as a relay sends it, those already there first. Until the returned function
 * is called.
 */
export function watchCardAnnouncements<L extends AnnouncedLink>(
  links: readonly L[],
  relays: readonly string[],
  onAnnounced: (link: L) => void
): () => void {
  const stops = [...batches(links)].map((batch) => {
    const { filter, linkOf } = announcementsOf(batch);
    return watchRelays(
      filter,
      { channel: "anonymous", relays, timeoutMs: CARD_ANNOUNCEMENT_TIMEOUT_MS },
      (event) => {
        const link = linkOf(event);
        if (link) onAnnounced(link);
      }
    );
  });
  return () => stops.forEach((stop) => stop());
}
