import { useEffect, useState } from "react";

import { nowUnix } from "@/lib/clock";

/** setTimeout's longest delay (a signed 32-bit number of milliseconds). */
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

/**
 * When what is shown is judged (Unix seconds), for states that only change at known times: a sale
 * "Open" until its end, an address held until its lease's. `nextOf` gives the next of those times
 * after the one it is given, null for none: the time is set in state once it passed, without
 * waiting for a read. A time already passed when its data comes (the React Compiler may keep `now`
 * from an earlier render) sets it at once.
 */
export function useNowUntil(nextOf: (now: number) => number | null): number {
  const [passed, setPassed] = useState(0);
  const now = Math.max(nowUnix(), passed);
  const next = nextOf(now);
  useEffect(() => {
    if (next === null) return;
    const delay = Math.min(Math.max(0, next - nowUnix()) * 1000 + 250, MAX_TIMEOUT_MS);
    const timer = setTimeout(() => setPassed(Math.max(nowUnix(), next)), delay);
    return () => clearTimeout(timer);
  }, [next]);
  return now;
}
