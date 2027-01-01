import { PAGE_LOT_SIZE } from "@/config/onchain";
import { majority } from "@/config/registry";
import type { BreezNetwork } from "@/lib/breez/config";
import type { NostrEvent } from "@/lib/nostr/event";
import { queryRelays, type RelayCall } from "@/lib/nostr/pool";
import {
  NewerRecordError,
  RECORD_KIND,
  newestRecord,
  openRecord,
  sealRecord,
  type NewestRecord
} from "@/lib/nostr/record";
import { usableTeamKeys, type TeamKeys } from "@/lib/team/keys";
import { isIssueTag, parseAddresses } from "@/lib/team/onchain-lot";
import { isUnixSeconds } from "@/lib/team/shared";

import type { PageKeys, PageRef } from "./page";

/*
 * A payment page's lot of on-chain addresses (page.ts): deposit addresses of the owner's wallet,
 * signed by the team and sealed with a key the page's link gives, so that the payer's page can take
 * one for its sale. As an integration's (src/lib/integrations/onchain-lot.ts), an address is not
 * used up by a sale: the payer's page leases it in the registry for the time of the sale
 * (src/lib/registry/onchain.ts), and the owner takes out those that were paid
 * (src/features/team/page-addresses.ts). Each address carries the owner's tag (issueTag), as an
 * employee's lot does: the sale's link carries it, and the owner only vouches for a payment to an
 * address it gave this page itself. A removed page's lot is empty.
 *
 * Never change the record's type, its address nor its key (derivePageKeys) once released.
 */

const LOT_TYPE = "payment-page-lot";

/** Format of the lot's value. */
const PAGE_LOT_VERSION = 1;

export type PageLot = {
  version: typeof PAGE_LOT_VERSION;
  /** Deposit addresses of the owner's wallet, at most PAGE_LOT_SIZE, none twice. */
  addresses: string[];
  /** The owner's tag of each address (issueTag), in the same order. */
  tags: string[];
  /**
   * Once an address left it, paid: a deposit the lot's own leases do not tell may have paid that
   * one (src/features/activity/page-deposits.ts). Absent before.
   */
  paid?: true;
  /** Unix seconds, strictly increasing: the record's `created_at`. */
  updatedAt: number;
};

function parseLot(value: unknown, event: NostrEvent, network: BreezNetwork): PageLot | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > PAGE_LOT_VERSION) throw new NewerRecordError();
  if (v.version !== PAGE_LOT_VERSION || !isUnixSeconds(v.updatedAt)) return null;
  if (v.updatedAt !== event.created_at) return null;
  const addresses = parseAddresses(v.addresses, network, PAGE_LOT_SIZE);
  if (!addresses || !Array.isArray(v.tags) || v.tags.length !== addresses.length) return null;
  if (!v.tags.every(isIssueTag)) return null;
  return {
    version: PAGE_LOT_VERSION,
    addresses,
    tags: v.tags,
    ...(v.paid === true ? { paid: true } : {}),
    updatedAt: v.updatedAt
  };
}

/** The page's lot, signed by the team: only the owner makes one. */
export function pageLotEvent(
  team: TeamKeys,
  keys: PageKeys,
  lot: Omit<PageLot, "version">
): NostrEvent {
  return sealRecord({
    type: LOT_TYPE,
    value: { version: PAGE_LOT_VERSION, ...lot },
    signer: usableTeamKeys(team).secretKey,
    encryptionKey: keys.lot.encryptionKey,
    address: keys.lot.address,
    createdAt: lot.updatedAt
  });
}

/** A copy of a page's lot a relay sent, checked: signed by the team `team` (hex). */
export function openPageLot(value: unknown, team: string, keys: PageKeys, network: BreezNetwork) {
  return openRecord(value, {
    type: LOT_TYPE,
    encryptionKey: keys.lot.encryptionKey,
    address: keys.lot.address,
    author: team,
    parse: (payload, event) => parseLot(payload, event, network)
  });
}

/**
 * The lot of the page `ref` names, as its payer's page reads it on `relays` (those the page was
 * found on, fetchPage): the newest copy the team signed, null when there is none to take an address
 * of (none, one of a newer format, or fewer than a majority of the relays answered). Never rejects.
 */
export async function fetchPageLot(
  ref: Pick<PageRef, "team">,
  keys: PageKeys,
  network: BreezNetwork,
  relays: readonly string[],
  timeoutMs: number
): Promise<PageLot | null> {
  const answers = await queryRelays(
    { kinds: [RECORD_KIND], authors: [ref.team], "#d": [keys.lot.address] },
    { channel: "anonymous", relays, timeoutMs },
    { quorum: "majority" }
  );
  if (answers.size < majority(relays.length)) return null;
  const { newest, newestUnreadable } = newestRecord(answers, (value) =>
    openPageLot(value, ref.team, keys, network)
  );
  return newest && (newestUnreadable ?? -1) <= newest.event.created_at ? newest.value : null;
}

/** What the owner reads of a page's lot; `newer`: a copy of a newer format is the newest. */
export type PageLotState = NewestRecord<PageLot> & { newer: boolean };

/**
 * The lots of several pages (one query), by id, as the owner reads them (`call.authKey`: the team's
 * key, their author). Null when fewer than a majority of the relays answered: a newer copy may be
 * on the others, and a lot is only written from what a majority holds.
 */
export async function fetchPageLots(
  team: TeamKeys,
  pages: readonly { id: string; keys: PageKeys }[],
  network: BreezNetwork,
  call: RelayCall
): Promise<Map<string, PageLotState> | null> {
  if (pages.length === 0) return new Map();
  const answers = await queryRelays(
    {
      kinds: [RECORD_KIND],
      authors: [team.publicKey],
      "#d": pages.map(({ keys }) => keys.lot.address)
    },
    call,
    { quorum: "majority" }
  );
  if (answers.size < majority(call.relays.length)) return null;
  return new Map(
    pages.map(({ id, keys }) => {
      const found = newestRecord(answers, (value) =>
        openPageLot(value, team.publicKey, keys, network)
      );
      const { newest, newestUnreadable } = found;
      const newer =
        newestUnreadable !== null && newestUnreadable >= (newest?.event.created_at ?? -1);
      return [id, { ...found, newer }];
    })
  );
}
