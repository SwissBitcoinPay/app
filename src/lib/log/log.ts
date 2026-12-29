import { isPasskeyDismissal } from "@/lib/breez/errors";

import { describeError, isBuild, safeText, type LogEntry, type LogLevel } from "./entry";
import { appendLogEntry, clearLogEntries, forgetLogEntries, readLogEntries } from "./journal";

/*
 * The app's journal ("Contact support" attaches it to the mail): the failures the app handles,
 * the errors nothing caught, its starts
 * and its comings to the foreground, on this device only (journal.ts). Technical events only
 * (entry.ts): never an amount, an address, an invoice, a key nor a link. Every
 * handled failure goes through logFailure (ESLint refuses `console` elsewhere in src/), as a
 * warning; a passkey prompt the user closed, or that closed on its timeout, as an info: nothing
 * failed, and support still sees the attempts. So is a failure the app expects (a write a retired
 * relay did not take: logOutage). Logging never throws: a journal that cannot be written loses its
 * entry, never the app's work.
 */

/** At most LOG_BURST entries of the same event, error and code per LOG_BURST_WINDOW_MS. */
export const LOG_BURST = 5;
export const LOG_BURST_WINDOW_MS = 10 * 60_000;

type Burst = { since: number; written: number; skipped: number; lastAt: number };

/*
 * A failure that repeats (offline, a relay down, read again every few seconds) would push the rest
 * out of the journal: past LOG_BURST in a window, its entries are counted, not written. The first
 * one written after says how many were left out (`skipped`); those not written yet show in the
 * copy for support (readLog's `leftOut`). Counted in memory: an app stopped forgets them.
 */
const bursts = new Map<string, Burst>();

/** Between two entries of an outage of one source that ended meanwhile (logOutage), at least. */
export const OUTAGE_ENTRY_GAP_MS = 60 * 60_000;

/*
 * A source that fails for hours while the work gets done without it (a relay down, a majority of
 * the others taking each write) would fill the journal within its bursts' bound: its failure is
 * written once per outage, then counted as those a burst leaves out (logOutage). By source, then by
 * entry (level, event, error and code): when it was last written, and whether the source worked
 * since. In memory only, like the bursts: a source (a relay's address) never goes to the journal.
 */
const outages = new Map<string, Map<string, { at: number; over: boolean }>>();

/** For an event text that is not plain words (entry.ts): never written as it is. */
const UNREADABLE_EVENT = "An event whose text was left out";

/** An entry's text and error, as the journal keeps them, and the key its repetitions share. */
function entryOf(level: LogLevel, event: string, error: unknown, messages: boolean) {
  const text = safeText(event, "code") ?? UNREADABLE_EVENT;
  const described = describeError(error, messages);
  const key = [level, text, described?.kind ?? "", described?.code ?? ""].join("\n");
  return { text, described, key };
}

function record(
  level: LogLevel,
  event: string,
  error: unknown,
  { build = null, messages = true }: { build?: string | null; messages?: boolean } = {}
): void {
  try {
    const { text, described, key } = entryOf(level, event, error, messages);
    const at = Date.now();
    const burst = bursts.get(key);
    let skipped = 0;
    if (!burst || at - burst.since >= LOG_BURST_WINDOW_MS || at < burst.since) {
      skipped = burst?.skipped ?? 0;
      bursts.set(key, { since: at, written: 1, skipped: 0, lastAt: at });
    } else if (burst.written < LOG_BURST) {
      // Left out by an outage only (logOutage): a burst leaves none out before its last entry.
      skipped = burst.skipped;
      burst.skipped = 0;
      burst.written += 1;
      burst.lastAt = at;
    } else {
      burst.skipped += 1;
      burst.lastAt = at;
      return;
    }
    appendLogEntry({ at, level, event: text, error: described, build, skipped });
  } catch (failure) {
    if (__DEV__) console.warn("Writing the app's journal failed", failure);
  }
}

/**
 * A failure the app handled: `event` says what failed, in the code's words ("Syncing the team's
 * channels failed"), `error` what went wrong. `withMessages` false: the error's kind and code
 * only, for an error that may repeat what someone typed. A warning, but for a dismissed passkey
 * prompt (isPasskeyDismissal: `error` itself, never its causes), an info. In development, on the
 * console too.
 */
export function logFailure(event: string, error?: unknown, withMessages = true): void {
  recordFailure(failureLevel(error), event, error, withMessages);
}

function recordFailure(level: LogLevel, event: string, error: unknown, messages: boolean): void {
  if (__DEV__) {
    if (error === undefined) console.warn(event);
    else console.warn(event, error);
  }
  record(level, event, error, { messages });
}

/**
 * logFailure, for a failure of `source` (a relay's address, never written). `harmless`: what it
 * was part of succeeded without it. It is then written only when `source` has no entry of the same
 * event, error and code, or worked since the last one (logWorking), OUTAGE_ENTRY_GAP_MS ago or
 * more; else counted, as what a burst leaves out. Not harmless, it is written each time.
 * `expected`: the app expects `source` to fail, there is nothing to look into: always an info.
 */
export function logOutage(
  source: string,
  event: string,
  error: unknown,
  harmless: boolean,
  expected = false
): void {
  const level = expected ? "info" : failureLevel(error);
  try {
    const { key } = entryOf(level, event, error, true);
    const at = Date.now();
    const entries = outages.get(source) ?? new Map<string, { at: number; over: boolean }>();
    const last = entries.get(key);
    const ongoing =
      last !== undefined && !(last.over && (at - last.at >= OUTAGE_ENTRY_GAP_MS || at < last.at));
    const burst = bursts.get(key);
    if (harmless && ongoing && burst) {
      burst.skipped += 1;
      burst.lastAt = at;
      return;
    }
    outages.set(source, entries.set(key, { at, over: false }));
  } catch (failure) {
    if (__DEV__) console.warn("Counting a failure of the app's journal failed", failure);
  }
  recordFailure(level, event, error, true);
}

/** `source` works: its next failure may be another outage (logOutage). */
export function logWorking(source: string): void {
  for (const last of outages.get(source)?.values() ?? []) last.over = true;
}

/** logFailure's level. Never throws: `instanceof` does for a revoked proxy. */
function failureLevel(error: unknown): LogLevel {
  try {
    return isPasskeyDismissal(error) ? "info" : "warning";
  } catch {
    return "warning";
  }
}

/** Something that happened ("App in the foreground"). */
export function logEvent(event: string): void {
  record("info", event, undefined);
}

/** An error nothing caught (crashes.ts). */
export function logUncaught(event: string, error: unknown): void {
  record("error", event, error);
}

/** "App started", with its build (lifecycle.ts). */
export function logStart(build: string): void {
  record("info", "App started", undefined, { build: isBuild(build) ? build : null });
}

/**
 * What bursts and outages left out and no entry said yet: the level, event and error, how many,
 * until when.
 */
export type LeftOut = Pick<LogEntry, "level" | "event"> & {
  kind: string | null;
  code: string | null;
  count: number;
  lastAt: number;
};

/** The journal, oldest first, and what bursts and outages left out that no entry said yet. */
export function readLog(): { entries: LogEntry[]; leftOut: LeftOut[] } {
  const leftOut: LeftOut[] = [];
  for (const [key, burst] of bursts) {
    if (burst.skipped === 0) continue;
    const [level, event, kind, code] = key.split("\n") as [LogLevel, string, string, string];
    leftOut.push({
      level,
      event,
      kind: kind || null,
      code: code || null,
      count: burst.skipped,
      lastAt: burst.lastAt
    });
  }
  let entries: LogEntry[] = [];
  try {
    entries = readLogEntries();
  } catch (error) {
    if (__DEV__) console.warn("Reading the app's journal failed", error);
  }
  return { entries, leftOut };
}

/** Removes the journal ("Log out", device-wipe.ts). Throws when its file was not removed. */
export function clearLog(): void {
  bursts.clear();
  outages.clear();
  clearLogEntries();
}

/**
 * Tests: as when the app starts again, the journal read again from its file, no burst nor outage
 * going.
 */
export function resetLog(): void {
  bursts.clear();
  outages.clear();
  forgetLogEntries();
}
