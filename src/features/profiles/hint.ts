import { useEffect, useState, useSyncExternalStore } from "react";

import { logFailure } from "@/lib/log/log";

import type { HintState, StoredHint } from "./hint-format";
import { loadHint, saveHint } from "./hint-store";
import { sameLine, useProfileList, type ProfileList } from "./lines";

/*
 * "Your cards are here": where a device that holds cards now finds them (the profiles' list, opened
 * from "Settings" on a phone, from the side bar's block on a computer), told once. Its bubble shows
 * once, for a while, as soon as the navigation is calm; a dot then stays on the way to the list
 * until the list first opens (ProfilesPanel), whatever opened it. A device whose cards are known
 * and that has none to find never sees it, even once a card is added. `undefined` until read from
 * the store; a read that failed counts as "done": no hint rather than one shown again.
 */

let state: HintState | null | undefined = undefined;
/** The bubble showed in this run: its dot comes in with it, rather than being there already. */
let shownInRun = false;
let reading: Promise<StoredHint> | null = null;
let saving: Promise<void> = Promise.resolve();
/** Bumped by resetProfilesHint: what a read or a save of before finds no longer applies. */
let generation = 0;
const listeners = new Set<() => void>();
/** A navigation shows the bubble now (useProfilesHint): what would show beside it waits. */
let bubbleShown = false;
const bubbleListeners = new Set<() => void>();

function setBubbleShown(shown: boolean): void {
  if (bubbleShown === shown) return;
  bubbleShown = shown;
  for (const listener of bubbleListeners) listener();
}

function subscribeBubble(listener: () => void): () => void {
  bubbleListeners.add(listener);
  return () => {
    bubbleListeners.delete(listener);
  };
}

const bubbleNow = () => bubbleShown;

/**
 * Whether the bubble shows now, in any navigation: the feature previews come in once it is gone
 * (src/features/feature-previews/PreviewHost.tsx).
 */
export function useHintBubbleShown(): boolean {
  return useSyncExternalStore(subscribeBubble, bubbleNow, bubbleNow);
}

function set(next: HintState | null | undefined): void {
  state = next;
  for (const listener of listeners) listener();
}

/** Reads the store once. */
function read(): Promise<StoredHint> {
  const run = generation;
  reading ??= loadHint()
    .catch((error: unknown): StoredHint => {
      logFailure("Reading the profiles' hint failed", error);
      return "foreign";
    })
    .then((stored) => {
      // Changed before the read finished: that state stays.
      if (run === generation && state === undefined) set(stored === "foreign" ? "done" : stored);
      return stored;
    });
  return reading;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const now = () => state;

/** The hint's state on this device (null: never shown; undefined: not read yet). */
export function useProfilesHintState(): HintState | null | undefined {
  const value = useSyncExternalStore(subscribe, now, now);
  useEffect(() => {
    void read();
  }, []);
  return value;
}

/**
 * Its dot: shown since the bubble showed, until the profiles' list opens. `pop`: the bubble showed
 * in this run, the dot comes in after it (and leaves fading).
 */
export function useHintDot(): { shown: boolean; pop: boolean } {
  const shown = useProfilesHintState() === "shown";
  return { shown, pop: shownInRun };
}

/**
 * The hint moves on to `next` ("done" is final), saved once the store was read, never over a
 * record this app cannot read. A failed save is logged.
 */
function advance(next: HintState): void {
  if (state === "done" || state === next) return;
  if (next === "shown") shownInRun = true;
  set(next);
  const run = generation;
  saving = saving
    .then(async () => {
      const stored = await read();
      if (run !== generation || stored === "foreign" || stored === "done") return;
      await saveHint(next);
    })
    .catch((error: unknown) => {
      logFailure("Saving the profiles' hint failed", error);
    });
}

/** The profiles' list opened: no hint any more, on this device. */
export function markProfilesHintDone(): void {
  advance("done");
}

/**
 * Whether the device has cards to find in the profiles' list: one at least besides the profile
 * shown (a card holder's only card shows already). Undefined while that is not known: the list not
 * read, the account's cards not known yet (their summary is written once the account opened:
 * card-summary.ts), or the profiles a newer app's.
 */
export function hintEligibility(list: ProfileList | undefined): boolean | undefined {
  if (!list || list.frozen || !list.cardsKnown) return undefined;
  const active = list.active;
  return list.lines.some(
    (line) => line.kind === "card" && !(active !== null && sameLine(active.line, line.line))
  );
}

/** How long the bubble stays. */
export const HINT_BUBBLE_MS = 8000;

export type ProfilesHint = {
  /** The bubble "Your cards are here" shows. */
  bubble: boolean;
  /** The bubble pressed: it leaves. */
  dismiss: () => void;
};

/**
 * The hint of the navigation shown (one at a time: the dock, or the side bar's): its bubble once
 * the device is known to have cards to find and `allowed` (the navigation calm: nothing else over
 * it, no invoice, no panel open). It stays HINT_BUBBLE_MS, and leaves as soon as `allowed` ends or
 * the profiles' list opens. Shown, it is noted at once: never again on this device.
 */
export function useProfilesHint(allowed: boolean): ProfilesHint {
  const hint = useProfilesHintState();
  const eligible = hintEligibility(useProfileList());
  const [bubble, setBubble] = useState(false);
  // Adjusted while rendering: in and out with what allows it.
  if (!bubble && allowed && hint === null && eligible === true) setBubble(true);
  if (bubble && (!allowed || hint === "done")) setBubble(false);

  // Known to have no card to find: over for good, a card added later included.
  useEffect(() => {
    if (hint === null && eligible === false) markProfilesHintDone();
  }, [hint, eligible]);
  useEffect(() => {
    if (!bubble) return;
    advance("shown");
    setBubbleShown(true);
    const timer = setTimeout(() => setBubble(false), HINT_BUBBLE_MS);
    return () => {
      clearTimeout(timer);
      setBubbleShown(false);
    };
  }, [bubble]);

  return { bubble, dismiss: () => setBubble(false) };
}

/** As at the app's launch: read again from the store at the next use (tests, between them). */
export function resetProfilesHint(): void {
  generation += 1;
  shownInRun = false;
  reading = null;
  saving = Promise.resolve();
  set(undefined);
  setBubbleShown(false);
}
