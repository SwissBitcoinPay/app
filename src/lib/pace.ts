import { subscribeActivity } from "./activity";

/*
 * The app's long synchronous work (what a read of the relays gave, decrypted and checked event
 * after event), cut in slices so that the screen answers between two of them: one scheduler for the
 * whole app. A slice is all the paced work of one macrotask, whichever loops it belongs to; past
 * SLICE_MS each loop waits its turn, one per macrotask, in order of arrival. Nothing waits while a
 * slice is not used up: a short list is read as if it were not paced.
 *
 * Between macrotasks with setTimeout: setImmediate is a microtask in React Native, which does not
 * let the screen go first. Never for what takes a payment: it would wait behind the reads.
 */

/** The longest a slice lasts, but for the item it is on (ms). */
export const SLICE_MS = 8;
/** The user touched the screen within this long: what follows the touch goes first (ms). */
export const TOUCH_HOLD_MS = 150;
/** How long the next slice then waits before it looks again (ms). */
const HOLD_STEP_MS = 50;
/** The longest it waits so in a row (ms): the reads go on while the user keeps touching. */
export const MAX_HOLD_MS = 1_000;

/** A paced loop stopped because what it read is no longer valid (pacedEach's `alive`). */
export class PacedLoopStopped extends Error {
  constructor() {
    super("The paced loop was stopped");
    this.name = "PacedLoopStopped";
  }
}

// Not idleMs: it counts a hold of the app's own (holdActivity) as a touch.
let touchedAt = -Infinity;
subscribeActivity(() => {
  touchedAt = performance.now();
});

/** How long the paced work of this macrotask took so far (ms). */
let spentMs = 0;
/** Whether the end of this macrotask, when the count starts again, is awaited. */
let counting = false;
const waiting: (() => void)[] = [];
let scheduled = false;
/** Since when the next slice waits for the user's touches, null when it does not. */
let heldSince: number | null = null;

/** Counts `ms` more in this macrotask's slice; work too short to measure sets no timer. */
function spend(ms: number): void {
  if (ms <= 0) return;
  spentMs += ms;
  if (counting) return;
  counting = true;
  setTimeout(() => {
    spentMs = 0;
    counting = false;
  }, 0);
}

function schedule(delayMs: number): void {
  scheduled = true;
  setTimeout(resumeNext, delayMs);
}

function resumeNext(): void {
  const now = performance.now();
  if (now - touchedAt < TOUCH_HOLD_MS && now - (heldSince ??= now) < MAX_HOLD_MS) {
    schedule(HOLD_STEP_MS);
    return;
  }
  heldSince = null;
  scheduled = false;
  spentMs = 0;
  waiting.shift()?.();
  if (waiting.length > 0) schedule(0);
}

function nextTurn(): Promise<void> {
  return new Promise((resume) => {
    waiting.push(resume);
    if (!scheduled) schedule(0);
  });
}

/** Lets what waits go on, and forgets the turn scheduled (tests: a fake clock's never comes). */
export function resetPace(): void {
  touchedAt = -Infinity;
  spentMs = 0;
  counting = false;
  scheduled = false;
  heldSince = null;
  for (const resume of waiting.splice(0)) resume();
}

/**
 * Calls `visit` with each of `items`, in slices (see above). `alive` tells whether the read is still
 * valid (the account's keys not wiped, the caller not gone): asked first, then after each wait;
 * false, the loop throws PacedLoopStopped, so that a list cut short never passes for a whole one.
 */
export async function pacedEach<T>(
  items: Iterable<T>,
  visit: (item: T) => void,
  alive: () => boolean = () => true
): Promise<void> {
  if (!alive()) throw new PacedLoopStopped();
  for (const item of items) {
    if (spentMs >= SLICE_MS) {
      await nextTurn();
      if (!alive()) throw new PacedLoopStopped();
    }
    const at = performance.now();
    visit(item);
    spend(performance.now() - at);
  }
}

/** What `read` gives, or `unread` when one of its paced loops was stopped. */
export async function unlessStopped<T, U>(read: () => Promise<T>, unread: U): Promise<T | U> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof PacedLoopStopped) return unread;
    throw error;
  }
}

/**
 * A reader of many items, one at a time: what gives the same result whether they are taken at once
 * (readAll) or in slices (readPaced).
 */
export type Reader<Item, Result> = {
  items: Iterable<Item>;
  take: (item: Item) => void;
  /** What the items taken give, once all are. */
  result: () => Result;
};

export function readAll<Item, Result>({ items, take, result }: Reader<Item, Result>): Result {
  for (const item of items) take(item);
  return result();
}

/** readAll in slices (pacedEach): throws PacedLoopStopped, never part of the result. */
export async function readPaced<Item, Result>(
  { items, take, result }: Reader<Item, Result>,
  alive?: () => boolean
): Promise<Result> {
  await pacedEach(items, take, alive);
  return result();
}

/** What each relay sent, one event at a time, with its relay (the items of a Reader). */
export function* eachAnswer(
  answers: ReadonlyMap<string, readonly unknown[]>
): Generator<readonly [relay: string, value: unknown]> {
  for (const [relay, events] of answers) for (const value of events) yield [relay, value];
}
