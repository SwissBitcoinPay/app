/*
 * How long the JavaScript thread was blocked: while it is, nothing the user touches answers. Told
 * by a timer that comes late.
 */

const TICK_MS = 100;
/** A tick late by less is the timer's own jitter. */
const LATE_MS = 50;

export type Stalls = {
  /** The longest time the thread was blocked (ms). */
  longestMs: number;
  /** All of them together (ms). */
  totalMs: number;
};

/**
 * Measures the stalls of the next `durationMs`, handed to `done` then; returns the function that
 * stops before, telling nothing.
 */
export function measureStalls(durationMs: number, done: (stalls: Stalls) => void): () => void {
  const start = performance.now();
  let last = start;
  const stalls: Stalls = { longestMs: 0, totalMs: 0 };
  const timer = setInterval(() => {
    const at = performance.now();
    const late = at - last - TICK_MS;
    last = at;
    if (late >= LATE_MS) {
      stalls.longestMs = Math.max(stalls.longestMs, late);
      stalls.totalMs += late;
    }
    if (at - start < durationMs) return;
    clearInterval(timer);
    done(stalls);
  }, TICK_MS);
  return () => clearInterval(timer);
}
