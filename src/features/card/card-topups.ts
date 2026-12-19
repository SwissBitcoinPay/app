import { BUY_AWAITED_MS, BUY_PHONE_READ_MS } from "@/config/mtpelerin";
import type { AccountMtpAccess } from "@/features/sell/account-flow";
import { normalizeLightningAddress } from "@/lib/lightning/lnurl";
import { logFailure } from "@/lib/log/log";
import {
  lightningAccountsOf,
  unreadableAccountsOf,
  unreadableAccountError
} from "@/lib/mtpelerin/accounts";
import { ORDERS_PAGE_SIZE } from "@/lib/mtpelerin/api";
import { cardTopUps, type CardTopUp } from "@/lib/mtpelerin/buy";
import { isE164 } from "@/lib/mtpelerin/guards";
import { createMtpSession, MtpSessionLostError, type MtpSession } from "@/lib/mtpelerin/session";
import type { MtpOrder, MtpTransactionGroup } from "@/lib/mtpelerin/types";
import { within } from "@/lib/within";

/*
 * What the account's Mt Pelerin session (cardMtpAccess: "Sell"'s, shared by the account's
 * devices) tells of a card's top-ups from the bank: the phone number its page is opened with, and
 * the top-ups delivering to the card. Never a login: without a session, nothing is read (the card
 * offers "Track my top-ups"). Read afresh at each call, nothing kept: the same on every device of
 * the account.
 */

/** The account's session at Mt Pelerin, null without one: never a login. */
async function sessionOf(access: AccountMtpAccess): Promise<MtpSession | null> {
  const { refreshToken } = await access.sessions.load();
  const session = createMtpSession(access.api, access.sessions, refreshToken);
  return session.open() ? session : null;
}

/** Whether the account holds a Mt Pelerin session (not proven valid until a call uses it). */
export async function hasTopUpSession(access: AccountMtpAccess): Promise<boolean> {
  return (await sessionOf(access)) !== null;
}

/**
 * The phone number of the account's Mt Pelerin profile, for its page to open on its SMS code: with
 * Mt Pelerin's production only (the page is production's, a dev/test profile is not there), with a
 * session only, within BUY_PHONE_READ_MS. Null otherwise, or when it fails (said to the journal):
 * the link is made without it.
 */
export async function topUpPhone(access: AccountMtpAccess): Promise<string | null> {
  if (access.environment !== "production") return null;
  const read = async () => {
    const session = await sessionOf(access);
    if (session === null) return null;
    const person = await session.authed((token) => access.api.findPerson(token));
    return person !== null && isE164(person.phone) ? person.phone : null;
  };
  try {
    return await within(read(), BUY_PHONE_READ_MS);
  } catch (error) {
    if (!(error instanceof MtpSessionLostError)) {
      logFailure("Reading the Mt Pelerin phone number for a top-up failed", error, false);
    }
    return null;
  }
}

/**
 * The pages of transactions, and of orders, read at most: beyond, the tracking is unavailable
 * (TooManyToTrackError), never a part of them shown as all. "Sell"'s sales are among them.
 */
const MAX_PAGES = 25;

/** More of the profile's transactions or orders in the tracked week than MAX_PAGES pages hold. */
export class TooManyToTrackError extends Error {
  constructor() {
    super("Too many Mt Pelerin transactions or orders to track a card's top-ups");
    this.name = "TooManyToTrackError";
  }
}

/** Each record of `records` once (one on two pages, a new one listed meanwhile). */
function once<T extends { id: string }>(records: readonly T[]): T[] {
  return [...new Map(records.map((record) => [record.id, record])).values()];
}

/** An ISO 8601 day, as the orders' list takes it. */
function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The card's top-ups, or "signedOut": no session (the card's address not read then), or one lost
 * (logged out on another device). No Lightning account of the card's address at Mt Pelerin: none
 * made there yet (its page registers it at the first purchase). The profile's transactions are
 * read down to one older than the week tracked (BUY_AWAITED_MS, a day more), its orders of that
 * week all. Rejects when Mt Pelerin or the address could not be read, or when they are too many to
 * read (TooManyToTrackError): never told as none.
 */
export type CardTopUpsRead =
  { kind: "signedOut" } | { kind: "read"; current: CardTopUp[]; ended: CardTopUp[] };

export async function readCardTopUps(
  access: AccountMtpAccess,
  readAddress: () => Promise<string>,
  nowMs: number = Date.now()
): Promise<CardTopUpsRead> {
  const session = await sessionOf(access);
  if (session === null) return { kind: "signedOut" };
  const { api } = access;
  const address = await readAddress();
  try {
    const accounts = await session.authed((token) =>
      api.listAccounts(token, { crypto_address: address })
    );
    // The card's address only, whatever else the filter let through.
    const normalized = normalizeLightningAddress(address);
    const account = lightningAccountsOf(accounts).find((a) => a.cryptoAddress === normalized);
    if (!account) {
      // An account the guards could not read may be the card's: "none" is never told then.
      const [unreadable] = unreadableAccountsOf(accounts);
      if (unreadable) throw unreadableAccountError(unreadable);
      return { kind: "read", current: [], ended: [] };
    }
    // The week tracked, a day more on each side (Mt Pelerin reads days in Zurich).
    const day = 24 * 60 * 60_000;
    const fromMs = nowMs - BUY_AWAITED_MS - day;
    // The transactions, newest first, down to one made before the week.
    const groups: MtpTransactionGroup[] = [];
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) throw new TooManyToTrackError();
      const read = await session.authed((token) =>
        api.listTransactionGroups(token, page * ORDERS_PAGE_SIZE)
      );
      groups.push(...read);
      const oldest = read.at(-1);
      if (read.length < ORDERS_PAGE_SIZE || (oldest && oldest.createdAt * 1000 < fromMs)) break;
    }
    // The orders of the week, every page.
    const fromDate = isoDay(fromMs);
    const toDate = isoDay(nowMs + 2 * day);
    const orders: MtpOrder[] = [];
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) throw new TooManyToTrackError();
      const read = await session.authed((token) =>
        api.listOrders(token, { fromDate, toDate, skip: page * ORDERS_PAGE_SIZE })
      );
      orders.push(...read.orders);
      if (read.orders.length < ORDERS_PAGE_SIZE) break;
    }
    return {
      kind: "read",
      ...cardTopUps({ groups: once(groups), orders: once(orders), accountId: account.id, nowMs })
    };
  } catch (error) {
    if (error instanceof MtpSessionLostError) return { kind: "signedOut" };
    throw error;
  }
}
