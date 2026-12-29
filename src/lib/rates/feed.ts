import { AppState } from "react-native";

import { nowUnix, subscribeClock } from "@/lib/clock";
import { logFailure } from "@/lib/log/log";
import { createRateStore, rateRetryDelaySec, type RateSnapshot } from "@/lib/rates/snapshot";
import { pointEnd } from "@/lib/rates/sources";

/*
 * The rate of a currency, kept up to date while something shows it (useRate): one feed per
 * currency, whatever the number of its followers, so one read at a time and one entry in the
 * journal per failed read. It reads the CoinGecko point that prices the present now, again as soon
 * as its period ends (HH:05), and while the next point is not published, every 15 s for 10 minutes,
 * then every minute (every minute after a failure). It reads again too when the app comes back to
 * the front, when the clock is corrected (src/lib/clock.ts), and when the scheduled read is late on
 * the clock: an Android device's timers stop while it sleeps.
 *
 * Nothing is read in the background: iOS may wake the app an instant, then suspend it with its
 * request, which fails once the app is back. A read the background cut short is no failure of the
 * source: it is not logged, and is done again at once in front.
 */

/** How often freshness is checked again between reads: a rate ends with its period on its own. */
const FRESHNESS_TICK_MS = 30_000;

export type RateFeedState = {
  /** The last point read, whose period may have ended since; undefined until one is. */
  snapshot: RateSnapshot | undefined;
  /** Whether the source answered, or failed, once. */
  answered: boolean;
};

type Feed = {
  state: RateFeedState;
  listeners: Set<() => void>;
  stop: () => void;
};

const NOT_READ: RateFeedState = { snapshot: undefined, answered: false };

const feeds = new Map<string, Feed>();

/** Only this state: "inactive" (iOS: a system prompt, the control center) is still in front. */
function inBackground(): boolean {
  return AppState.currentState === "background";
}

function startFeed(currency: string): Feed {
  const store = createRateStore(currency);
  const feed: Feed = { state: NOT_READ, listeners: new Set(), stop };
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // One read at a time: coming back to the front or a tick during a read starts none.
  let reading = false;
  /** The app went to the background during the read. */
  let interrupted = false;
  // When the next read is due (Unix seconds, on nowUnix): a timer late on it is caught up.
  let dueAt = Number.POSITIVE_INFINITY;

  function notify() {
    for (const listener of [...feed.listeners]) listener();
  }

  function schedule(seconds: number) {
    const delay = Math.max(1, seconds);
    clearTimeout(timer);
    dueAt = nowUnix() + delay;
    timer = setTimeout(read, delay * 1000);
  }

  function settle(snapshot: RateSnapshot | undefined) {
    feed.state = { snapshot, answered: true };
    notify();
  }

  function read() {
    if (reading) return;
    clearTimeout(timer);
    if (inBackground()) {
      // Due as soon as the app is back.
      dueAt = nowUnix();
      return;
    }
    reading = true;
    interrupted = false;
    dueAt = Number.POSITIVE_INFINITY;
    store.update().then(
      (next) => {
        reading = false;
        if (stopped) return;
        // Held until its period ends (5 minutes after the next hour): then the next point. Not
        // published yet: soon early in its period, when it is normally already there, and at its
        // end at the latest (the next point).
        schedule(next ? pointEnd(next.hour) - nowUnix() : rateRetryDelaySec(nowUnix()));
        settle(next ?? feed.state.snapshot);
      },
      (error: unknown) => {
        reading = false;
        if (stopped) return;
        if (interrupted || inBackground()) {
          read();
          return;
        }
        logFailure(`Rate of ${currency} unavailable`, error);
        schedule(rateRetryDelaySec(nowUnix(), true));
        settle(feed.state.snapshot);
      }
    );
  }

  const tickTimer = setInterval(() => {
    notify();
    if (nowUnix() >= dueAt) read();
  }, FRESHNESS_TICK_MS);
  // Back to the front: no network while the rate held is still valid (the store gives it back).
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "background") interrupted = true;
    else if (state === "active") read();
  });
  // The point of the present may be another one, and the next read was scheduled on the clock before.
  const unsubscribeClock = subscribeClock(read);

  function stop() {
    stopped = true;
    clearTimeout(timer);
    clearInterval(tickTimer);
    appState.remove();
    unsubscribeClock();
  }

  read();
  return feed;
}

/**
 * Follows the rate of `currency` (ISO 4217, uppercase): `listener` is called when its state changes
 * (rateFeedState), and every FRESHNESS_TICK_MS, when its freshness is to be judged again. Its feed
 * starts with its first follower and stops with its last: a read still running then is ignored.
 * Returns the unsubscription.
 */
export function followRate(currency: string, listener: () => void): () => void {
  const feed = feeds.get(currency) ?? startFeed(currency);
  feeds.set(currency, feed);
  // Its own entry: the same function given twice is called twice.
  const entry = () => listener();
  feed.listeners.add(entry);
  return () => {
    feed.listeners.delete(entry);
    if (feed.listeners.size > 0 || feeds.get(currency) !== feed) return;
    feed.stop();
    feeds.delete(currency);
  };
}

/** What the feed of `currency` knows: the same object until it changes. */
export function rateFeedState(currency: string | null): RateFeedState {
  return (currency === null ? undefined : feeds.get(currency)?.state) ?? NOT_READ;
}

/** Tests only. */
export function resetRateFeeds(): void {
  for (const feed of feeds.values()) feed.stop();
  feeds.clear();
}
