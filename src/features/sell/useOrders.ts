import { useCallback, useEffect, useRef, useState } from "react";

import { SALES_PAGE } from "@/config/mtpelerin";
import { logFailure } from "@/lib/log/log";
import { limitsFrom, periodStarts } from "@/lib/mtpelerin/limits";
import type { SalePayment } from "@/lib/mtpelerin/sale";
import type { MtpOrder } from "@/lib/mtpelerin/types";

import type { SellFlow } from "./flow";

/**
 * The orders the limits count (from `limitsFrom`: the year's, and early in January the
 * month's of December too): while read (how far: OrdersReading.tsx), once read (`readAt`: when,
 * Unix ms, what an order's state is told at), or failed. The year's alone: `ofTheYear`.
 */
export type OrdersRead =
  | { state: "loading" }
  | { state: "ready"; orders: MtpOrder[]; readAt: number }
  | { state: "failed" };

/**
 * The profile's orders the limits count, read as the screen shows ("Sale settings",
 * "Sale limits"), again with `retry`. Their failure is the journal's, the screen says it.
 */
export function useOrders(flow: SellFlow): { read: OrdersRead; retry: () => void } {
  const [read, setRead] = useState<OrdersRead>({ state: "loading" });
  const [round, setRound] = useState(0);
  useEffect(() => {
    let live = true;
    flow.orders(limitsFrom(new Date()) * 1000).then(
      (orders) => live && setRead({ state: "ready", orders, readAt: Date.now() }),
      (error: unknown) => {
        logFailure("Reading the sales failed", error, false);
        if (live) setRead({ state: "failed" });
      }
    );
    return () => {
      live = false;
    };
  }, [flow, round]);
  const retry = useCallback(() => {
    setRead({ state: "loading" });
    setRound((value) => value + 1);
  }, []);
  return { read, retry };
}

/** The orders of `orders` made this year, as of `readAt` (Unix ms): those "Your sales" lists. */
export function ofTheYear(orders: readonly MtpOrder[], readAt: number): MtpOrder[] {
  const { year } = periodStarts(new Date(readAt));
  return orders.filter((order) => order.createdAt >= year);
}

/**
 * "Your sales": this year's latest, SALES_PAGE of them, then as many more at each `showMore`, each
 * read from Mt Pelerin only once asked for. `payments`: the wallet's payments of those Mt Pelerin
 * tells no funds of yet, by payment hash (flow.ts `walletPayments`); its failure is the journal's:
 * none known, the sales as Mt Pelerin tells them.
 */
export type SalesList = {
  sales: MtpOrder[];
  /** How many of them showed before the last "Show more": the next ones arrive. */
  shown: number;
  /** Whether there are older ones this year. */
  more: boolean;
  payments: ReadonlyMap<string, SalePayment>;
  /** When they were read, Unix ms: what a sale's state is told at. */
  readAt: number;
};

export type SalesRead = {
  /** Null before the first ones are read. */
  list: SalesList | null;
  /** The next ones: awaited, or not read (`read` tries again). */
  state: "idle" | "reading" | "failed";
};

/** The SALES_PAGE sales after those `shown`, with them; the first ones without. */
async function readSales(flow: SellFlow, shown: SalesList | null): Promise<SalesList> {
  const known = shown?.sales.length ?? 0;
  const { sales, more } = await flow.latestSales(
    periodStarts(new Date()).year * 1000,
    known + SALES_PAGE,
    // What the first ones were read with is not read again for the next ones.
    shown ? Infinity : undefined
  );
  const payments = await flow.walletPayments(sales).catch((error: unknown) => {
    logFailure("Reading the wallet's payments of the sales failed", error, false);
    return new Map<string, SalePayment>();
  });
  return { sales, shown: known, more, payments, readAt: Date.now() };
}

/**
 * The sales "Your sales" shows, and `read` for the next ones or to try again: once read, they wait
 * for `leave` (the button's fade out) before they show.
 */
export function useSales(
  flow: SellFlow
): SalesRead & { read: (leave?: () => Promise<void>) => void } {
  const [current, setCurrent] = useState<SalesRead>({ list: null, state: "reading" });
  const mounted = useRef(true);
  const load = useCallback(
    (shown: SalesList | null, leave?: () => Promise<void>) =>
      readSales(flow, shown).then(
        async (list) => {
          if (mounted.current) await leave?.();
          if (mounted.current) setCurrent({ list, state: "idle" });
        },
        (error: unknown) => {
          logFailure("Reading the sales failed", error, false);
          if (mounted.current) setCurrent({ list: shown, state: "failed" });
        }
      ),
    [flow]
  );
  useEffect(() => {
    mounted.current = true;
    void load(null);
    return () => {
      mounted.current = false;
    };
  }, [load]);
  const read = (leave?: () => Promise<void>) => {
    setCurrent({ list: current.list, state: "reading" });
    void load(current.list, leave);
  };
  return { ...current, read };
}
