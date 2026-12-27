import { NoAccountError } from "@/features/card/states";
import { WalletError } from "@/lib/breez/errors";
import { logFailure } from "@/lib/log/log";

/** What a wallet's background work leaves when it could not start or finish. */
type Later = { status: "later" };

/**
 * The attempts of a background work on the account's wallets that nobody asks for: by wallet
 * (`account/<id>`, `card/<id>/<card id>/<generation>`), one at a time, shared by the calls that come
 * meanwhile, and not again before the time its outcome gives (`delayAfter`). In memory: the first
 * opportunity after each start tries. `what`: the work, as its failures are logged.
 */
export function createAttempts<Outcome>({
  what,
  retryMs,
  delayAfter
}: {
  what: string;
  /** The wait after an attempt that left something for later. */
  retryMs: number;
  /** The wait after an attempt; null: nothing to do for this account. */
  delayAfter: (outcome: Outcome | Later | null) => number;
}) {
  /** By wallet: when its next attempt may be. */
  const nextAttempt = new Map<string, number>();
  /** By wallet: its attempt running. */
  const running = new Map<string, Promise<void>>();

  return {
    /** Runs `attempt` for `key` unless one runs or its time has not come; never rejects. */
    once(key: string, now: number, attempt: () => Promise<Outcome | Later | null>): Promise<void> {
      const current = running.get(key);
      if (current) return current;
      const next = nextAttempt.get(key);
      if (next !== undefined && now < next) return Promise.resolve();
      // Not twice at once, whatever it ends with.
      nextAttempt.set(key, now + retryMs);
      const run = attempt()
        .catch((error: unknown): Later => {
          // The wallet stayed busy (a wallet screen), the account closed: not a failure, the next
          // opportunity tries.
          const busy = error instanceof WalletError && error.code === "alreadyConnected";
          if (!busy && !(error instanceof NoAccountError)) {
            logFailure(`Starting ${what} failed`, error);
          }
          return { status: "later" };
        })
        .then((outcome) => {
          nextAttempt.set(key, Date.now() + delayAfter(outcome));
        })
        .finally(() => running.delete(key));
      running.set(key, run);
      return run;
    },
    /** Forgets the attempts made (tests). */
    reset(): void {
      nextAttempt.clear();
      running.clear();
    }
  };
}
