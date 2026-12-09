import { hasMainWallet } from "@/features/account/main-wallet";
import { logFailure } from "@/lib/log/log";
import { fetchLegacyWalletBalance, type LegacyServerOptions } from "@/lib/legacy-v2/server";
import { legacyWebWallet } from "@/lib/legacy-v2/store";
import {
  couldCoverLeastFees,
  isLegacyAccountKey,
  legacyAccountKey,
  wipeLegacyKey
} from "@/lib/legacy-v2/wallet";
import { openLegacyWebWords } from "@/lib/legacy-v2/web-words";

import { forgetMigrationWebWallet, getMigration, migrationWalletPassword } from "./flow";

/*
 * The wallet the v2 web app created in this browser, at the end of a migration on the web ("Your
 * account is up to date", done.tsx): its words came from the v2 web app, still encrypted by the v2
 * account's password (src/lib/legacy-v2/store.web.ts), and the password that read the v2 account
 * is kept meanwhile (flow.ts). One offer, one tap to move its money to the new account, only when
 * all of these hold:
 *
 * - the v2 account pays its bitcoin to an on-chain wallet that may be the v2 app's
 *   (LegacyAccount's `depositWallet`), its public key known;
 * - the browser's words are that very wallet's (a deposit wallet without a type may be a wallet of
 *   the merchant's own: never moved on that alone);
 * - it holds enough to cover a transfer's fees, by the v2 server's index (`xpub-balance`): less
 *   can never move. A balance not proven (the index down, its scan cut short) is no proof of an
 *   empty wallet: offered without an amount;
 * - the open account has a wallet of its own to receive it (a card holder's has none).
 *
 * When the password kept does not open the words (encrypted with the password of their creation,
 * changed since), the offer asks for that one. Anything else: no offer, the migration's end says
 * what it said before (words-needed.ts), and the browser's wallet and the password are forgotten.
 */

/** What the end of the migration offers of the browser's wallet. Amounts exact, in sats. */
export type WebWalletOffer =
  | { status: "none" }
  | {
      status: "offer";
      /** What it holds (confirmed and on their way); null when not proven. */
      sats: bigint | null;
      /** Whether the password kept opens its words: one tap; otherwise the panel asks for it. */
      passwordKept: boolean;
    };

/** What opening the browser's wallet with a password gave (openMigrationWebWallet). */
export type WebWalletOpening =
  /** The words of the v2 account's deposit wallet: the caller's to forget once used. */
  | { status: "words"; words: string[] }
  /** The password does not open them. */
  | { status: "refused" }
  /** Words of another wallet than the v2 account's deposit wallet. */
  | { status: "mismatch" }
  /** Nothing to open (forgotten, no deposit wallet), or no words once opened. */
  | { status: "unreadable" };

/** The public key of the v2 account's deposit wallet, when the migration read it. */
function depositKey(): string | null {
  return getMigration()?.account?.depositWallet?.key ?? null;
}

/**
 * The browser's wallet opened with `password`: its words only when they are the v2 account's
 * deposit wallet's (see above). Never rejects; keys derived are wiped before it returns.
 */
export async function openMigrationWebWallet(password: string): Promise<WebWalletOpening> {
  const stored = legacyWebWallet();
  const key = depositKey();
  if (stored === null || key === null) return { status: "unreadable" };
  const read = await openLegacyWebWords(stored, password);
  if (read.status !== "words") return read;
  let account: Awaited<ReturnType<typeof legacyAccountKey>> | null = null;
  try {
    account = await legacyAccountKey(read.words);
    if (isLegacyAccountKey(account, key)) return { status: "words", words: read.words };
    read.words.fill("");
    return { status: "mismatch" };
  } catch (error) {
    logFailure("Opening the v2 web app's wallet failed", error);
    read.words.fill("");
    return { status: "unreadable" };
  } finally {
    if (account) wipeLegacyKey(account);
  }
}

/**
 * The offer of the browser's wallet for the migration under way (see above), once: the balance
 * and the words read together. `none` forgets the browser's wallet and the password. Never rejects.
 */
export async function webWalletOffer(options: LegacyServerOptions = {}): Promise<WebWalletOffer> {
  const key = depositKey();
  const password = migrationWalletPassword();
  if (legacyWebWallet() === null || key === null || password === null || !hasMainWallet()) {
    forgetMigrationWebWallet();
    return { status: "none" };
  }
  const [balance, opened] = await Promise.all([
    depositBalance(key, options),
    openMigrationWebWallet(password)
  ]);
  if (opened.status === "words") opened.words.fill("");
  if (balance === "empty" || opened.status === "mismatch" || opened.status === "unreadable") {
    forgetMigrationWebWallet();
    return { status: "none" };
  }
  return { status: "offer", sats: balance, passwordKept: opened.status === "words" };
}

/**
 * What the deposit wallet holds by the v2 server's index (confirmed and on their way): `empty`
 * when proven too little to ever move (couldCoverLeastFees), null when not proven.
 */
async function depositBalance(
  key: string,
  options: LegacyServerOptions
): Promise<bigint | null | "empty"> {
  try {
    const balance = await fetchLegacyWalletBalance(key, options);
    const total = balance.confirmedSats + balance.unconfirmedSats;
    if (!balance.complete) return null;
    return couldCoverLeastFees(total) ? total : "empty";
  } catch (error) {
    logFailure("Reading the v2 wallet's balance failed", error);
    return null;
  }
}
