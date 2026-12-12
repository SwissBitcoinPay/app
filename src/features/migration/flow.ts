import type { Href } from "expo-router";

import type { BankDetails } from "@/features/bank/bank-details";
import { logFailure } from "@/lib/log/log";
import { forgetLegacyWebWallet, legacyWebWallet, type LegacyState } from "@/lib/legacy-v2/store";
import {
  LegacyServerError,
  fetchLegacyAccount,
  logInLegacy,
  logOutLegacy,
  refreshLegacySession,
  type LegacyAccount,
  type LegacySession
} from "@/lib/legacy-v2/server";

import { closeLegacySession, holdLegacySession } from "./legacy-session";
import { migrationPlan, type MigrationPlan } from "./plan";

/*
 * The migration of a v2 owner, from the account's card (src/app/migration/index.tsx) to its last
 * screen (src/app/migration/done.tsx), in memory: a restart of the app drops it, and the device
 * then opens as any device does (the v2 app's session is forgotten once the account exists:
 * onAccountCreated).
 *
 * 1. The v2 account, read on the v2 server with the v2 app's session as soon as its card shows
 *    (readLegacySessionOnce), else the e-mail and password of the v2 account (readWithPassword),
 *    its password reset when forgotten: never without it (the v2 account is frozen at the end,
 *    which only its owner's session can ask);
 * 2. the card of the account read, then "Migrate": the passkey, which creates the account with
 *    those settings (usePasskeyAccount's `created`);
 * 3. "Your account is up to date": the v2 account's freeze (freeze.ts), the v2 wallet's transfer
 *    (transfer.ts), what is left to do.
 *
 * "Forgot your password" and "New password" lead back to the account's card by migrationHref: the
 * card opens only with the parameters it was opened with, and takes the cards' choice from them.
 */

type Migration = {
  legacy: LegacyState;
  /**
   * Whether its owner also holds cards ("Both" of the migration's choice,
   * src/app/migration/choice.tsx): the account is created with them said (plan.ts `withCards`),
   * and "Add a card" opens once it is set up. Set again each time the account's card shows
   * (resumeMigration): another choice made meanwhile replaces it.
   */
  cards: boolean;
  /** The v2 account as its owner's session read it; null when it could not be. */
  account: LegacyAccount | null;
  /**
   * The id of the account's wallet once the account exists: the last screen follows the setup of
   * that account's point of sale, never another account's.
   */
  createdWalletId: string | null;
  /**
   * The e-mail typed for the password, given again to "Forgot your password" and after a new
   * password: never stored. Not a secret, but not logged either.
   */
  email: string;
  /**
   * "This is not my account": what the v2 app left on this device (its copy of the account, its
   * session) is another account's, never shown nor taken again in this migration.
   */
  notMine: boolean;
  /** The read with the v2 app's session (readLegacySessionOnce), once started; null before. */
  sessionRead: Promise<boolean> | null;
  /** Whether that read ended (it never rejects). */
  sessionDone: boolean;
  /**
   * The password that read the v2 account (readWithPassword), kept while the v2 web app's wallet is
   * in memory (legacyWebWallet): it may open that wallet at the end, one tap to move its money
   * (web-wallet.ts). In memory only, never logged nor stored; forgotten with the wallet
   * (forgetMigrationWebWallet), at "This is not my account" and when the migration ends.
   */
  walletPassword: string | null;
  /**
   * Whether it ended without an answer of the v2 server on the session (offline, a timeout, an
   * answer out of shape), not refused: the session may still serve, the card offers to try again.
   */
  sessionUnreachable: boolean;
  /**
   * Whether that was a refusal of the network the request came from (LegacyServerError `blocked`):
   * the card says so, and still offers to try again.
   */
  sessionBlocked: boolean;
};

let current: Migration | null = null;

/**
 * A migration without the v2 app on this device (`manual`, src/app/migration/index.tsx): its owner
 * says who they are by the password. One object: resumeMigration and migrationHref tell such a
 * migration by it.
 */
export const MANUAL_LEGACY: LegacyState = {
  role: "owner",
  account: null,
  tokens: null,
  hasWallet: false
};

/**
 * The password's refusals of this run of the app, whatever screen asked: the v2 server (TrailBase)
 * locks the account at the third in a row, which serves until the end of the v2 service. And
 * whether it asked for a second factor, which this app cannot give. Never reset by a new attempt
 * of the migration: only a restart of the app forgets them.
 */
const password = { refusals: 0, secondFactor: false, changed: false };

/** Refusals after which the password is no longer asked (see `password`). */
export const MAX_PASSWORD_REFUSALS = 2;

/**
 * Starts the migration of the device's v2 app (`legacy`, an owner's), its owner holding cards too
 * when `cards`. The password's screen starts with the e-mail of the v2 app's copy of the account,
 * when it has one.
 */
export function beginMigration(legacy: LegacyState, { cards = false } = {}): void {
  current = {
    legacy,
    cards,
    account: null,
    createdWalletId: null,
    email: legacy.account?.email ?? "",
    notMine: false,
    sessionRead: null,
    sessionDone: false,
    sessionUnreachable: false,
    sessionBlocked: false,
    walletPassword: null
  };
}

/**
 * The migration of `legacy` (what the v2 app left, or a migration without it): the one under way
 * when it is of that very state (the card shown again: back from "Forgot your password", after a
 * new password), else a new one (beginMigration). Whether its owner holds cards is the choice
 * made last (`cards`), the migration under way's included.
 */
export function resumeMigration(
  legacy: LegacyState,
  { cards = false }: { cards?: boolean } = {}
): Readonly<Migration> {
  if (current?.legacy !== legacy) beginMigration(legacy, { cards });
  else current.cards = cards;
  return current!;
}

/** Whether the owner of the migration under way also holds cards (see `cards`). */
export function migrationWithCards(): boolean {
  return current?.cards ?? false;
}

/**
 * The address of the account's card (src/app/migration/index.tsx) for the migration under way,
 * with the parameters the card opens with: `manual` without the v2 app on this device, with `cards`
 * when its owner holds cards too (resumeMigration sets `cards` from it again), `owner` on a till's
 * device. Without a migration under way (the app opened by the reset link, or restarted), the
 * start of a migration without the v2 app: a device with the v2 app's owner opens their own.
 */
export function migrationHref(): Href {
  if (!current) return { pathname: "/migration", params: { manual: "1" } };
  if (current.legacy === MANUAL_LEGACY) {
    return {
      pathname: "/migration",
      params: { manual: "1", ...(current.cards ? { cards: "1" } : {}) }
    };
  }
  if (current.legacy.role !== "owner") return { pathname: "/migration", params: { owner: "1" } };
  return "/migration";
}

/**
 * The v2 app's copy of the account, as the card shows it before the v2 server answers; null when
 * none, or when its owner said it is not theirs (`notMine`).
 */
export function legacyAccountCopy(): LegacyState["account"] {
  return current && !current.notMine ? current.legacy.account : null;
}

/** The migration under way, if any. */
export function getMigration(): Readonly<Migration> | null {
  return current;
}

/**
 * The account public keys of the v2 app's wallets as the v2 server lists them, for the migration
 * under way: typed words must be one of theirs (transfer.ts). Empty when unknown.
 */
export function legacyWalletKeys(): string[] {
  const account = current?.account;
  const wallets = [
    ...(account?.localWallets ?? []),
    ...(account?.depositWallet ? [account.depositWallet] : [])
  ];
  return [...new Set(wallets.flatMap(({ key }) => (key ? [key] : [])))];
}

/** The password kept for the v2 web app's wallet (see `walletPassword`), if any. */
export function migrationWalletPassword(): string | null {
  return current?.walletPassword ?? null;
}

/** Keeps `secret` as the password that opens the v2 web app's wallet (a password typed for it). */
export function keepMigrationWalletPassword(secret: string): void {
  if (current && legacyWebWallet() !== null) current.walletPassword = secret;
}

/**
 * Forgets the v2 web app's wallet and the password kept for it: its money moved, its owner
 * declined, or it is not the v2 account's.
 */
export function forgetMigrationWebWallet(): void {
  if (current) current.walletPassword = null;
  forgetLegacyWebWallet();
}

/**
 * Whether the migration under way is of the v2 app that left its wallet's words on this device:
 * its own session, not one its owner said is another account's ("This is not my account"). Only
 * then may those words go to the account it opens (wallet-owner.ts).
 */
export function migrationHoldsDeviceWallet(): boolean {
  return current !== null && current.legacy.hasWallet && !current.notMine;
}

/** The v2 account read for the migration under way, if it was. */
export function readLegacyAccount(): LegacyAccount | null {
  return current?.account ?? null;
}

/** Keeps the e-mail typed for the v2 account (see `email`). */
export function rememberMigrationEmail(email: string): void {
  if (current) current.email = email.trim();
}

/** The e-mail typed for the v2 account in this migration, "" when none. */
export function migrationEmail(): string {
  return current?.email ?? "";
}

/**
 * "This is not my account": forgets the v2 account read, its e-mail with it, and closes its
 * session, so that another one is read (the password's screen). The migration goes on, its account
 * not created.
 */
export function forgetLegacyAccount(): void {
  if (current) {
    current.account = null;
    current.email = "";
    current.notMine = true;
    current.walletPassword = null;
  }
  closeLegacySession();
}

/** Forgets the migration (its last screen left, a login instead), the v2 web app's wallet with it. */
export function endMigration(): void {
  if (current) current.walletPassword = null;
  current = null;
  forgetLegacyWebWallet();
  // Held still: the history's copy never started with it (a login instead).
  closeLegacySession();
}

/** For the tests: a new run of the app. */
export function resetMigration(): void {
  current = null;
  forgetLegacyWebWallet();
  closeLegacySession();
  password.refusals = 0;
  password.secondFactor = false;
  password.changed = false;
}

/** The new account's settings, from what the migration read and the cards its owner holds. */
export function currentPlan(): MigrationPlan | null {
  return current
    ? migrationPlan(legacyAccountCopy(), current.account, { withCards: current.cards })
    : null;
}

/**
 * Whether the last screen shows next for the open account (`walletId`): the one the migration
 * created, never another opened since (a sign-up started afresh from the welcome screen).
 */
export function migrationCreated(walletId: string | null): boolean {
  return walletId !== null && current?.createdWalletId === walletId;
}

/**
 * The v2 bank account the bank step's form starts with (plan.ts `bankDraft`), for the account the
 * migration created (`walletId`) only; null otherwise, or once the app restarted (the migration is
 * this run's: the form is then empty, as at any sign-up).
 */
export function migrationBankDraft(walletId: string | null): BankDetails | null {
  return migrationCreated(walletId) ? (currentPlan()?.bankDraft ?? null) : null;
}

/** The account of `walletId` exists, created by the migration. */
export function markMigrationCreated(walletId: string): void {
  if (current) current.createdWalletId = walletId;
}

/**
 * A new password was set ("New password", password.tsx): one more try is given, for it. The
 * refusals before still count: TrailBase's lock counts the account's failures, not which password
 * failed (refused at the fourth try after three: MAX_PASSWORD_REFUSALS + 1 stays below). A second
 * factor still stops.
 */
export function passwordChanged(): void {
  password.changed = true;
}

/** Whether the try of a new password was given already in this run of the app (passwordChanged). */
export function passwordChangeGiven(): boolean {
  return password.changed;
}

/** Why the password is no longer asked in this run of the app, if it is not. */
export function passwordStopped(): "refused" | "secondFactor" | null {
  if (password.secondFactor) return "secondFactor";
  return password.refusals >= MAX_PASSWORD_REFUSALS + (password.changed ? 1 : 0) ? "refused" : null;
}

/**
 * Reads the account with `session`, then holds it for the copy of the account's history
 * (legacy-session.ts), which closes it; closed at once when the read failed.
 */
async function readAndHold(session: LegacySession): Promise<LegacyAccount> {
  try {
    const account = await fetchLegacyAccount(session);
    holdLegacySession(session);
    return account;
  } catch (error) {
    void logOutLegacy(session);
    throw error;
  }
}

/**
 * The v2 account read with the v2 app's own session, renewed first when it can be (its short-lived
 * token expires within the hour). False when that session no longer serves (ended, refused, the
 * server unreachable, an answer out of shape), or is another account's (`notMine`): the e-mail and
 * password are asked then.
 */
export async function readWithLegacySession(): Promise<boolean> {
  const migration = current;
  const tokens = migration && !migration.notMine ? migration.legacy.tokens : null;
  if (!migration || !tokens) return false;
  try {
    const session = tokens.refreshToken
      ? await refreshLegacySession(tokens.refreshToken)
      : { authToken: tokens.authToken, refreshToken: null };
    const account = await readAndHold(session);
    if (current === migration) migration.account = account;
    return current === migration;
  } catch (error) {
    // A session that ended is no failure: the password is asked.
    if (!(error instanceof LegacyServerError && error.code === "refused")) {
      logFailure("Reading the v2 account with its session failed", error, false);
      if (current === migration) {
        migration.sessionUnreachable = true;
        migration.sessionBlocked = error instanceof LegacyServerError && error.code === "blocked";
      }
    }
    return false;
  }
}

/**
 * readWithLegacySession, once per migration: the card starts it as it shows (a second render, the
 * card shown again, gets the same read), never with a session of its own to renew twice.
 */
export function readLegacySessionOnce(): Promise<boolean> {
  const migration = current;
  if (!migration) return Promise.resolve(false);
  migration.sessionRead ??= readWithLegacySession().finally(() => {
    migration.sessionDone = true;
  });
  return migration.sessionRead;
}

/**
 * Whether the v2 app's session may still read the v2 account in this migration: one was left
 * (on the device, or by a v2 web app's hand-off), it is the owner's, and its read did not end yet.
 */
export function legacySessionPending(): boolean {
  if (!current || current.notMine || !current.legacy.tokens || current.account) return false;
  return !current.sessionDone;
}

/**
 * Whether the read with the v2 app's session ended without the v2 server's answer (offline, a
 * timeout): the session may still serve, never taken for a refused one.
 */
export function legacySessionUnreachable(): boolean {
  if (!current || current.notMine || current.account) return false;
  return current.sessionDone && current.sessionUnreachable;
}

/**
 * Whether the read with the v2 app's session ended unreachable (legacySessionUnreachable) because
 * the v2 server refused the network it came from (LegacyServerError `blocked`).
 */
export function legacySessionBlocked(): boolean {
  return legacySessionUnreachable() && current!.sessionBlocked;
}

/**
 * The read with the v2 app's session again, after it ended unreachable (legacySessionUnreachable):
 * the next readLegacySessionOnce asks the v2 server anew. Nothing for a refused session.
 */
export function retryLegacySession(): void {
  if (!legacySessionUnreachable() || !current) return;
  current.sessionRead = null;
  current.sessionDone = false;
  current.sessionUnreachable = false;
  current.sessionBlocked = false;
}

/**
 * Why the e-mail and password did not read the v2 account. `blocked`: the v2 server refused the
 * network the request came from (LegacyServerError `blocked`); never counted as a refusal of the
 * password, tried again at will (from another network).
 */
export type PasswordFailure = "refused" | "secondFactor" | "blocked" | "unreachable";

/**
 * A session of the v2 account opened with the e-mail and password of its owner, the refusals
 * counted for the whole run of the app (`password`): the migration's (readWithPassword) and the
 * copy of the history's from "Settings" (src/app/(app)/settings/legacy-history.tsx). Never keeps
 * nor logs either: the error's text names the route only.
 */
export async function openLegacySession(
  email: string,
  secret: string
): Promise<{ ok: true; session: LegacySession } | { ok: false; failure: PasswordFailure }> {
  if (passwordStopped()) return { ok: false, failure: "unreachable" };
  try {
    return { ok: true, session: await logInLegacy(email.trim(), secret) };
  } catch (error) {
    if (error instanceof LegacyServerError && error.code === "refused") {
      password.refusals += 1;
      return { ok: false, failure: "refused" };
    }
    // Its code tells support which: a second factor, the network refused, no answer.
    logFailure("Logging in to the v2 account failed", error, false);
    const code = error instanceof LegacyServerError ? error.code : null;
    if (code === "secondFactor") {
      password.secondFactor = true;
      return { ok: false, failure: "secondFactor" };
    }
    // Nothing kept: the next try may come from a network the v2 server takes.
    if (code === "blocked") return { ok: false, failure: "blocked" };
    return { ok: false, failure: "unreachable" };
  }
}

/**
 * The v2 account read with the e-mail and password of its owner, the session held for the copy of
 * the history (readAndHold). Never
 * keeps nor logs either: the error's text names the route only.
 */
export async function readWithPassword(
  email: string,
  secret: string
): Promise<{ ok: true } | { ok: false; failure: PasswordFailure }> {
  const migration = current;
  if (!migration) return { ok: false, failure: "unreachable" };
  const opened = await openLegacySession(email, secret);
  if (!opened.ok) return opened;
  try {
    const account = await readAndHold(opened.session);
    if (current !== migration) return { ok: false, failure: "unreachable" };
    migration.account = account;
    // Only while the v2 web app's wallet is here to open (see `walletPassword`).
    if (legacyWebWallet() !== null) migration.walletPassword = secret;
    return { ok: true };
  } catch (error) {
    logFailure("Reading the v2 account with its password failed", error, false);
    const blocked = error instanceof LegacyServerError && error.code === "blocked";
    return { ok: false, failure: blocked ? "blocked" : "unreachable" };
  }
}
