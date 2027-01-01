import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { majority } from "@/config/registry";
import { PAGE_RELAY_MOVES } from "@/config/team";
import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import { supportContactFields, type SupportContactFields } from "@/lib/contact/support-contact";
import { lightningAddressUrl } from "@/lib/lightning/lnurl";
import { parseImageView } from "@/lib/media/image";
import type { NostrEvent } from "@/lib/nostr/event";
import { deriveKey } from "@/lib/nostr/keys";
import { queryRelays } from "@/lib/nostr/pool";
import {
  NewerRecordError,
  RECORD_KIND,
  newestRecord,
  openRecord,
  sealRecord
} from "@/lib/nostr/record";
import { parsePayerNode, type PayerNode } from "@/lib/onchain/node";
import type { ReaderEpoch } from "@/lib/registry/registry";
import { decodeRelayList, encodeRelayList, parseRelayList } from "@/lib/relays/list";
import { replaceRetiredRelays } from "@/lib/relays/retired";
import { usableTeamKeys, type TeamKeys } from "@/lib/team/keys";
import { parsePagePrice } from "@/lib/team/roster";
import { isName, isUnixSeconds } from "@/lib/team/shared";

import { isPoint } from "./checkout";
import { PAYMENT_LINK_PATH, PAYMENT_LINK_TIMEOUT_MS } from "./link";
import { PAGE_SALT } from "./page-author";
import { parseReaderEpoch } from "./payload";

/*
 * Payment pages: a link that never changes, `<origin>/pay#p.<team>.<key>.<relays>`, which each
 * customer opens to pay a sale of their own. It names a record signed by the team (as a member's
 * channel, src/lib/team/channel.ts) and sealed with a key derived from `<key>`: what a sale needs
 * (the business's name, Lightning address and registry) and the page's own amount, or none. The
 * payer's page makes the sale: an ordinary link of version 3 (payload.ts), under a key it draws
 * itself, then follows it as any payment link.
 *
 * The signing key of such a sale's link derives from the sale's own key (pageSaleAuthor): the owner
 * finds the link from the sale key a declaration or a lease gives it, without a record of its own.
 * Its payer holds that key too: a final version signed by it proves nothing, only the owner's does.
 *
 * The link is public, and so is everything it opens: the registry key (which every payment link
 * carries already), the page's taker key (its mark tells which page a sale says it is of, it proves
 * nothing alone) and its lot of on-chain addresses (page-lot.ts).
 *
 * IRREVERSIBLE: the marker, the salt and `info` strings, the record's type and its format: printed
 * QR codes carry the link (payment-page.test.ts locks them).
 */

export { pageSaleAuthor } from "./page-author";

/** The first part of a payment page's fragment. An app from before pages reads a newer format. */
const MARKER = "p";

const RECORD_TYPE = "payment-page";

/** Format of the record's value. */
const PAGE_VERSION = 1;

/** A payment page as its URL names it: the team (hex), the page's key and its relays. */
export type PageRef = { team: string; key: Uint8Array; relays: readonly string[] };

export type PageFragment =
  | { status: "page"; ref: PageRef }
  /** A payment page's link cut short or damaged. */
  | { status: "invalid" }
  /** Another link of the page. */
  | { status: "other" };

/**
 * The payment page of a URL's fragment (with or without "#"): `p.<team>.<key>.<relays>`, each part
 * in canonical base64url, the team a point of the curve, the relays a valid list
 * (encodeRelayList).
 */
export function parsePageFragment(fragment: string): PageFragment {
  const [marker, teamText, keyText, relaysText, ...rest] = (
    fragment.startsWith("#") ? fragment.slice(1) : fragment
  ).split(".");
  if (marker !== MARKER) return { status: "other" };
  if (relaysText === undefined || rest.length > 0) return { status: "invalid" };
  const team = base64UrlToBytes(teamText!);
  const key = base64UrlToBytes(keyText!);
  const relays = decodeRelayList(relaysText);
  if (team?.length !== 32 || key?.length !== 32 || relays === null) return { status: "invalid" };
  const teamHex = bytesToHex(team);
  if (!isPoint(teamHex)) return { status: "invalid" };
  return { status: "page", ref: { team: teamHex, key, relays } };
}

/** The URL of the page whose key is `key`, of the team `team` (hex), on the web app at `origin`. */
export function pageLinkUrl(origin: string, { team, key, relays }: PageRef): string {
  return `${origin}${PAYMENT_LINK_PATH}#${[
    MARKER,
    bytesToBase64Url(hexToBytes(team)),
    bytesToBase64Url(key),
    encodeRelayList(relays)
  ].join(".")}`;
}

/** What a page's key gives its owner and its payers alike. */
export type PageKeys = {
  /** The page's record: `d` tag and NIP-44 key. */
  record: { address: string; encryptionKey: Uint8Array };
  /** Marks the declarations and the leases of its sales (takerTag of registry.ts). */
  takerKey: Uint8Array;
  /** Its lot of on-chain addresses (page-lot.ts): `d` tag and NIP-44 key. */
  lot: { address: string; encryptionKey: Uint8Array };
};

export function derivePageKeys(key: Uint8Array): PageKeys {
  const derive = (info: string) => deriveKey(key, PAGE_SALT, info);
  return {
    record: {
      address: bytesToHex(derive("record/address/v1")),
      encryptionKey: derive("record/encryption-key/v1")
    },
    takerKey: derive("taker/v1"),
    lot: {
      address: bytesToHex(derive("lot/address/v1")),
      encryptionKey: derive("lot/encryption-key/v1")
    }
  };
}

/** What a page that takes payments holds. */
export type ActivePage = SupportContactFields & {
  version: typeof PAGE_VERSION;
  status: "active";
  /** The name its owner gave it. */
  label: string;
  businessName: string;
  lightningAddress: string;
  /** ISO 4217, with the digits the owner's app counts it in: those of its sales' amounts. */
  currency: string;
  digits: number;
  /** Its price in minor units; null for a page whose payer types the amount. */
  amount: number | null;
  /** Hex, 32 bytes: the business's registry key. */
  registryKey: string;
  /** Hex: the public half of the business's reading key of the registry. */
  registryReader: string;
  /** The export epoch its sales' declarations are sealed at; absent at none. */
  registryEpoch?: ReaderEpoch;
  /** Hex: the public half of the business's link owner key. */
  linkOwner: string;
  /**
   * The business's relays: where its sales' links and declarations go. In the record a list left
   * keeps, the list that took its place, where the page is read next (fetchPage).
   */
  relays: string[];
  /** The views of the business's full logo and of its light version (encodeImageView). */
  logo?: string;
  logoOnDark?: string;
  /** The merchant's own Bitcoin node, when the owner passes it on to the payers' pages. */
  bitcoinNode?: PayerNode;
  /** Unix seconds: when the account takes no new payment any more (as a channel's). */
  suspendedFrom?: number;
  /** Unix seconds, strictly increasing: the record's `created_at`. */
  updatedAt: number;
};

/** What tells a page's visitor whose it is: the business's name, logo, contact and proven domain. */
type PageBusiness = SupportContactFields &
  Pick<ActivePage, "businessName" | "lightningAddress" | "linkOwner" | "logo" | "logoOnDark">;

/** A page its owner removed: it still tells whose it was. Final. */
export type RemovedPage = PageBusiness & {
  version: typeof PAGE_VERSION;
  status: "removed";
  updatedAt: number;
};

/** The record of `page`'s removal, dated `updatedAt`: whose page it was, nothing of its sales. */
export function removedPage(page: PageBusiness, updatedAt: number): RemovedPage {
  const { businessName, lightningAddress, linkOwner, logo, logoOnDark } = page;
  return {
    version: PAGE_VERSION,
    status: "removed",
    businessName,
    lightningAddress,
    linkOwner,
    ...(logo ? { logo } : {}),
    ...(logoOnDark ? { logoOnDark } : {}),
    ...supportContactFields(page),
    updatedAt
  };
}

export type PageRecord = ActivePage | RemovedPage;

const HEX_32 = /^[0-9a-f]{64}$/;

function isHex32(value: unknown): value is string {
  return typeof value === "string" && HEX_32.test(value);
}

/** Longest business name of a page: a payment link's payload takes no longer one. */
const MAX_TEXT_LENGTH = 200;

function parsePage(value: unknown, event: NostrEvent): PageRecord | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > PAGE_VERSION) throw new NewerRecordError();
  if (v.version !== PAGE_VERSION || !isUnixSeconds(v.updatedAt)) return null;
  if (v.updatedAt !== event.created_at) return null;
  const { businessName, lightningAddress, linkOwner } = v;
  if (
    typeof businessName !== "string" ||
    businessName.trim() === "" ||
    businessName.length > MAX_TEXT_LENGTH ||
    typeof lightningAddress !== "string" ||
    lightningAddressUrl(lightningAddress) === null ||
    !isHex32(linkOwner)
  ) {
    return null;
  }
  // Absent or not in its form: left aside, and the page stays valid (as a link's, payload.ts).
  const logo = parseImageView(v.logo) ? (v.logo as string) : null;
  const logoOnDark = logo && parseImageView(v.logoOnDark) ? (v.logoOnDark as string) : null;
  const business: PageBusiness = {
    businessName,
    lightningAddress,
    linkOwner,
    ...(logo ? { logo } : {}),
    ...(logoOnDark ? { logoOnDark } : {}),
    ...supportContactFields(v)
  };
  if (v.status === "removed") return removedPage(business, v.updatedAt);
  const relays = parseRelayList(v.relays);
  const price = parsePagePrice(v);
  if (
    v.status !== "active" ||
    relays === null ||
    price === null ||
    !isName(v.label) ||
    !isHex32(v.registryKey) ||
    !isHex32(v.registryReader)
  ) {
    return null;
  }
  const registryEpoch = parseReaderEpoch(v.registryEpoch);
  const bitcoinNode = parsePayerNode(v.bitcoinNode);
  return {
    version: PAGE_VERSION,
    status: "active",
    label: v.label,
    ...business,
    ...price,
    registryKey: v.registryKey,
    registryReader: v.registryReader,
    ...(registryEpoch ? { registryEpoch } : {}),
    relays,
    ...(bitcoinNode ? { bitcoinNode } : {}),
    ...(isUnixSeconds(v.suspendedFrom) ? { suspendedFrom: v.suspendedFrom } : {}),
    updatedAt: v.updatedAt
  };
}

/** The page's record, signed by the team. */
export function pageEvent(team: TeamKeys, keys: PageKeys, page: PageRecord): NostrEvent {
  return sealRecord({
    type: RECORD_TYPE,
    value: page,
    signer: usableTeamKeys(team).secretKey,
    encryptionKey: keys.record.encryptionKey,
    address: keys.record.address,
    createdAt: page.updatedAt
  });
}

/** A copy of a page's record a relay sent, checked: signed by the team `team` (hex). */
export function openPage(value: unknown, team: string, keys: PageKeys) {
  return openRecord(value, {
    type: RECORD_TYPE,
    encryptionKey: keys.record.encryptionKey,
    address: keys.record.address,
    author: team,
    parse: parsePage
  });
}

export type PageLookup =
  /** `relays`: those the page is read on, where its sales go. */
  | { status: "found"; page: ActivePage; relays: readonly string[] }
  | { status: "removed"; page: RemovedPage; relays: readonly string[] }
  /** Written by a newer version of the app. */
  | { status: "newer" }
  | { status: "notFound" }
  | { status: "unreachable" };

function sameRelays(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((relay) => b.includes(relay));
}

/**
 * The page `ref` names, read on a majority of its relays (the newest copy the team signed), then on
 * those its record names while they are others (PAGE_RELAY_MOVES changes of the account's relays at
 * most); a relay sattle.me retired is read where its replacement took its place. "Removed" is
 * final: any relay's word is enough. Never rejects.
 */
export async function fetchPage(
  ref: PageRef,
  timeoutMs: number = PAYMENT_LINK_TIMEOUT_MS
): Promise<PageLookup> {
  const keys = derivePageKeys(ref.key);
  const live = (list: readonly string[]) => replaceRetiredRelays(list) ?? list;
  let relays = live(ref.relays);
  for (let moves = 0; moves <= PAGE_RELAY_MOVES; moves += 1) {
    const answers = await queryRelays(
      { kinds: [RECORD_KIND], authors: [ref.team], "#d": [keys.record.address] },
      { channel: "anonymous", relays, timeoutMs },
      { quorum: "majority" }
    );
    const { newest, newestUnreadable } = newestRecord(answers, (value) =>
      openPage(value, ref.team, keys)
    );
    if (newest?.value.status === "removed")
      return { status: "removed", page: newest.value, relays };
    // Fewer than a majority: a newer copy may be on the others.
    if (answers.size < majority(relays.length)) return { status: "unreachable" };
    if (newestUnreadable !== null && newestUnreadable > (newest?.event.created_at ?? -1)) {
      return { status: "newer" };
    }
    if (!newest) return { status: "notFound" };
    const next = live(newest.value.relays);
    if (sameRelays(next, relays)) return { status: "found", page: newest.value, relays };
    relays = next;
  }
  return { status: "notFound" };
}
