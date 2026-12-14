import { logFailure } from "@/lib/log/log";

import { explorerRefusal } from "./esplora";

/*
 * The pace of many reads of an explorer, one after the other (the v2 wallet's addresses, hundreds
 * at a first transfer: src/features/migration/transfer.ts). A burst at once, then one read every
 * `spacingMs`. Refused (HTTP 429 or 503: explorerRefusal), every read waits a pause, the read
 * refused is made again after it, and the spacing doubles: refusals never fail a read, however
 * many. Any other failure (no network, a timeout) is tried again once, then rejects: a phone
 * offline knows it at once. What it waits for is told (`subscribe`): a screen shows the pause.
 * No UI; the clock is Date.now() and setTimeout (Jest's fake timers).
 */

export type PaceSettings = {
  /** Reads made at once, without waiting: the reserve, full at the start and after a quiet time. */
  burst: number;
  /** Past the burst, one read every this many ms (the reserve refills at this rate). */
  spacingMs: number;
  /** The spacing doubles at each refusal, up to this; never back down. */
  maxSpacingMs: number;
  /**
   * The pauses of refusals that do not say how long to wait, one after the other, the last one
   * again; back to the first after a read that succeeded.
   */
  cooldownsMs: readonly number[];
  /** The longest pause a refusal's `Retry-After` gets. */
  maxRetryAfterMs: number;
  /** After any other failure, the read is made again once after this. */
  retryMs: number;
};

/** A pause the explorer asked for: from when, until when (Date.now()). */
export type PacePause = { since: number; until: number };

/** The shortest pause of a `Retry-After`: one of 0 would ask again at once. */
const MIN_RETRY_AFTER_MS = 1_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Pace {
  private readonly settings: PaceSettings;
  /** Reads that may go now: whole, at most `burst`. */
  private tokens: number;
  /** When the reserve last gained a read (Date.now()): the next one comes `spacing` later. */
  private refilledAt: number;
  private spacing: number;
  /** The next cooldown taken (cooldownsMs). */
  private step = 0;
  private pause: PacePause | null = null;
  /** When the last pause was decided: refusals of reads sent before it are the same refusal. */
  private pausedAt: number | null = null;
  private pauseEnd: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<(pause: PacePause | null) => void>();

  constructor(settings: PaceSettings) {
    this.settings = settings;
    this.tokens = settings.burst;
    this.refilledAt = Date.now();
    this.spacing = settings.spacingMs;
  }

  /** The pause the reads wait for now; null while they go. */
  paused(): PacePause | null {
    return this.pause;
  }

  /** Calls `listener` at each pause and at its end (null); returns the unsubscribe function. */
  subscribe(listener: (pause: PacePause | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * `read`, at the pace: once its turn comes, and again after a refusal's pause, as long as the
   * explorer refuses. Rejects with another failure when the read made again once fails too.
   */
  async run<T>(read: () => Promise<T>): Promise<T> {
    let failed = false;
    for (;;) {
      await this.turn();
      const startedAt = Date.now();
      try {
        const value = await read();
        this.step = 0;
        return value;
      } catch (error) {
        const refusal = explorerRefusal(error);
        if (refusal) {
          this.refused(refusal.retryAfterMs, startedAt, error);
          continue;
        }
        if (failed) throw error;
        failed = true;
        await sleep(this.settings.retryMs);
      }
    }
  }

  /** Back to the start: the reserve full, the spacing and the cooldowns the first, no pause. */
  reset(): void {
    if (this.pauseEnd !== null) clearTimeout(this.pauseEnd);
    this.pauseEnd = null;
    this.tokens = this.settings.burst;
    this.refilledAt = Date.now();
    this.spacing = this.settings.spacingMs;
    this.step = 0;
    this.pause = null;
    this.pausedAt = null;
  }

  /** Waits for a read of the reserve: never during a pause. */
  private async turn(): Promise<void> {
    for (;;) {
      const now = Date.now();
      if (this.pause && now < this.pause.until) {
        await sleep(this.pause.until - now);
        continue;
      }
      this.refill(now);
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      await sleep(this.refilledAt + this.spacing - now);
    }
  }

  private refill(now: number): void {
    const gained = Math.floor((now - this.refilledAt) / this.spacing);
    if (gained <= 0) return;
    this.tokens = Math.min(this.settings.burst, this.tokens + gained);
    // Full, it gains nothing more: the next read comes `spacing` after the next one taken.
    this.refilledAt =
      this.tokens >= this.settings.burst ? now : this.refilledAt + gained * this.spacing;
  }

  /**
   * A refusal of a read sent at `startedAt`: a pause for every read, unless it was sent before the
   * last pause was decided (the reads in flight then are refused together: one pause).
   */
  private refused(retryAfterMs: number | null, startedAt: number, error: unknown): void {
    if (this.pausedAt !== null && startedAt <= this.pausedAt) return;
    const { cooldownsMs, maxRetryAfterMs, maxSpacingMs } = this.settings;
    const wait =
      retryAfterMs === null
        ? cooldownsMs[Math.min(this.step, cooldownsMs.length - 1)]!
        : Math.min(Math.max(retryAfterMs, MIN_RETRY_AFTER_MS), maxRetryAfterMs);
    this.step += 1;
    this.spacing = Math.min(maxSpacingMs, this.spacing * 2);
    const now = Date.now();
    const pause = { since: now, until: now + wait };
    // The reserve emptied: the first read after the pause goes at its end, the next ones spaced.
    this.tokens = 0;
    this.refilledAt = pause.until - this.spacing;
    this.pausedAt = now;
    this.pause = pause;
    if (this.pauseEnd !== null) clearTimeout(this.pauseEnd);
    this.pauseEnd = setTimeout(() => {
      this.pauseEnd = null;
      this.pause = null;
      this.tell(null);
    }, wait);
    logFailure("The explorer asked to slow down", error);
    this.tell(pause);
  }

  private tell(pause: PacePause | null): void {
    for (const listener of this.listeners) listener(pause);
  }
}
