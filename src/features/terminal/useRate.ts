import { useCallback, useState, useSyncExternalStore } from "react";

import { followRate, rateFeedState } from "@/lib/rates/feed";
import { nowUnix, rateAvailability } from "@/lib/rates/snapshot";

export type RateState = {
  /** Price of 1 BTC in the currency: the point that prices the present, undefined until known. */
  rate: number | undefined;
  /** The hour of `rate` (Unix seconds, HH:00:00 UTC), undefined with it. */
  hour: number | undefined;
  /** True until the first answer (or failure) of the rate's source for the currency asked. */
  loading: boolean;
  /**
   * The rate at this instant, undefined when none is known for the present: what an amount is
   * fixed with. `rate` is the one of the last render, whose period may have ended since (up to
   * the feed's next tick, 30 s).
   */
  current: () => number | undefined;
};

/**
 * The BTC rate of `currency` for the point of sale (src/lib/rates/): the CoinGecko point that
 * prices the present (the hour that began 5 minutes ago), kept up to date by the feed that all the
 * readers of a currency share (feed.ts). Null, a currency known later (the payer's page reads it
 * from its link): loading.
 * Without it no amount may be fixed: `rate` is undefined and "Charge" stays disabled.
 */
export function useRate(currency: string | null): RateState {
  // The time freshness is judged at, as state: the React Compiler memoizes what a render computes
  // from its inputs, so a clock read inside rateAvailability would never be read again.
  const [now, setNow] = useState(nowUnix);
  const subscribe = useCallback(
    (changed: () => void) => {
      if (currency === null) return () => undefined;
      // A feed already running may hold a point more recent than `now`.
      setNow(nowUnix());
      return followRate(currency, () => {
        setNow(nowUnix());
        changed();
      });
    },
    [currency]
  );
  const state = () => rateFeedState(currency);
  const { snapshot, answered } = useSyncExternalStore(subscribe, state, state);

  // Only the point of the currency asked: another currency's never prices this one.
  const held = snapshot?.currency === currency ? snapshot : undefined;
  const availability = rateAvailability(held, now);
  const current = () => {
    const time = nowUnix();
    const rate = rateAvailability(held, time).rate;
    // Its hour ended since the last render: shown as an outage at once.
    if (rate === undefined && availability.rate !== undefined) setNow(time);
    return rate;
  };
  return {
    rate: availability.rate,
    hour: availability.rate === undefined ? undefined : held?.hour,
    loading: !answered,
    current
  };
}
