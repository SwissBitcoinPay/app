import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";

import type { AccountFailure } from "@/features/account/usePasskeyAccount";
import {
  ACTIVITY_REFRESH_MS,
  useOwnerActivity,
  type ExportSources
} from "@/features/activity/useActivity";
import { useNowUntil } from "@/features/activity/useNowUntil";
import { calendarDate } from "@/features/invoices/invoices";
import { usePosProfile } from "@/features/terminal/pos";
import { timeRange, type DayRange } from "@/features/wallet/export/period";
import { ExportError, type ExportFailure } from "@/features/wallet/export/rows";
import { usePaymentRates } from "@/features/wallet/usePaymentRates";
import { WalletError } from "@/lib/breez/errors";
import { nowUnix } from "@/lib/clock";
import { logFailure } from "@/lib/log/log";

import { loadSales, type Sales } from "./load";
import { dayCount, salesDays, type SalesPeriod } from "./period";

/** The longest period, in days, read again without being asked: a longer read takes its time. */
const LIVE_DAYS = 31;

/** A period's sales as last read, and the days they were read over. */
export type SalesResult = Sales & { days: DayRange };

type Retry = { onRetry: () => void; retrying: boolean };

export type SalesView =
  | { state: "opening" | "syncing" | "reading" }
  | ({ state: "failed"; failure: AccountFailure | ExportFailure } & Retry)
  | ({
      state: "ready";
      result: SalesResult;
      /** Being read again: `result` shows meanwhile. */
      refreshing: boolean;
      /** The last read again failed: `result` is the one before it. */
      refreshFailed: boolean;
    } & Retry);

/** What the hook knows of a period. */
type Entry = {
  result: SalesResult | null;
  failure: ExportFailure | null;
  /** How many times it was asked again ("Refresh", "Try again"). */
  asked: number;
};

const UNREAD: Entry = { result: null, failure: null, asked: 0 };

/** A period's last read: what it was asked for, and what it was read from. */
type Attempt = {
  days: string;
  asked: number;
  visit: number;
  payment: string;
  complete: boolean;
  /** Unix milliseconds. */
  at: number;
};

/** The first second of the day after `now`'s: the periods' days change then. */
function nextDay(now: number): number {
  const day = new Date(now * 1000);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime() / 1000;
}

/** Whether nothing the sales need was left unread by the list (loadPeriodItems). */
function isComplete({ records, invoices }: ExportSources): boolean {
  return records !== null && records.roster !== null && records.unread === 0 && invoices !== null;
}

/**
 * The sales of `period` for "Statistics", read as "Export" reads them (load.ts) once the wallet
 * synced with the network and its list shows (useOwnerActivity). Each period keeps its last result
 * for as long as the screen stays mounted (not in till mode, nor for another account), shown at once
 * when the merchant comes back to it. A period is read the first time it shows, when asked
 * (`refresh`), and once its days changed (midnight); one of LIVE_DAYS at most that includes today,
 * also when the screen is shown again or a payment came, ACTIVITY_REFRESH_MS at least after its
 * last read. A read is dropped once another period shows or the screen is left. One that failed for
 * want of what the list had not read starts again once the list has it.
 */
export function useSales(
  period: SalesPeriod,
  custom: DayRange
): {
  view: SalesView;
  /** The days of `period`, today's. */
  days: DayRange;
  refresh: () => void;
  /** The business takes bank cards, as far as its records tell. */
  cardRecords: boolean;
} {
  const { wallet, exportSources } = useOwnerActivity();
  const { profile } = usePosProfile();
  const { currency } = profile;
  const focused = useIsFocused();
  const data = wallet.connected && wallet.synced ? wallet.data : null;
  usePaymentRates(data, currency);

  const today = new Date(useNowUntil(nextDay) * 1000);
  // The days chosen were checked when they were.
  const days = salesDays(period, today, custom) ?? custom;
  const span = `${days.first}_${days.last}`;
  const key = period === "custom" ? span : period;
  const live = dayCount(days) <= LIVE_DAYS && days.last === calendarDate(today);

  const [entries, setEntries] = useState<Readonly<Record<string, Entry>>>({});
  const entry = entries[key] ?? UNREAD;
  const { asked } = entry;
  const [reading, setReading] = useState<string | null>(null);
  const [visits, setVisits] = useState({ focused, count: 0 });
  if (visits.focused !== focused) {
    setVisits({ focused, count: visits.count + (focused ? 1 : 0) });
  }
  const visit = visits.count;

  const received = (data?.payments ?? []).filter(
    ({ direction, status }) => direction === "receive" && status === "completed"
  );
  const payment = `${received.length}:${received[0]?.id ?? ""}`;
  const complete = exportSources !== null && isComplete(exportSources);
  const ready = focused && data !== null && exportSources !== null;

  // What a read starts from, as it is when it starts.
  const latest = useRef({ sources: exportSources, visit, payment });
  useEffect(() => {
    latest.current = { sources: exportSources, visit, payment };
  });
  const attempts = useRef(new Map<string, Attempt>());
  const check = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!ready) return;
    const tries = attempts.current;
    let alive = true;
    let busy = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const keep = (change: (entry: Entry) => Entry) =>
      setEntries((known) => ({ ...known, [key]: change(known[key] ?? UNREAD) }));
    const read = async () => {
      const { sources, ...from } = latest.current;
      if (sources === null) return;
      busy = true;
      setReading(key);
      tries.set(key, {
        ...from,
        days: span,
        asked,
        complete: isComplete(sources),
        at: Date.now()
      });
      const [first, last] = span.split("_") as [string, string];
      const range = { first, last };
      try {
        const sales = await loadSales(timeRange(range), sources, currency, nowUnix());
        if (!alive) return;
        keep((known) => ({ ...known, result: { ...sales, days: range }, failure: null }));
      } catch (error) {
        // The connection ended (the screen left, the account closed): this effect ends with it.
        if (!alive || (error instanceof WalletError && error.code === "notConnected")) return;
        logFailure("Reading the sales failed", error);
        const failure = error instanceof ExportError ? error.failure : "unread";
        keep((known) => ({ ...known, failure }));
      }
      busy = false;
      setReading(null);
      run();
    };
    const run = () => {
      clearTimeout(timer);
      if (busy) return;
      const tried = tries.get(key);
      const now = latest.current;
      if (
        !tried ||
        tried.days !== span ||
        tried.asked !== asked ||
        (!tried.complete && now.sources !== null && isComplete(now.sources))
      ) {
        void read();
        return;
      }
      if (!live || (tried.visit === now.visit && tried.payment === now.payment)) return;
      const wait = tried.at + ACTIVITY_REFRESH_MS - Date.now();
      if (wait > 0) timer = setTimeout(run, wait);
      else void read();
    };
    check.current = run;
    run();
    return () => {
      alive = false;
      clearTimeout(timer);
      check.current = null;
      if (!busy) return;
      // Dropped: as if it had not started.
      tries.delete(key);
      setReading(null);
    };
  }, [ready, key, span, asked, live, currency]);

  // What may ask for another read without changing the one wanted.
  useEffect(() => check.current?.(), [visit, payment, complete]);

  const refresh = () =>
    setEntries((known) => {
      const now = known[key] ?? UNREAD;
      return { ...known, [key]: { ...now, asked: now.asked + 1, failure: null } };
    });

  // Why no read can start: the wallet did not open, or did not sync.
  let stopped: ({ failure: AccountFailure | ExportFailure } & Retry) | null = null;
  if (wallet.failure && !wallet.connected) {
    stopped = { failure: wallet.failure, onRetry: wallet.open, retrying: wallet.opening };
  } else if (data === null && (wallet.syncFailed || (wallet.loadFailed && wallet.data === null))) {
    stopped = { failure: "unread", onRetry: wallet.reload, retrying: false };
  } else if (data === null && wallet.syncLate) {
    stopped = { failure: "unread", onRetry: wallet.retrySync, retrying: wallet.retryingSync };
  }

  const { result, failure } = entry;
  const failed = stopped ?? (failure && { failure, onRetry: refresh, retrying: false });
  let view: SalesView;
  if (result) {
    view = {
      state: "ready",
      result,
      refreshing: reading === key,
      refreshFailed: failed !== null,
      onRetry: failed?.onRetry ?? refresh,
      retrying: failed?.retrying ?? false
    };
  } else if (failed) {
    view = { state: "failed", ...failed };
  } else {
    view = { state: ready ? "reading" : wallet.connected ? "syncing" : "opening" };
  }
  return {
    view,
    days: result?.days ?? days,
    refresh,
    cardRecords: (exportSources?.records?.bankCardSales.length ?? 0) > 0
  };
}
