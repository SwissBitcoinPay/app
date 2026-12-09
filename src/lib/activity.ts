/**
 * The user's last activity on this device: a touch, a key, the pointer moving, a field typed in
 * (ActivityDetector, TextField). The unlocked app goes back to till mode after a while without any
 * (src/features/navigation/auto-lock.tsx). In memory only.
 *
 * The time since is read on two clocks, and the longer counts: the wall clock (`Date`) runs while
 * the device sleeps, where the monotonic one (`performance.now()`, a steady clock in React Native)
 * may stand still; the monotonic one keeps running when the wall clock is set back (by hand, or by
 * the network's time), where the wall clock would count less time, or none.
 *
 * While the user waits on the app without touching it (holdActivity: a payment's passkey prompt,
 * the payment being sent), no time counts. Work of the app's own the user does not wait on (the
 * replacement of the relays sattle.me retired) holds it too, but within a bound read on the same
 * two clocks, never on a timer (timers stand still while the app is suspended), and neither its
 * start nor its end is an activity: once over, the time counts from the user's last activity.
 */

type Instant = { wall: number; monotonic: number };

function now(): Instant {
  return { wall: Date.now(), monotonic: performance.now() };
}

/** Milliseconds from `since` to `at`: the longer of the two clocks' counts, never negative. */
function elapsed(since: Instant, at: Instant): number {
  return Math.max(0, at.wall - since.wall, at.monotonic - since.monotonic);
}

let last: Instant = now();

/** A hold not released yet (holdActivity): from when, and for how long at most. */
type Hold = { since: Instant; maxMs: number };
const holds = new Set<Hold>();

const listeners = new Set<() => void>();
const holdListeners = new Set<() => void>();

/** Notes an activity now, and tells the listeners (subscribeActivity). */
export function reportActivity(): void {
  last = now();
  for (const listener of listeners) listener();
}

function holdsChanged(): void {
  for (const listener of holdListeners) listener();
}

/** How a hold counts (holdActivity). */
export type HoldOptions = {
  /** Its longest time, from its start on the two clocks: past it, it holds nothing any more. */
  maxMs?: number;
  /**
   * Whether the hold and its release are activities: yes when the user waits on the app (the
   * default), no for work of the app's own.
   */
  activity?: boolean;
};

/**
 * The user waits on the app (a system prompt it opened, a payment it sends), or the app on work
 * of its own (`activity` false): until the returned release, or `maxMs` after the start at the
 * latest, no time without activity counts. The hold and its release are activities unless
 * `activity` is false. Each start and release is told to the hold listeners (subscribeHolds).
 */
export function holdActivity({ maxMs = Infinity, activity = true }: HoldOptions = {}): () => void {
  const hold: Hold = { since: now(), maxMs };
  holds.add(hold);
  if (activity) reportActivity();
  holdsChanged();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds.delete(hold);
    if (activity) reportActivity();
    holdsChanged();
  };
}

/**
 * Milliseconds the holds still hold, on the two clocks: Infinity while one without a bound lasts,
 * 0 without any.
 */
export function heldForMs(): number {
  const at = now();
  let left = 0;
  for (const hold of holds) left = Math.max(left, hold.maxMs - elapsed(hold.since, at));
  return left;
}

/**
 * Milliseconds since the last activity: the longer of the two clocks' counts, never negative; 0
 * while held (holdActivity, within its bound).
 */
export function idleMs(): number {
  if (heldForMs() > 0) return 0;
  return elapsed(last, now());
}

/** Calls `listener` at each activity; returns the unsubscribe function. */
export function subscribeActivity(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Calls `listener` at each start and release of a hold (holdActivity): the time without activity
 * may change then without any activity. Returns the unsubscribe function.
 */
export function subscribeHolds(listener: () => void): () => void {
  holdListeners.add(listener);
  return () => {
    holdListeners.delete(listener);
  };
}
