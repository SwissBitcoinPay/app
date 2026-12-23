import { logFailure } from "@/lib/log/log";

import { explorerRefusal, explorerUnanswered } from "./esplora";

/*
 * The pace of many reads of an explorer, one after the other (the v2 wallet's addresses, hundreds
 * at a first transfer: src/features/migration/transfer.ts). A burst at once, then one read every
 * `spacingMs`. Refused (HTTP 429 or 503: explorerRefusal), every read waits a pause, the read
 * refused is made again after it, and the spacing doubles: refusals never fail a read, however
 * many. Left without an answer (a timeout, a connection cut: explorerUnanswered) by an explorer
 * that answered within `silenceMs`, a read waits the same way: an explorer may stop answering a
 * device it just refused. Any other failure, and a silence without an answer before it, is tried
 * again once, then rejects: a phone offline knows it at once. What it waits for is told
 * (`subscribe`): a screen shows the pause. Another service's reads follow the same pace, their
 * failures told apart its own way (PacedService: src/lib/mtpelerin/orders-pace.ts).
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
   * The pauses of silences, and of refusals that do not say how long to wait, one after the other,
   * the last one again; back to the first after a read that succeeded.
   */
  cooldownsMs: readonly number[];
  /** The longest pause a refusal's `Retry-After` gets. */
  maxRetryAfterMs: number;
  /** How long after the explorer's last answer (a refusal is one) its silence is waited out. */
  silenceMs: number;
  /** After any other failure, the read is made again once after this. */
  retryMs: number;
};

/**
 * A pause of the reads: from when, until when (Date.now()), and why: the explorer asked for it
 * (`refused`), or did not answer (`silent`).
 */
export type PacePause = { since: number; until: number; reason: "refused" | "silent" };

/** The service read, and how its failures are told apart. */
export type PacedService = {
  /** Its name in the journal. */
  name: string;
  /** The refusal `error` is, with how long it asks to wait (null: not told); null for none. */
  refusal: (error: unknown) => { retryAfterMs: number | null } | null;
  /** Whether `error` is a silence: no answer. */
  unanswered: (error: unknown) => boolean;
  /** Whether asking again would change nothing: `error` rejects at once. */
  final?: (error: unknown) => boolean;
};

const EXPLORER: PacedService = {
  name: "The explorer",
  refusal: explorerRefusal,
  unanswered: explorerUnanswered
};

/** The shortest pause of a `Retry-After`: one of 0 would ask again at once. */
const MIN_RETRY_AFTER_MS = 1_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class Pace {
  private readonly settings: PaceSettings;
  private readonly service: PacedService;
  /** Reads that may go now: whole, at most `burst`. */
  private tokens: number;
  /** When the reserve last gained a read (Date.now()): the next one comes `spacing` later. */
  private refilledAt: number;
  private spacing: number;
  /** The next cooldown taken (cooldownsMs). */
  private step = 0;
  private pause: PacePause | null = null;
  /** When the last pause was decided: failures of reads sent before it are the same failure. */
  private pausedAt: number | null = null;
  /** When the explorer last answered, a refusal included; null before its first answer. */
  private answeredAt: number | null = null;
  private pauseEnd: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<(pause: PacePause | null) => void>();

  constructor(settings: PaceSettings, service: PacedService = EXPLORER) {
    this.settings = settings;
    this.service = service;
    this.tokens = settings.burst;
    this.refilledAt = Date.now();
    this.spacing = settings.spacingMs;
  }

  /** The pause the reads wait for now; null while they go. */
  paused(): PacePause | null {
    return this.pause;
  }

  /** Whether the explorer answered a read, were it by a refusal, at `at` (Date.now()) or later. */
  answeredSince(at: number): boolean {
    return this.answeredAt !== null && this.answeredAt >= at;
  }

  /** Calls `listener` at each pause and at its end (null); returns the unsubscribe function. */
  subscribe(listener: (pause: PacePause | null) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * `read`, at the pace: once its turn comes, and again after a pause, as long as the explorer
   * refuses, or is silent within `silenceMs` of its last answer (one given since `since` only: the
   * network may have gone after an older one). Rejects with another failure when the read made
   * again once fails too.
   */
  async run<T>(read: () => Promise<T>, since = 0): Promise<T> {
    let failed = false;
    for (;;) {
      await this.turn();
      const startedAt = Date.now();
      try {
        const value = await read();
        this.step = 0;
        this.answeredAt = Date.now();
        return value;
      } catch (error) {
        const refusal = this.service.refusal(error);
        if (refusal) {
          this.answeredAt = Date.now();
          this.hold("refused", this.refusalWait(refusal.retryAfterMs), startedAt, error);
          continue;
        }
        const patience = this.service.unanswered(error) ? this.patience(since) : 0;
        if (patience > 0) {
          this.hold("silent", Math.min(this.cooldown(), patience), startedAt, error);
          continue;
        }
        if (failed || this.service.final?.(error)) throw error;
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
    this.answeredAt = null;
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

  /** How long a silence is still waited out, in ms; 0 without an answer since `since`. */
  private patience(since: number): number {
    if (this.answeredAt === null || !this.answeredSince(since)) return 0;
    return Math.max(0, this.answeredAt + this.settings.silenceMs - Date.now());
  }

  private cooldown(): number {
    const { cooldownsMs } = this.settings;
    return cooldownsMs[Math.min(this.step, cooldownsMs.length - 1)]!;
  }

  private refusalWait(retryAfterMs: number | null): number {
    if (retryAfterMs === null) return this.cooldown();
    return Math.min(Math.max(retryAfterMs, MIN_RETRY_AFTER_MS), this.settings.maxRetryAfterMs);
  }

  /**
   * A read sent at `startedAt` was refused, or got no answer: a pause of `wait` ms for every read,
   * unless it was sent before the last pause was decided (the reads in flight then fail together:
   * one pause).
   */
  private hold(reason: PacePause["reason"], wait: number, startedAt: number, error: unknown): void {
    if (this.pausedAt !== null && startedAt <= this.pausedAt) return;
    this.step += 1;
    this.spacing = Math.min(this.settings.maxSpacingMs, this.spacing * 2);
    const now = Date.now();
    const pause: PacePause = { since: now, until: now + wait, reason };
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
    logFailure(
      reason === "refused"
        ? `${this.service.name} asked to slow down`
        : `${this.service.name} did not answer: waiting before asking again`,
      error
    );
    this.tell(pause);
  }

  private tell(pause: PacePause | null): void {
    for (const listener of this.listeners) listener(pause);
  }
}
