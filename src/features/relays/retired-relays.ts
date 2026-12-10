import { useEffect } from "react";
import { AppState } from "react-native";

import { RETIRED_HOLD_MAX_MS } from "@/config/relays";
import {
  getAccountSettings,
  getAccountWalletId,
  subscribeAccount,
  whenAccountSynced
} from "@/features/account/session";
import {
  SettingsError,
  replaceAccountRetiredRelays,
  type SettingsErrorCode
} from "@/features/settings/account-settings";
import { TeamError } from "@/features/team/owner";
import { holdActivity } from "@/lib/activity";
import { logEvent, logFailure } from "@/lib/log/log";
import { updatedRelays } from "@/lib/relays/retired";

/*
 * What the account's list becomes by itself (updatedRelays, src/lib/relays/retired.ts): the
 * relays sattle.me retired replaced, and the default list of the versions before
 * (FORMER_DEFAULT_RELAYS) made DEFAULT_RELAYS. At each opening of the account on one of the
 * owner's devices, its list moves there, as "Nostr relays" moves it (replaceAccountRetiredRelays),
 * without a word to its owner (no notification, no screen). When it cannot be made now (a sale of
 * the point of sale or an integration's payment not final yet, the relays kept or those of the new
 * list slow or out of reach: the merchant's network down, or a relay not retired), it is tried
 * again RETIRED_RETRY_MS after the end of the try while the account stays open, at once when the
 * app comes back to the foreground (timers stand still in the background: useRetiredRelaysRetry),
 * and at its next opening otherwise: in a few steps if need be, until the list stays as it is. One
 * try at a time. An account never opened again keeps its list: its relays not retired still hold
 * what they held.
 *
 * Once its checks passed, a move holds the activity (src/lib/activity.ts): the auto-lock does not
 * close the account in the middle of it, which would start it over at the next opening. Until its
 * end, RETIRED_HOLD_MAX_MS after its start at the latest, read on the clocks (the app suspended
 * meanwhile, back to the front past it, it locks at once). Work of the app's own: neither the hold
 * nor its end is an activity, the time without any counts from the user's last, so that moves
 * failing at each try never keep the app unlocked.
 *
 * The journal "Contact support" sends tells where it stands, in the code's words only (never a
 * host nor a value of the account): the first move started and the move done during an opening of
 * the account (their dates give its length), what it waits for, and each failure with the message
 * of the step that failed (SettingsError, TeamError): each once per opening, so that a try each
 * minute never pushes the rest out of the journal.
 */

/** How long a move that could not be made waits before the next try, the account open. */
export const RETIRED_RETRY_MS = 60 * 1000;

/** The next try, while the account it is for stays open. */
let retry: ReturnType<typeof setTimeout> | null = null;
/** Whether the account's closing is watched (the next try then waits for the next opening). */
let watching = false;
/** Whether a try is under way: one at a time. */
let running = false;
/** Whether a try was asked while one ran (an opening of the account meanwhile). */
let askedAgain = false;
/** What the replacement wrote to the journal during this opening: each once (logOnce). */
const logged = new Set<string>();

/** Writes `write` to the journal once per opening of the account under `key`. */
function logOnce(key: string, write: () => void): void {
  if (logged.has(key)) return;
  logged.add(key);
  write();
}

function stopRetry(): void {
  if (retry !== null) clearTimeout(retry);
  retry = null;
}

/** At each closing of the account: what is kept per opening starts over. */
function watchClosing(): void {
  if (watching) return;
  watching = true;
  subscribeAccount(() => {
    if (getAccountWalletId() !== null) return;
    stopRetry();
    logged.clear();
  });
}

/** What a move refused while a sale or an integration's payment is not final yet waits for. */
const WAITS: Partial<Record<SettingsErrorCode, string>> = {
  salesInProgress: "Updating the account's relays waits for a sale not final yet",
  integrationsPending:
    "Updating the account's relays waits for an integration's payment not final yet"
};

/** The journal's event of a move refused while it waits (WAITS), null for any other error. */
function waitOf(error: unknown): string | null {
  return error instanceof SettingsError ? (WAITS[error.code] ?? null) : null;
}

/**
 * Errors after which a new try during the same opening cannot do better: the account closed (its
 * next opening tries), or a backup of a newer format on the relays (never published over).
 */
function isFinalForNow(error: unknown): boolean {
  return (
    (error instanceof SettingsError &&
      (error.code === "noAccount" || error.code === "newerBackup")) ||
    (error instanceof TeamError && error.code === "noAccount")
  );
}

/**
 * Moves the open account's list to what it becomes by itself (updatedRelays), now (the account
 * synced first), in the background;
 * when it cannot, tries again later (RETIRED_RETRY_MS) while the same account stays open. At each
 * opening of the account (useTeamChannelsSync). While a try runs, none starts: one asked meanwhile
 * starts once it ends, unless a try is due later anyway. Never rejects.
 */
export async function replaceRetiredRelaysInBackground(): Promise<void> {
  if (running) {
    askedAgain = true;
    return;
  }
  running = true;
  try {
    await tryReplacing();
  } finally {
    running = false;
  }
  if (askedAgain) {
    askedAgain = false;
    if (retry === null) void replaceRetiredRelaysInBackground();
  }
}

/**
 * Back in the foreground, the account open: the try due later (RETIRED_RETRY_MS) is made now, its
 * timer having stood still meanwhile. Nothing when none is due (nothing to replace, a try under
 * way, the account closed).
 */
export function retryRetiredRelaysNow(): void {
  if (retry === null || getAccountWalletId() === null) return;
  stopRetry();
  void replaceRetiredRelaysInBackground();
}

/**
 * The owner's device: each return of the app to the foreground makes the try due later now
 * (retryRetiredRelaysNow).
 */
export function useRetiredRelaysRetry(): void {
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") retryRetiredRelaysNow();
    });
    return () => subscription.remove();
  }, []);
}

async function tryReplacing(): Promise<void> {
  stopRetry();
  const walletId = getAccountWalletId();
  if (!walletId) return;
  watchClosing();
  // Nothing to do, nothing written to the journal, for a list that stays as it is (no retired
  // relay, not FORMER_DEFAULT_RELAYS exactly: updatedRelays) or an account whose sign-up is not
  // done.
  await whenAccountSynced();
  const settings = getAccountSettings();
  if (
    getAccountWalletId() !== walletId ||
    settings?.signUp !== "done" ||
    !updatedRelays(settings.relays)
  ) {
    return;
  }
  let started = false;
  let release: () => void = () => undefined;
  try {
    await replaceAccountRetiredRelays(() => {
      started = true;
      logOnce("started", () => logEvent("Updating the account's relays started"));
      release = holdActivity({ maxMs: RETIRED_HOLD_MAX_MS, activity: false });
    });
    if (started) logEvent("Updating the account's relays done");
  } catch (error) {
    // Locked meanwhile: the next opening tries again, nothing failed.
    if (getAccountWalletId() !== walletId) return;
    // A sale or an integration's payment not final yet is no failure: the move waits for it.
    // Anything else goes to the journal as a failure, in the code's own words only (never a value
    // of the account). Each once per opening, by its step.
    const wait = waitOf(error);
    if (wait !== null) logOnce(wait, () => logEvent(wait));
    else {
      const step = error instanceof Error ? `${error.name}:${error.message}` : String(error);
      logOnce(`failed:${step}`, () => logFailure("Updating the account's relays failed", error));
    }
    if (isFinalForNow(error)) return;
    stopRetry();
    retry = setTimeout(() => {
      retry = null;
      if (getAccountWalletId() === walletId) void replaceRetiredRelaysInBackground();
    }, RETIRED_RETRY_MS);
  } finally {
    release();
  }
}
