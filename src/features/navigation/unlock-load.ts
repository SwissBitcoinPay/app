import { AppState } from "react-native";

import { getAccountWalletId, subscribeAccount } from "@/features/account/session";
import { logEvent } from "@/lib/log/log";
import { nostrWork } from "@/lib/nostr/work";
import { measureStalls } from "@/lib/stalls";

/*
 * What an unlock costs the device, told in the journal ("Contact support"): how long the app did
 * not answer just after it, and the Nostr signatures behind it. The only measure of a real phone's:
 * counts and durations, never a value of the account's.
 */

/** How long after an unlock its load is measured (ms): its reads and copies are over by then. */
export const UNLOCK_LOAD_MS = 20_000;

/** The journal takes no number of more than 3 digits (safeText of src/lib/log/entry.ts). */
function capped(count: number): number {
  return Math.min(999, Math.round(count));
}

/** The longest duration told whole, in seconds then milliseconds: 3 digits each. */
const MAX_TOLD_MS = 999_999;

/** Stops the measure under way, null without one. */
let stopMeasure: (() => void) | null = null;

/** Drops the measure under way: nothing goes to the journal. */
export function dropUnlockLoad(): void {
  stopMeasure?.();
  stopMeasure = null;
}

/**
 * The account opened just now: its load goes to the journal in UNLOCK_LOAD_MS, once (a later
 * unlock's measure takes its place). Nothing when the account closes before, nor when the app
 * leaves the front: its timers stand still there, which would read as a stall.
 */
export function noteUnlockLoad(): void {
  dropUnlockLoad();
  const before = nostrWork();
  const stopStalls = measureStalls(UNLOCK_LOAD_MS, (stalls) => {
    dropUnlockLoad();
    const work = nostrWork();
    const longestMs = Math.min(MAX_TOLD_MS, Math.round(stalls.longestMs));
    const seconds = Math.floor(longestMs / 1000);
    const milliseconds = longestMs % 1000;
    const stalled = capped(stalls.totalMs / 100);
    const checked = capped(work.checked - before.checked);
    const known = capped(work.known - before.known);
    const signed = capped(work.signed - before.signed);
    logEvent(
      `Unlock load: longest stall ${seconds} s ${milliseconds} ms, stalled ${stalled} tenths of a second, ${checked} signatures checked, ${known} known, ${signed} signed`
    );
  });
  const accounts = subscribeAccount(() => {
    if (getAccountWalletId() === null) dropUnlockLoad();
  });
  const states = AppState.addEventListener("change", (state) => {
    if (state === "background") dropUnlockLoad();
  });
  stopMeasure = () => {
    stopStalls();
    accounts();
    states.remove();
  };
}
