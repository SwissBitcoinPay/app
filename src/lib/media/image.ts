import { secp256k1 } from "@noble/curves/secp256k1.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { majority } from "@/config/registry";
import { base64ToBytes, base64UrlToBytes, bytesToBase64, bytesToBase64Url } from "@/lib/base64";
import { logFailure } from "@/lib/log/log";
import type { NostrEvent } from "@/lib/nostr/event";
import { deriveKey, nostrKeys, type NostrKeys } from "@/lib/nostr/keys";
import { publishToQuorum, publishToRelays, queryRelays } from "@/lib/nostr/pool";
import {
  NewerRecordError,
  RECORD_KIND,
  newestRecord,
  openRecord,
  sealRecord
} from "@/lib/nostr/record";
import type { RelayChannel, RelayFilter } from "@/lib/nostr/relay";
import { secureRandomBytes } from "@/lib/random";
import { currentRelays } from "@/lib/relays/current";
import { unionRelays } from "@/lib/relays/list";

/*
 * Images on Nostr: the business's avatar and full logo, the employees' photos, each
 * one sealed record (src/lib/nostr/record.ts) on the relays, like the app's other data. What names
 * an image is its reference (`ImageRef`): a random key, from which its address, its author and its
 * encryption key derive, and the SHA-256 of its bytes. Whoever holds the reference (the owner's
 * settings, an employee's channel, a member's profile) reads the image; the relays see an opaque
 * address, a key used for nothing else, and a size.
 *
 * The author derives from the key, so that any holder of the reference can publish the image
 * again (to new relays, after a change of list) without keeping a secret of its own; holding it,
 * one could also publish other bytes at its address, which readers refuse: the bytes must have the
 * reference's hash. An image never changes: a new one gets a new reference. The old one stays on
 * the relays (no relay guarantees a deletion, NIP-09).
 *
 * Whoever must only show an image (the business's full logo on a payer's page, an employee's or an
 * integration's device) gets its view instead (`ImageView`): its author, its address, its
 * encryption key and its hash, which all derive one way from the reference. A view reads the image
 * and checks its bytes, but signs nothing: it cannot publish at the image's address, so it can
 * neither replace nor erase it.
 */

/** What the record is (record.ts). */
const RECORD_TYPE = "image";

/** Format of the record's value. */
const IMAGE_VERSION = 1;

/** Domain of the keys an image's key gives (src/lib/nostr/keys.ts). Never change it. */
const IMAGE_SALT = "sattle.me/image";

/** Prefix of the hash that gives an image's address. Never change it. */
const ADDRESS_PREFIX = utf8ToBytes("sattle.me/image/address/v1");

/**
 * The format of the avatars, the people's photos, the articles' and the cards' images: JPEG, which
 * every platform decodes and draws, and the only one older apps read.
 */
export const IMAGE_MIME = "image/jpeg";

/**
 * The format of the full logo: PNG, which keeps its transparency (a JPEG puts it on black,
 * src/lib/media/png.ts). Older apps refuse it; they never read a full logo.
 */
export const PNG_MIME = "image/png";

/** The formats an image's record holds. */
export type ImageMime = typeof IMAGE_MIME | typeof PNG_MIME;

const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

/** The format `bytes` are of, by their signature; null when neither a PNG nor a JPEG. */
export function imageMimeOf(bytes: Uint8Array): ImageMime | null {
  const starts = (signature: readonly number[]) =>
    bytes.length > signature.length && signature.every((byte, i) => bytes[i] === byte);
  if (starts(PNG_SIGNATURE)) return PNG_MIME;
  if (starts(JPEG_SIGNATURE)) return IMAGE_MIME;
  return null;
}

/**
 * Largest image a record holds, in bytes, written and read: its record (base64 in JSON, padded,
 * NIP-44, base64 again) stays near 55 KB, under the 64 KB strfry takes by default for an event
 * (`maxEventSize`, not checked against the relays' live configuration). Measured:
 * 30 000 bytes make an event of 55 113 bytes, 32 000 one of 66 037. An article's photo goes up to
 * it (512 px when it fits, src/features/media/pick-image.ts).
 */
export const MAX_IMAGE_BYTES = 30_000;

/**
 * Largest logo or person's photo written: older apps read them and refuse an image over 24 000
 * bytes (their MAX_IMAGE_BYTES). A 256 px square JPEG fits.
 */
export const MAX_AVATAR_BYTES = 24_000;

/** Plaintexts are padded to multiples of this: the size tells little of the image. */
const BLOCK = 4096;

/** Per relay, connection included. */
export const IMAGE_TIMEOUT_MS = 10_000;

/** An image as the records that show it name it. */
export type ImageRef = {
  /** Hex, 32 bytes: its address, author and encryption key derive from it. */
  key: string;
  /** Hex: the SHA-256 of its bytes. */
  hash: string;
};

const HEX_32 = /^[0-9a-f]{64}$/;

export function parseImageRef(value: unknown): ImageRef | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.key !== "string" || !HEX_32.test(v.key)) return null;
  if (typeof v.hash !== "string" || !HEX_32.test(v.hash)) return null;
  return { key: v.key, hash: v.hash };
}

/** An optional reference: null, or a valid one (undefined: not a valid value). */
export function parseOptionalImageRef(value: unknown): ImageRef | null | undefined {
  if (value === null) return null;
  return parseImageRef(value) ?? undefined;
}

export function sameImageRef(a: ImageRef | null, b: ImageRef | null): boolean {
  return a === b || (a !== null && b !== null && a.key === b.key && a.hash === b.hash);
}

type ImageKeys = { nostr: NostrKeys; encryptionKey: Uint8Array; address: string };

function imageKeys(ref: ImageRef): ImageKeys {
  const key = hexToBytes(ref.key);
  return {
    nostr: nostrKeys(deriveKey(key, IMAGE_SALT, "nostr-secret-key/v1")),
    encryptionKey: deriveKey(key, IMAGE_SALT, "encryption-key/v1"),
    address: bytesToHex(sha256(concatBytes(ADDRESS_PREFIX, key)))
  };
}

/** The author of `ref`'s record: only a holder of the reference signs as it ("Delete account"). */
export function imageAuthor(ref: ImageRef): NostrKeys {
  return imageKeys(ref).nostr;
}

/** Where relays hold `ref`'s record: its author's, at its address. */
export function imageFilter(ref: ImageRef): RelayFilter {
  const keys = imageKeys(ref);
  return { kinds: [RECORD_KIND], authors: [keys.nostr.publicKey], "#d": [keys.address] };
}

type ImageValue = { version: typeof IMAGE_VERSION; mime: ImageMime; data: string };

/**
 * The image's record and its reference, for `bytes` (of MAX_IMAGE_BYTES at most), a JPEG unless
 * `mime` says a PNG, whose bytes must then be one (its signature). The record's version stays the
 * same for both: a PNG is read by the apps that show a full logo, none of which predates it.
 */
export function createImage(
  bytes: Uint8Array,
  createdAt: number,
  mime: ImageMime = IMAGE_MIME
): { ref: ImageRef; event: NostrEvent } {
  if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) throw new Error("Image too large");
  if (mime === PNG_MIME && imageMimeOf(bytes) !== PNG_MIME) throw new Error("Not a PNG");
  const ref: ImageRef = {
    key: bytesToHex(secureRandomBytes(32)),
    hash: bytesToHex(sha256(bytes))
  };
  const keys = imageKeys(ref);
  const value: ImageValue = { version: IMAGE_VERSION, mime, data: bytesToBase64(bytes) };
  const event = sealRecord({
    type: RECORD_TYPE,
    value,
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: keys.address,
    createdAt,
    block: BLOCK
  });
  return { ref, event };
}

/**
 * The bytes of an image's record, of the hash `hash` (hex): a JPEG, or a PNG, whose bytes must then
 * be one (its signature).
 */
function parseImageValue(value: unknown, hash: string): Uint8Array | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > IMAGE_VERSION) throw new NewerRecordError();
  if (
    v.version !== IMAGE_VERSION ||
    (v.mime !== IMAGE_MIME && v.mime !== PNG_MIME) ||
    typeof v.data !== "string"
  ) {
    return null;
  }
  const bytes = base64ToBytes(v.data);
  if (!bytes || bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) return null;
  if (v.mime === PNG_MIME && imageMimeOf(bytes) !== PNG_MIME) return null;
  return bytesToHex(sha256(bytes)) === hash ? bytes : null;
}

export type ImageLookup =
  | { status: "found"; bytes: Uint8Array; event: NostrEvent; holders: string[] }
  /** A majority of the relays answered, none with the image. */
  | { status: "notFound" }
  /** Fewer than a majority answered in time, none with the image. */
  | { status: "unreachable" };

/**
 * The image `ref` names, from `relays`, read until a majority answered (every image is published to
 * a majority, publishImageToMajority): the bytes of the reference's hash only. Found from any valid
 * copy (an image never changes); not found only once a majority answered without one. Never
 * rejects.
 */
export async function fetchImage(
  ref: ImageRef,
  relays: readonly string[] = currentRelays()
): Promise<ImageLookup> {
  const keys = imageKeys(ref);
  return readImage(
    {
      author: keys.nostr.publicKey,
      address: keys.address,
      key: keys.encryptionKey,
      hash: ref.hash
    },
    // As its author, whose key the reference gives: a relay may give an author's events to that
    // author only (NIP-42).
    { channel: "account", relays, timeoutMs: IMAGE_TIMEOUT_MS, authKey: keys.nostr.secretKey }
  );
}

/** What reads an image: its record's author, address and encryption key, its bytes' hash. */
type ImageReader = { author: string; address: string; key: Uint8Array; hash: string };

/** fetchImage and fetchImageView: the record read until a majority of `call.relays` answered. */
async function readImage(
  { author, address, key, hash }: ImageReader,
  call: Parameters<typeof queryRelays>[1]
): Promise<ImageLookup> {
  const answers = await queryRelays(
    { kinds: [RECORD_KIND], authors: [author], "#d": [address] },
    call,
    { quorum: "majority" }
  );
  if (answers.size === 0) return { status: "unreachable" };
  const { newest, copies } = newestRecord(answers, (value) =>
    openRecord(value, {
      type: RECORD_TYPE,
      encryptionKey: key,
      address,
      author,
      parse: (payload) => parseImageValue(payload, hash)
    })
  );
  if (!newest) {
    return { status: answers.size >= majority(call.relays.length) ? "notFound" : "unreachable" };
  }
  // Any valid copy will do: the bytes are the reference's.
  const holders = [...copies].filter(([, held]) => held !== null).map(([relay]) => relay);
  return { status: "found", bytes: newest.value, event: newest.event, holders };
}

/**
 * What shows an image without its reference (the business's full logo, to its payers, employees
 * and integrations): its record's author (the public key), its address (the `d` tag), its
 * encryption key and the SHA-256 of its bytes, each hex of 32 bytes. Nothing in it signs: a holder
 * reads the image, never publishes at its address.
 */
export type ImageView = { author: string; address: string; key: string; hash: string };

/** The view of `ref` (ImageView): what derives one way from its key, and its hash. */
export function imageViewOf(ref: ImageRef): ImageView {
  const keys = imageKeys(ref);
  return {
    author: keys.nostr.publicKey,
    address: keys.address,
    key: bytesToHex(keys.encryptionKey),
    hash: ref.hash
  };
}

export function sameImageView(a: ImageView | null, b: ImageView | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.author === b.author &&
      a.address === b.address &&
      a.key === b.key &&
      a.hash === b.hash)
  );
}

/**
 * A view as links, channels and checkout records carry it: `<author>.<address>.<key>.<hash>`,
 * each in canonical unpadded base64url (43 characters: 175 in all). One opaque string, copied as
 * it is by the integrations' SDKs.
 */
export function encodeImageView(view: ImageView): string {
  return [view.author, view.address, view.key, view.hash]
    .map((hex) => bytesToBase64Url(hexToBytes(hex)))
    .join(".");
}

/**
 * The view of `value` (encodeImageView): four parts of 32 bytes each, in canonical base64url, the
 * author a point of the curve (BIP-340, x only); null for anything else.
 */
export function parseImageView(value: unknown): ImageView | null {
  if (typeof value !== "string" || value.length !== 175) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const bytes = parts.map(base64UrlToBytes);
  if (bytes.some((part) => part === null || part.length !== 32)) return null;
  const [author, address, key, hash] = (bytes as Uint8Array[]).map(bytesToHex) as [
    string,
    string,
    string,
    string
  ];
  try {
    secp256k1.Point.fromHex(`02${author}`);
  } catch {
    return null;
  }
  return { author, address, key, hash };
}

/**
 * The image `view` names, from `relays`, as fetchImage reads a reference's: never as its author
 * (a view holds no key of it), over `channel` ("anonymous" on a payer's page, "account" on the
 * team's devices). Never rejects.
 */
export function fetchImageView(
  view: ImageView,
  relays: readonly string[],
  { channel }: { channel: RelayChannel }
): Promise<ImageLookup> {
  return readImage(
    { author: view.author, address: view.address, key: hexToBytes(view.key), hash: view.hash },
    { channel, relays, timeoutMs: IMAGE_TIMEOUT_MS }
  ).catch((error: unknown) => {
    logFailure("Reading an image failed", error);
    return { status: "unreachable" as const };
  });
}

/**
 * Publishes an image's record to `relays`, as `ref`'s author. Resolves with those that took it once
 * a majority did, or could not (the others go on in the background).
 */
export function publishImage(
  event: NostrEvent,
  ref: ImageRef,
  relays: readonly string[] = currentRelays()
): Promise<string[]> {
  return publishToRelays(event, imageCall(ref, relays), { quorum: "majority" });
}

/**
 * Publishes an image's record to `relays`, as `ref`'s author. Resolves once a majority of them took
 * it, rejects as soon as they no longer can: an article's photo is saved with the article, on a
 * majority of the relays, and a logo or an employee's photo with "Settings" (once a majority of
 * the relays took it).
 */
export function publishImageToMajority(
  event: NostrEvent,
  ref: ImageRef,
  relays: readonly string[]
): Promise<void> {
  return publishToQuorum(event, imageCall(ref, relays), majority(relays.length));
}

function imageCall(ref: ImageRef, relays: readonly string[]) {
  return {
    channel: "account" as const,
    relays,
    timeoutMs: IMAGE_TIMEOUT_MS,
    authKey: imageKeys(ref).nostr.secretKey
  };
}

/**
 * Relays whose last read of an image (copyImageTo) got no answer: asked last by the next copies,
 * so that a relay out of reach does not cost every image of a catalogue its timeout. Forgotten as
 * soon as such a relay answers again.
 */
const unanswered = new Set<string>();

/**
 * Makes sure the relays of `relays` hold the image `ref` names, read there or on `from` (the relays
 * it was on before a change of list) and given as it is to the others. Downloaded once (read on
 * every relay at once, each photo of a catalogue would come once per relay holding it, 55 KB at
 * the most): the relays are asked one after the other, `relays` first, those that
 * gave no answer lately last, until one gives a valid copy. Any copy will do, an image never
 * changes: its bytes are the reference's. It then goes to every relay of `relays` but that one: a
 * relay asked before answered without it, one not asked takes it again as it is ("duplicate").
 * Resolves with whether it was found. Never rejects.
 */
export async function copyImageTo(
  ref: ImageRef,
  relays: readonly string[],
  from: readonly string[] = []
): Promise<boolean> {
  try {
    const asked = unionRelays(relays, from);
    const order = [
      ...asked.filter((relay) => !unanswered.has(relay)),
      ...asked.filter((relay) => unanswered.has(relay))
    ];
    for (const relay of order) {
      const found = await fetchImage(ref, [relay]);
      if (found.status === "unreachable") {
        unanswered.add(relay);
        continue;
      }
      unanswered.delete(relay);
      if (found.status !== "found") continue;
      const lacking = relays.filter((target) => target !== relay);
      if (lacking.length > 0) await publishImage(found.event, ref, lacking);
      return true;
    }
    return false;
  } catch (error) {
    logFailure("Copying an image to the relays failed", error);
    return false;
  }
}
