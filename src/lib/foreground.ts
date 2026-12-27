import { AppState, type AppStateStatus } from "react-native";

import { SHORT_TRIP_MS, ownUiShowing } from "./system-ui";

/*
 * The app leaving the front, and coming back to it, for what follows the relays. On Android,
 * the passkey's prompt or a card held to the phone puts the app in the background an instant
 * (system-ui.ts): such a trip of its own is no departure, unless it lasts SHORT_TRIP_MS. Neither is
 * "inactive" alone (iOS: a system prompt, the control center): the app ran all along.
 */

const leaving = new Set<() => void>();
const returning = new Set<() => void>();

/** The app left the front for good, and has not come back since. */
let away = false;
/** Since when a trip of the app's own lasts (Date.now()), null without one. */
let tripSince: number | null = null;
let tripTimer: ReturnType<typeof setTimeout> | undefined;
let following: { remove: () => void } | null = null;

function endTrip(): void {
  clearTimeout(tripTimer);
  tripSince = null;
}

function leave(): void {
  endTrip();
  away = true;
  for (const listener of [...leaving]) listener();
}

function changed(state: AppStateStatus): void {
  if (state === "background") {
    if (!ownUiShowing()) {
      leave();
    } else if (!away && tripSince === null) {
      tripSince = Date.now();
      tripTimer = setTimeout(leave, SHORT_TRIP_MS);
    }
    return;
  }
  if (state !== "active") return;
  // The timer may have stood still in the background.
  if (tripSince !== null && Date.now() - tripSince >= SHORT_TRIP_MS) leave();
  endTrip();
  if (!away) return;
  away = false;
  for (const listener of [...returning]) listener();
}

/** Follows the app's state while someone listens. */
function follow(listeners: Set<() => void>, listener: () => void): () => void {
  // Its own entry: the same function given twice is called twice.
  const entry = () => listener();
  listeners.add(entry);
  if (following === null) {
    away = AppState.currentState === "background" && !ownUiShowing();
    following = AppState.addEventListener("change", changed);
  }
  return () => {
    listeners.delete(entry);
    if (leaving.size + returning.size > 0) return;
    following?.remove();
    following = null;
    endTrip();
  };
}

/** Calls `listener` each time the app leaves the front; returns the unsubscribe function. */
export function onLeaveFront(listener: () => void): () => void {
  return follow(leaving, listener);
}

/**
 * Calls `listener` each time the app is back in front after it left (onLeaveFront, told first);
 * returns the unsubscribe function.
 */
export function onReturnToFront(listener: () => void): () => void {
  return follow(returning, listener);
}
