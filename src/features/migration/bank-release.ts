import { useEffect, useState } from "react";

import { logFailure } from "@/lib/log/log";
import {
  NewerBankReleaseError,
  bankReleasesText,
  parseBankReleases,
  type BankRelease
} from "@/lib/legacy-v2/bank-release-format";
import { readBankReleaseText, writeBankReleaseText } from "@/lib/legacy-v2/bank-release-store";
import { withCurrency } from "@/lib/locale/currency";
import { formatDate } from "@/lib/locale/date";
import {
  LegacyServerError,
  prepareLegacyMigration,
  refreshLegacySession,
  type LegacyPreparation,
  type LegacySession
} from "@/lib/legacy-v2/server";
import { currencyDigits, formatFiat } from "@/lib/terminal/amount";

import { dropHeldLegacySession, heldLegacySession, renewHeldLegacySession } from "./legacy-session";

/*
 * The release of the v2 account's IBAN at the bank step of a v2 owner's migration
 * (src/app/onboarding/bank.tsx): that IBAN is still registered on Swiss Bitcoin Pay's own
 * Mt Pelerin profile, which refuses it to the merchant's own. Before the bank step registers it,
 * the v2 server is asked to release it (`prepareLegacyMigration`), with the session that read the
 * v2 account, left held for the freeze and the copy of the history (legacy-session.ts). The v2
 * account takes no payment from that call on (unless nothing is to release).
 *
 * When the v2 account still owed money in fiat, the v2 server wires it to that IBAN first and frees
 * the IBAN days later (`transferring`, with when): the merchant may start in bitcoin meanwhile, and
 * the device keeps that moment (bank-release-format.ts: the date only) for the reminder of
 * "Wallet" (useBankReleaseNotice.tsx), the migration's last screen and "Bank account" of
 * "Settings". The amount and the IBAN's end said on the last screen are this run's only.
 */

/** A transfer of the v2 account's fiat balance under way (LegacyPreparation `transferring`). */
export type BankTransfer = Omit<Extract<LegacyPreparation, { status: "transferring" }>, "status">;

/**
 * Where the release stands for the bank step:
 * - `free`: the IBAN may be registered now (`none`, `released`);
 * - `transferring`: not before `transfer.retryAfter`;
 * - `pending`: an operation of the v2 account ends, asked again shortly;
 * - `support`: only the v2 service's support can go on (`unavailable`, an account it suspended);
 * - `noSession`: no session of the v2 account (the app restarted, the session ended): its e-mail
 *   and password are asked;
 * - `failed`: no answer, or one out of shape; `blocked`: the v2 server refused the network.
 */
export type ReleaseAnswer =
  | { kind: "free" }
  | { kind: "transferring"; transfer: BankTransfer }
  | { kind: "pending" }
  | { kind: "support" }
  | { kind: "noSession" }
  | { kind: "failed"; blocked: boolean };

function answerOf(preparation: LegacyPreparation): ReleaseAnswer {
  switch (preparation.status) {
    case "none":
    case "released":
      return { kind: "free" };
    case "pending":
      return { kind: "pending" };
    case "unavailable":
      return { kind: "support" };
    case "transferring": {
      const { status: _status, ...transfer } = preparation;
      return { kind: "transferring", transfer };
    }
  }
}

/**
 * Asks the v2 server once where the release stands, with the session held (never taken: the
 * freeze and the history's copy take it later). Its short-lived token renewed once when expired,
 * the renewed session held in its place; a session the v2 server refused is dropped (`noSession`).
 * Never rejects: a failure goes to the journal.
 */
export async function askBankRelease(): Promise<ReleaseAnswer> {
  const session = heldLegacySession();
  if (!session) return { kind: "noSession" };
  let current: LegacySession = session;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const preparation = await prepareLegacyMigration(current);
      renewHeldLegacySession(session, current);
      return answerOf(preparation);
    } catch (error) {
      const code = error instanceof LegacyServerError ? error.code : null;
      if (code === "refused" && attempt === 0 && current.refreshToken) {
        try {
          current = await refreshLegacySession(current.refreshToken);
          continue;
        } catch (renewal) {
          // Ended (refused): asked again with the password. Else (offline) the session still
          // serves: kept for the next try.
          if (renewal instanceof LegacyServerError && renewal.code === "refused") {
            dropHeldLegacySession(session);
            return { kind: "noSession" };
          }
          logFailure("Renewing the v2 session to release the v2 IBAN failed", renewal, false);
          const blocked = renewal instanceof LegacyServerError && renewal.code === "blocked";
          return { kind: "failed", blocked };
        }
      }
      if (code === "refused") {
        dropHeldLegacySession(session);
        return { kind: "noSession" };
      }
      renewHeldLegacySession(session, current);
      if (code === "rejected") {
        logFailure("Releasing the v2 IBAN was refused", error, false);
        return { kind: "support" };
      }
      logFailure("Releasing the v2 IBAN failed", error, false);
      return { kind: "failed", blocked: code === "blocked" };
    }
  }
  return { kind: "noSession" };
}

/** How often a `pending` release is asked again, and for how long at most. */
export const RELEASE_POLL_MS = 5_000;
export const RELEASE_POLL_LIMIT_MS = 60_000;

/**
 * askBankRelease, asked again every RELEASE_POLL_MS while `pending`, for RELEASE_POLL_LIMIT_MS at
 * most: still `pending` then, it is said so (the merchant tries again in a few minutes). Stops
 * as soon as `live` says the step is gone (its last answer returned). Never rejects.
 */
export async function checkBankRelease({
  live = () => true,
  now = Date.now,
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
}: {
  live?: () => boolean;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
} = {}): Promise<ReleaseAnswer> {
  const start = now();
  for (;;) {
    const answer = await askBankRelease();
    if (answer.kind !== "pending" || !live()) return answer;
    if (now() - start + RELEASE_POLL_MS > RELEASE_POLL_LIMIT_MS) return answer;
    await wait(RELEASE_POLL_MS);
    if (!live()) return answer;
  }
}

/**
 * The balance wired (`amount` a decimal text, `currency` ISO 4217) as the device's locale writes
 * it with its currency: exact, its integer minor units read from the text, never a float. Null
 * when unsaid, or with more decimals than the currency has (never rounded).
 */
export function transferAmountText(
  { amount, currency }: Pick<BankTransfer, "amount" | "currency">,
  languageTag: string
): string | null {
  if (amount === null || currency === null) return null;
  const digits = currencyDigits(currency);
  const [whole = "", fraction = ""] = amount.split(".");
  if (/[1-9]/.test(fraction.slice(digits))) return null;
  const minor = BigInt(`${whole}${fraction.slice(0, digits).padEnd(digits, "0")}`);
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return withCurrency(formatFiat(Number(minor), digits, languageTag), currency, languageTag);
}

/** The day the IBAN is free (`from`, Unix seconds), as the device's locale writes a day and month. */
export function releaseDateText(from: number, languageTag: string): string {
  return formatDate(new Date(from * 1000), languageTag, { day: "2-digit", month: "2-digit" });
}

/**
 * Whether the IBAN is free at `now` (ms): from the start of the day said (releaseDateText), in the
 * device's time zone. The v2 server replaces it a day before `from`: that day is free all along.
 */
export function releaseDue(from: number, now: number = Date.now()): boolean {
  const day = new Date(from * 1000);
  return now >= new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
}

/** The transfer the bank step was told in this run, for the migration's last screen. */
let told: { walletId: string; transfer: BankTransfer } | null = null;

/** The device's notes' reads and writes, one at a time: two changes never lose one another. */
let queue: Promise<unknown> = Promise.resolve();

function step<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run);
  queue = next.catch(() => undefined);
  return next;
}

async function readReleases(): Promise<BankRelease[]> {
  return parseBankReleases(await readBankReleaseText());
}

const listeners = new Set<() => void>();

/** Calls `listener` at each change of the device's notes; returns the unsubscription. */
export function subscribeBankReleases(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function changed(): void {
  for (const listener of [...listeners]) listener();
}

/**
 * "Start in bitcoin" while the v2 account's balance is wired (`transfer`): the device keeps when
 * the IBAN of `walletId`'s v2 account is free (its date only), and this run the transfer for the
 * migration's last screen. Never rejects (logged): a newer app's list is never written over.
 */
export function noteBankTransfer(walletId: string, transfer: BankTransfer): Promise<void> {
  const wallet = walletId.toLowerCase();
  told = { walletId: wallet, transfer };
  return step(async () => {
    const releases = (await readReleases()).filter((release) => release.wallet !== wallet);
    await writeBankReleaseText(
      bankReleasesText([...releases, { wallet, from: transfer.retryAfter }])
    );
  })
    .then(changed)
    .catch((error: unknown) => {
      logFailure("Keeping the date of the v2 IBAN's release failed", error);
    });
}

/**
 * Forgets the release of `walletId`'s v2 IBAN: a bank account saved for the account, or the
 * reminder hidden. Never rejects (logged).
 */
export function forgetBankRelease(walletId: string): Promise<void> {
  const wallet = walletId.toLowerCase();
  if (told?.walletId === wallet) told = null;
  return step(async () => {
    const releases = await readReleases();
    if (!releases.some((release) => release.wallet === wallet)) return false;
    await writeBankReleaseText(
      bankReleasesText(releases.filter((release) => release.wallet !== wallet))
    );
    return true;
  })
    .then((removed) => {
      if (removed) changed();
    })
    .catch((error: unknown) => {
      if (!(error instanceof NewerBankReleaseError)) {
        logFailure("Forgetting the date of the v2 IBAN's release failed", error);
      }
    });
}

/**
 * When the IBAN of `walletId`'s v2 account is free (Unix seconds), as this device noted it; null
 * when it noted none, or its list could not be read.
 */
export function readBankRelease(walletId: string): Promise<number | null> {
  const wallet = walletId.toLowerCase();
  return step(readReleases).then(
    (releases) => releases.find((release) => release.wallet === wallet)?.from ?? null,
    (error: unknown) => {
      logFailure("Reading the date of the v2 IBAN's release failed", error);
      return null;
    }
  );
}

/** The transfer told to the bank step in this run for `walletId`, if any (see `told`). */
export function toldBankTransfer(walletId: string | null): BankTransfer | null {
  return walletId !== null && told?.walletId === walletId.toLowerCase() ? told.transfer : null;
}

/**
 * readBankRelease of `walletId`, read again at each change of the notes: undefined while read,
 * null without one.
 */
export function useBankReleaseDate(walletId: string | null): number | null | undefined {
  const [read, setRead] = useState<{ walletId: string; from: number | null } | null>(null);
  const [changes, setChanges] = useState(0);
  useEffect(() => subscribeBankReleases(() => setChanges((count) => count + 1)), []);
  useEffect(() => {
    if (walletId === null) return;
    let live = true;
    void readBankRelease(walletId).then((from) => {
      if (live) setRead({ walletId, from });
    });
    return () => {
      live = false;
    };
  }, [walletId, changes]);
  if (walletId === null) return null;
  return read?.walletId === walletId ? read.from : undefined;
}

/** For the tests: a new run of the app. */
export function resetBankTransfer(): void {
  told = null;
}
