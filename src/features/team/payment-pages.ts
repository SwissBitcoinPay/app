import { bytesToHex } from "@noble/hashes/utils.js";

import { getPaymentLinkOrigin } from "@/config/payment-links";
import { majority } from "@/config/registry";
import { MAX_PAYMENT_PAGES } from "@/config/team";
import { whenAccountSynced } from "@/features/account/session";
import { getBreezNetwork } from "@/lib/breez/config";
import { supportContactFields } from "@/lib/contact/support-contact";
import { logFailure } from "@/lib/log/log";
import type { NostrEvent } from "@/lib/nostr/event";
import { publishToRelays, queryRelays, type RelayCall } from "@/lib/nostr/pool";
import { RECORD_KIND, newestRecord, type NewestRecord } from "@/lib/nostr/record";
import { payerNodeOf } from "@/lib/onchain/node";
import {
  derivePageKeys,
  openPage,
  pageEvent,
  pageLinkUrl,
  removedPage,
  type ActivePage,
  type PageKeys,
  type PageRecord
} from "@/lib/payment-link/page";
import { fetchPageLots, pageLotEvent } from "@/lib/payment-link/page-lot";
import { linkRegistryEpoch } from "@/lib/payment-link/payload";
import { nowUnix } from "@/lib/rates/snapshot";
import {
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  newMemberId,
  pageSecretKey,
  type TeamKeys
} from "@/lib/team/keys";
import { pageSeat, type PaymentPage } from "@/lib/team/roster";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";

import {
  TeamError,
  decidingRoster,
  normalizeMemberName,
  openTeam,
  relayCall,
  removeSeat,
  teamProfile,
  teamRelays,
  withTeamLock,
  type ChannelProfile
} from "./owner";
import { publishActiveSeat, readRoster, type RosterStatus } from "./roster";

/*
 * The owner's side of the payment pages (src/lib/payment-link/page.ts): a link that never changes,
 * which each customer opens to pay a sale of their own. What a page is (its name, its currency and
 * its price, fixed at its creation) is its seat in the roster; its record, which its payers read,
 * is made from it and from the account's settings. As a member's channel, the record is kept in
 * step, moved with the account's relays and removed by owner.ts (syncTeamChannels, moveTeam,
 * removeSeat); its lot of on-chain addresses is filled by page-addresses.ts.
 */

/** The keys of the page `id`, which its link gives its payers too. */
export function pageKeysOf(team: TeamKeys, id: string): PageKeys {
  return derivePageKeys(pageSecretKey(team, id));
}

/** The logos a page carries: the views of the business's full logo and of its light version. */
function logosOf({
  fullLogo,
  fullLogoOnDark
}: ChannelProfile): Pick<ActivePage, "logo" | "logoOnDark"> {
  if (!fullLogo) return {};
  return { logo: fullLogo, ...(fullLogoOnDark ? { logoOnDark: fullLogoOnDark } : {}) };
}

/** The record of `page`, of a business of `profile`, its sales going to `relays`. */
export function activePage(
  team: TeamKeys,
  page: PaymentPage,
  profile: ChannelProfile,
  relays: readonly string[],
  updatedAt: number
): ActivePage {
  const reader = deriveRegistryReader(team).publicKey;
  const bitcoinNode = payerNodeOf(profile.bitcoinNode);
  return {
    version: 1,
    status: "active",
    label: page.name,
    businessName: profile.businessName,
    lightningAddress: profile.lightningAddress,
    currency: page.currency,
    digits: page.digits,
    amount: page.amount,
    registryKey: bytesToHex(deriveRegistryKey(team)),
    registryReader: reader,
    ...linkRegistryEpoch(reader),
    linkOwner: deriveLinkOwner(team).publicKey,
    relays: [...relays],
    ...logosOf(profile),
    ...supportContactFields(profile),
    ...(bitcoinNode ? { bitcoinNode } : {}),
    ...(profile.suspendedFrom === null ? {} : { suspendedFrom: profile.suspendedFrom }),
    updatedAt
  };
}

/** Whether two records of a page say the same, their dates aside. */
export function samePage(a: PageRecord, b: PageRecord): boolean {
  const [x, y] = [a, b] as unknown as Record<string, unknown>[];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => key === "updatedAt" || JSON.stringify(x![key]) === JSON.stringify(y![key])
  );
}

/**
 * The records of several pages at once, by id (as fetchChannels: one query): per page, the newest
 * copy and what each relay holds. Never rejects: null when no relay answered.
 */
export async function fetchPages(
  team: TeamKeys,
  pages: readonly { id: string; keys: PageKeys }[],
  call: RelayCall
): Promise<Map<string, NewestRecord<PageRecord>> | null> {
  if (pages.length === 0) return new Map();
  const answers = await queryRelays(
    {
      kinds: [RECORD_KIND],
      authors: [team.publicKey],
      "#d": pages.map(({ keys }) => keys.record.address)
    },
    call,
    { quorum: "majority" }
  );
  if (answers.size === 0) return null;
  return new Map(
    pages.map(({ id, keys }) => [
      id,
      newestRecord(answers, (value) => openPage(value, team.publicKey, keys))
    ])
  );
}

/**
 * The record that removes the page of `keys`, dated `updatedAt`: whose page it was, as `held` (its
 * newest record) tells, else as the account does when the relays gave none.
 */
export async function pageRemoval(
  team: TeamKeys,
  keys: PageKeys,
  held: PageRecord | null,
  updatedAt: number
): Promise<NostrEvent> {
  const business = held ?? (await businessOf(team));
  return pageEvent(team, keys, removedPage(business, updatedAt));
}

/** What a removed page still tells of the open account's business. */
async function businessOf(team: TeamKeys): Promise<Parameters<typeof removedPage>[0]> {
  const profile = await teamProfile(openTeam().settings);
  if (!profile) {
    throw new TeamError("noAccount", "This device does not take this account's payments");
  }
  return {
    businessName: profile.businessName,
    lightningAddress: profile.lightningAddress,
    linkOwner: deriveLinkOwner(team).publicKey,
    ...logosOf(profile),
    ...supportContactFields(profile)
  };
}

/**
 * Empties the lot of on-chain addresses of a page being removed, dated after the copy the relays
 * hold. Never rejects nor holds the removal back: the page's record alone stops its sales.
 */
export async function emptyPageLot(
  team: TeamKeys,
  keys: PageKeys,
  call: RelayCall,
  now: number
): Promise<void> {
  try {
    const found = await fetchPageLots(team, [{ id: "", keys }], getBreezNetwork(), call);
    const lot = found?.get("");
    // None, emptied already, or one of a newer format, never written over.
    if (!lot?.newest || lot.newer || lot.newest.value.addresses.length === 0) return;
    const updatedAt = Math.max(now, lot.newest.value.updatedAt + 1);
    const event = pageLotEvent(team, keys, { addresses: [], tags: [], updatedAt });
    await publishToRelays(event, call, { quorum: "majority" });
  } catch (error) {
    logFailure("Emptying a removed page's lot of on-chain addresses failed", error);
  }
}

/**
 * The link of `page`, on this build's web app, naming the account's relays as they are; null
 * without a web app (the pages are then not offered). One printed before a change of relays is
 * followed from the list it names (fetchPage).
 */
export function paymentPageUrl(page: Pick<PaymentPage, "id">): string | null {
  const origin = getPaymentLinkOrigin();
  if (origin === null) return null;
  const { team, settings } = openTeam();
  return pageLinkUrl(origin, {
    team: team.publicKey,
    key: pageSecretKey(team, page.id),
    relays: settings.relays
  });
}

/**
 * Creates a payment page named `name`, of `price` (its currency as the owner read it, its `amount`
 * null when its payers type theirs), counted on the roster a majority of the relays gave
 * (MAX_PAYMENT_PAGES). Its record goes to a majority of them first, then its seat: a page listed
 * can be paid at once, and a record whose seat no majority took is one nobody has the link of.
 * TeamError "unreachable" when either fails: trying again makes another page.
 */
export async function createPaymentPage(
  name: string,
  price: Pick<PaymentPage, "currency" | "digits" | "amount">
): Promise<PaymentPage> {
  openTeam();
  const normalized = normalizeMemberName(name);
  if (normalized === "") throw new TeamError("invalidName", "No name");
  if (getPaymentLinkOrigin() === null) throw new TeamError("noWebApp", "No web app for its link");
  // The account's relays as the sync left them (another of the owner's devices may have changed
  // them).
  await whenAccountSynced();
  return withTeamLock(async () => {
    const { team, settings } = openTeam();
    const read = await decidingRoster(team);
    if (read.roster.pages.length >= MAX_PAYMENT_PAGES) {
      throw new TeamError("tooMany", "Too many payment pages");
    }
    const profile = await teamProfile(settings);
    if (!profile) {
      throw new TeamError("noAccount", "This device does not take this account's payments");
    }
    const { currency, digits, amount } = price;
    const page: PaymentPage = {
      id: newMemberId(),
      name: normalized,
      createdAt: nowUnix(),
      currency,
      digits,
      amount
    };
    const { relays } = settings;
    const took = await publishToRelays(
      pageEvent(
        team,
        pageKeysOf(team, page.id),
        activePage(team, page, profile, relays, page.createdAt)
      ),
      relayCall(team),
      { quorum: "majority" }
    );
    if (
      took.length < majority(relays.length) ||
      !(await publishActiveSeat(team, pageSeat(page), relays, { created: true }))
    ) {
      throw new TeamError("unreachable", "No majority of the relays took the payment page");
    }
    return page;
  });
}

/**
 * Removes the page `shown` (as the screen listed it) for good, as removeSeat does: its link then
 * says that it takes no payment any more. A sale already made by one of its payers can still be
 * paid, its payment reaches the merchant's wallet.
 */
export async function removePaymentPage(shown: PaymentPage): Promise<void> {
  openTeam();
  // The account's relays as the sync left them (another of the owner's devices may have changed
  // them).
  await whenAccountSynced();
  return withTeamLock(() => removeSeat(pageSeat(shown)));
}

export type PaymentPagesView = {
  /** In the order they were created. */
  pages: PaymentPage[];
  /** As TeamView's `roster`. */
  roster: RosterStatus;
  newer: boolean;
};

/** The account's payment pages, as the roster has them ("Integrations"). */
export async function loadPaymentPages(): Promise<PaymentPagesView> {
  const { team } = openTeam();
  const read = await readRoster(team, teamRelays(), TEAM_TIMEOUT_MS.waiting);
  return { pages: read.roster.pages, roster: read.status, newer: read.newerUnreadable };
}
