import {
  LEGACY_V2_RELAY_PROBE_PATH,
  LEGACY_V2_RELAY_PROBE_TIMEOUT_MS,
  LEGACY_V2_WEB_ORIGINS
} from "@/config/legacy-v2";
import { logFailure } from "@/lib/log/log";
import { secureRandomBytes } from "@/lib/random";

import type { LegacyRole, LegacyAccountCopy, LegacyTokens } from "./data";
import {
  LEGACY_HANDOFF_PREFIX,
  LEGACY_TILL_KEY,
  NewerLegacyTillError,
  legacyHandoffFetchUrl,
  legacyHandoffPendingText,
  legacyTillText,
  legacyWalletHandoffFetchUrl,
  newLegacyHandoffNonce,
  newLegacyWalletHandoffKey,
  openLegacyWalletSeal,
  parseLegacyHandoff,
  parseLegacyHandoffPending,
  parseLegacyHandoffRequest,
  parseLegacyTill,
  type LegacyHandoff,
  type LegacyHandoffPending,
  type LegacyMigrationRequest,
  type LegacyWalletHandoff,
  type LegacyWebApp
} from "./handoff";

export type { LegacyMigrationRequest } from "./handoff";

/*
 * Same API as store.ts, in the browser. The v2 web app's storage belongs to its own domain, which
 * no other site reads: what it kept comes as a hand-off instead (handoff.ts), when the v2 web apps
 * (`app.` and `dashboard.swiss-bitcoin-pay.ch`) send their users
 * here: their request sends the browser back to fetch it, with a nonce this tab
 * keeps (handoff.ts). Taken once, as the page loads (captureLegacyHandoff, before Expo Router reads
 * the URL), its fragment removed from the address bar at once. A till's is kept in this browser
 * (its screen waits for the owner's invitation), an owner's in memory only, its session's token
 * with it. Without a hand-off, nothing: "Migrate from Swiss Bitcoin Pay" on the welcome screen
 * asks the password.
 *
 * That button first asks the v2 web app of `app.` for the wallet it created in this browser
 * (askLegacyWallet, handoff.ts's version 2), when it answers such requests (its image,
 * LEGACY_V2_RELAY_PROBE_PATH): the value comes back sealed for this tab's key, is opened at once, and
 * stays in memory only, still encrypted by the v2 account's password (legacyWebWallet); the key is
 * forgotten. The welcome screen then leads to the migration (takeLegacyMigrationRequest), whose
 * password opens it at the end (src/features/migration/web-wallet.ts). A reload forgets it. The
 * tab's request also keeps whether its owner holds cards ("Both", src/app/migration/choice.tsx):
 * the migration goes on with them.
 */

export type LegacyState = {
  role: LegacyRole;
  account: LegacyAccountCopy | null;
  tokens: LegacyTokens | null;
  hasWallet: boolean;
};

export type LegacyPrompt = { title: string; cancel: string };

export type LegacyWordsRead =
  { status: "read"; words: string[] } | { status: "absent" } | { status: "unreadable" };

/** An owner's hand-off of this page's load, in memory only; null when none or forgotten. */
let owner: LegacyHandoff | null = null;

/**
 * The v2 wallet's value the v2 web app handed over at this page's load (still encrypted by the v2
 * account's password), in memory only; null when none, or forgotten.
 */
let webWallet: string | null = null;

/**
 * What this page's load answers of "Migrate" (a wallet's request, answered or not), null when
 * none: the welcome screen leads to the migration then, once.
 */
let migrationAsked: LegacyMigrationRequest | null = null;

/**
 * The tab's request awaiting its hand-off (handoff.ts, step 2): its own storage, gone with the tab.
 * IRREVERSIBLE: the key's name (a tab may wait across an update of the web app).
 */
export const LEGACY_HANDOFF_PENDING_KEY = "legacy-v2-handoff-request";

/**
 * What the URL this page was opened with says of the v2 web apps, before Expo Router reads it
 * (handoff-capture.web.ts), once. Its fragment leaves the address bar first, whatever it is (a
 * token must not stay in sight, nor be read again at a reload). A request (step 1) sends the tab to
 * fetch the hand-off; a hand-off (step 3) is taken with the nonce the tab waits for only, of the
 * version its request asked for (a wallet's request: version 2). A till's replaces any kept
 * before; an owner's forgets it (the last hand-off is the browser's). A wallet's request this load
 * does not answer (the v2 web app could not, the browser came back another way) counts as answered
 * without a wallet: one tap of "Migrate", one round trip. Never throws.
 */
export function captureLegacyHandoff(): void {
  let request: LegacyWebApp | null;
  let found: ReturnType<typeof parseLegacyHandoff>;
  let pending: LegacyHandoffPending | null = null;
  try {
    const { hash, pathname, search } = window.location;
    request = parseLegacyHandoffRequest(hash);
    const answered = !request && hash.startsWith(LEGACY_HANDOFF_PREFIX);
    pending = request ? null : pendingRequest();
    found = answered ? parseLegacyHandoff(hash, pending?.nonce ?? null) : null;
    // An answer of another version than its request asked for is none of its.
    if (
      found &&
      !("refused" in found) &&
      "wallet" in found !== (pending?.walletKey !== undefined)
    ) {
      found = { refused: "version" };
    }
    // Spent by the hand-off it awaited only: another link opened in this tab meanwhile (the owner
    // writing down the v2 wallet's words) leaves it for the real one. A wallet's request is spent
    // by any load without an answer (see above).
    if ((found && !("refused" in found)) || (!answered && pending?.walletKey)) {
      forgetPendingNonce();
    }
    if (!request && !answered) {
      if (pending?.walletKey) takeWallet({ wallet: null }, pending);
      return;
    }
    window.history.replaceState(window.history.state, "", `${pathname}${search}`);
  } catch (error) {
    logFailure("Reading the hand-off of a v2 web app failed", error);
    return;
  }
  if (request) {
    fetchHandoff(request);
    return;
  }
  if (!found) return;
  if ("refused" in found) {
    // The reason only (the code's own words), never a value of the hand-off.
    logFailure(`The hand-off of a v2 web app was refused: ${found.refused}`);
    return;
  }
  if ("wallet" in found) {
    if (pending) takeWallet(found, pending);
    return;
  }
  if (found.role === "owner") {
    owner = found;
    removeTill();
    return;
  }
  owner = null;
  try {
    // A newer app's (staging's rollbacks) is never written over.
    if (readTill() !== "newer")
      localStorage.setItem(LEGACY_TILL_KEY, legacyTillText(found.account));
  } catch (error) {
    logFailure("Keeping the hand-off of a v2 till failed", error);
  }
}

/**
 * The v2 wallet's hand-off, answering this tab's request (`pending`): its value opened and kept in
 * memory (webWallet), the request's secret key wiped, and the migration asked for, with the cards
 * its owner holds when the request said so.
 */
function takeWallet(found: LegacyWalletHandoff, pending: LegacyHandoffPending): void {
  const key = pending.walletKey;
  try {
    webWallet = found.wallet && key ? openLegacyWalletSeal(found.wallet, key, pending.nonce) : null;
    if (found.wallet && webWallet === null) logFailure("The v2 wallet's hand-off did not open");
  } finally {
    key?.fill(0);
  }
  migrationAsked = { cards: pending.cards === true };
}

/**
 * Step 2: keeps a new nonce in the tab, then sends it to the v2 web app `app` for the hand-off.
 * Without the tab's storage (blocked), nothing: the hand-off could not be taken, the welcome screen
 * shows ("Migrate from Swiss Bitcoin Pay" asks the password).
 */
function fetchHandoff(app: LegacyWebApp): void {
  let nonce: string;
  try {
    nonce = newLegacyHandoffNonce(secureRandomBytes);
    window.sessionStorage.setItem(
      LEGACY_HANDOFF_PENDING_KEY,
      legacyHandoffPendingText({ nonce, at: Date.now() })
    );
  } catch (error) {
    logFailure("Asking a v2 web app for its hand-off failed", error);
    return;
  }
  // `replace`: going back does not ask again.
  window.location.replace(legacyHandoffFetchUrl(app, nonce));
}

/** The request the tab waits for, if still awaited; a request past its time is forgotten. */
function pendingRequest(): LegacyHandoffPending | null {
  try {
    const text = window.sessionStorage.getItem(LEGACY_HANDOFF_PENDING_KEY);
    const pending = parseLegacyHandoffPending(text, Date.now());
    if (!pending && text !== null) forgetPendingNonce();
    return pending;
  } catch (error) {
    logFailure("Reading the request of a v2 web app's hand-off failed", error);
    return null;
  }
}

/** Whether the web app runs installed: its window, or iOS's Home Screen web app. */
function runsStandalone(): boolean {
  try {
    if (window.matchMedia?.("(display-mode: standalone)").matches) return true;
    const navigator = window.navigator as (Navigator & { standalone?: boolean }) | undefined;
    return navigator?.standalone === true;
  } catch {
    // A browser without the media feature: not installed, as far as it says.
    return false;
  }
}

/**
 * Whether the v2 web app of `app.` answers the v2 wallet's request: its image
 * (LEGACY_V2_RELAY_PROBE_PATH) loads within `timeoutMs`. False when it does not (a v2 web app
 * without that page, offline, slow). Never rejects.
 */
export function probeLegacyRelay(
  timeoutMs: number = LEGACY_V2_RELAY_PROBE_TIMEOUT_MS
): Promise<boolean> {
  return new Promise((resolve) => {
    let image: HTMLImageElement | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = (present: boolean) => {
      clearTimeout(timer);
      if (image) {
        image.onload = null;
        image.onerror = null;
      }
      resolve(present);
    };
    try {
      image = new Image();
      const probe = image;
      timer = setTimeout(() => done(false), timeoutMs);
      probe.onload = () => done(probe.naturalWidth > 0);
      probe.onerror = () => done(false);
      probe.src = `${LEGACY_V2_WEB_ORIGINS.app}${LEGACY_V2_RELAY_PROBE_PATH}`;
    } catch (error) {
      logFailure("Looking for the v2 web app's relay failed", error);
      done(false);
    }
  });
}

/**
 * "A merchant account" and "Both" of the migration's choice (src/app/migration/choice.tsx): asks
 * the v2 web app of `app.` for the wallet it created in this browser (handoff.ts, version 2), a new
 * nonce and key pair kept in the tab with `request` (whether its owner holds cards), the browser
 * sent there. True when it leaves (the page unloads: the answer brings it back,
 * captureLegacyHandoff); false when the migration starts here at once, without it: an installed
 * web app (the answer would open in the browser, not in its window), a v2 web app that does not
 * answer such requests (`probe`), no tab storage. Never rejects.
 */
export async function askLegacyWallet(
  request: LegacyMigrationRequest = { cards: false },
  probe: () => Promise<boolean> = probeLegacyRelay
): Promise<boolean> {
  if (runsStandalone() || !(await probe())) return false;
  let url: string;
  let secretKey: Uint8Array | null = null;
  try {
    const nonce = newLegacyHandoffNonce(secureRandomBytes);
    const pair = newLegacyWalletHandoffKey(secureRandomBytes);
    secretKey = pair.secretKey;
    window.sessionStorage.setItem(
      LEGACY_HANDOFF_PENDING_KEY,
      legacyHandoffPendingText({
        nonce,
        at: Date.now(),
        walletKey: pair.secretKey,
        ...(request.cards ? { cards: true } : {})
      })
    );
    url = legacyWalletHandoffFetchUrl(pair.publicKey, nonce);
  } catch (error) {
    logFailure("Asking the v2 web app for its wallet failed", error);
    return false;
  } finally {
    // Kept in the tab's storage only, until the answer.
    secretKey?.fill(0);
  }
  // `replace`: going back does not ask again.
  window.location.replace(url);
  return true;
}

/**
 * The v2 wallet's value the v2 web app handed over at this page's load (still encrypted by the v2
 * account's password); null when none, or forgotten.
 */
export function legacyWebWallet(): string | null {
  return webWallet;
}

/** Forgets the v2 wallet's value handed over: the migration no longer needs it. */
export function forgetLegacyWebWallet(): void {
  webWallet = null;
}

/**
 * What this page's load answers of "Migrate" (askLegacyWallet): the request once, then null. The
 * welcome screen leads to the migration then, with the cards its owner holds.
 */
export function takeLegacyMigrationRequest(): LegacyMigrationRequest | null {
  const asked = migrationAsked;
  migrationAsked = null;
  return asked;
}

/** Forgets the tab's request: a hand-off is taken once. */
function forgetPendingNonce(): void {
  try {
    window.sessionStorage.removeItem(LEGACY_HANDOFF_PENDING_KEY);
  } catch (error) {
    logFailure("Forgetting the request of a v2 web app's hand-off failed", error);
  }
}

/** The till's hand-off kept in this browser; "newer" when a newer app's. */
function readTill(): { account: LegacyAccountCopy | null } | "newer" | undefined {
  try {
    return parseLegacyTill(localStorage.getItem(LEGACY_TILL_KEY));
  } catch (error) {
    if (error instanceof NewerLegacyTillError) return "newer";
    logFailure("Reading the hand-off of a v2 till failed", error);
    return undefined;
  }
}

function removeTill(): void {
  try {
    localStorage.removeItem(LEGACY_TILL_KEY);
  } catch (error) {
    logFailure("Forgetting the hand-off of a v2 till failed", error);
  }
}

export function readLegacyState(): Promise<LegacyState | null> {
  if (owner) return Promise.resolve({ ...owner, hasWallet: false });
  const till = readTill();
  if (!till || till === "newer") return Promise.resolve(null);
  return Promise.resolve({
    role: "employee",
    account: till.account,
    tokens: null,
    hasWallet: false
  });
}

export function hasLegacyWallet(): Promise<boolean> {
  return Promise.resolve(false);
}

export function readLegacyWords(_prompt: LegacyPrompt): Promise<LegacyWordsRead> {
  return Promise.resolve({ status: "absent" });
}

/** The browser holds no words of the v2 app: nothing to erase. */
export function forgetLegacyWords(): Promise<boolean> {
  return Promise.resolve(true);
}

/** Forgets the hand-off: the owner's in memory, the till's kept in this browser. */
export function forgetLegacySession(): Promise<void> {
  owner = null;
  removeTill();
  return Promise.resolve();
}
