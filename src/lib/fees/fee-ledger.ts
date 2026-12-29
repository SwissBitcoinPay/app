import { FEE_LOOKBACK_DAYS, FEE_SETTLED_TRANSFERS, FEE_TERMS } from "@/config/fees";
import type { WalletPayment } from "@/lib/breez/types";
import { logFailure } from "@/lib/log/log";

import { feeDayOf, lastClosedFeeDay, lastClosedFeeMonthDay } from "./fee-day";
import { feeTransferOf } from "./fee-id";
import { feeOf, type FeeContext, type FeeSubject } from "./fee-of";
import { releaseOf } from "./sale-windows";

/*
 * What a wallet owes sattle.me, all read from its own history: the fees of what it received and of
 * the shares kept in bitcoin, each on its day (fee-day.ts), less what its transfers already sent
 * (feeTransferOf). A transfer settles every day up to the one it names: the days and the transfers
 * are only ever compared as totals, never one by one. So a receipt synced late is completed by the
 * next transfer, and what was ever sent for too much is taken off the next ones. Nothing is stored.
 * Pure.
 *
 * Two devices never send the same fees twice: a transfer's id says nothing of what a device alone
 * knows (its receipts, its balance), only the day and how many transfers it already has, so both
 * give the same one and only one leaves. collect.ts keeps them on the same day.
 */

/** A transfer to send: the day it names, its amount, and its number among that day's. */
export type FeeTransfer = { day: number; dueSats: bigint; seq: number };

export type FeeLedger = {
  /** What the wallet owes, the current day included: never part of its balance as shown. */
  dueSats: bigint;
  /** A receipt of the last FEE_LOOKBACK_DAYS cannot be told yet: nothing can be sent. */
  undecided: boolean;
  /**
   * What to send now: one transfer of all that is owed up to the end of the last month over
   * ("closed"), and for a wallet to empty ("now") another one up to the current day, never joined
   * to it: another device may be sending the first one. When `balanceSats` is too small, up to the
   * last day it covers whole, and the rest is `left`.
   */
  plan(through: "closed" | "now", balanceSats: bigint): { transfers: FeeTransfer[]; left: boolean };
};

/** Nothing owed: no fee in this build, or on this wallet. */
export const EMPTY_LEDGER: FeeLedger = {
  dueSats: 0n,
  undecided: false,
  plan: () => ({ transfers: [], left: false })
};

/**
 * Where the ledger starts, from the transfers among `payments`: `first`, its first day, and
 * `settled`, the days up to which a transfer settled all since, itself included.
 *
 * The ledger never starts between a transfer and a day it settles. Of the transfers sent once their
 * day was over, the last FEE_SETTLED_TRANSFERS named FEE_LOOKBACK_DAYS or more before the newest one
 * tell where: it starts after the first of them. With fewer, at the terms' first day.
 */
export function feeLedgerStart(
  payments: readonly WalletPayment[],
  key: Uint8Array,
  walletId: string,
  subject: FeeSubject
): { first: number; settled: number[] } {
  const over = new Set<number>();
  for (const payment of payments) {
    const transfer = payment.status === "failed" ? null : feeTransferOf(key, walletId, payment);
    if (transfer !== null && transfer.day <= lastClosedFeeDay(payment.timestamp)) {
      over.add(transfer.day);
    }
  }
  const last = Math.max(...over);
  const settled = [...over].sort((a, b) => a - b);
  const older = settled.filter((day) => day <= last - FEE_LOOKBACK_DAYS);
  const start = older.at(-FEE_SETTLED_TRANSFERS);
  return start === undefined
    ? { first: FEE_TERMS[subject].firstDay, settled: [] }
    : { first: start + 1, settled: settled.filter((day) => day >= start) };
}

/** The ledger of `payments`: every payment of the wallet since its start (feeLedgerStart) at least. */
export function feeLedger({
  payments,
  key,
  walletId,
  subject,
  context,
  now
}: {
  payments: readonly WalletPayment[];
  key: Uint8Array;
  walletId: string;
  subject: FeeSubject;
  context: FeeContext;
  /** Unix seconds. */
  now: number;
}): FeeLedger {
  const { first, settled } = feeLedgerStart(payments, key, walletId, subject);
  const owed = new Map<number, bigint>();
  const paid = new Map<number, bigint>();
  const nextSeq = new Map<number, number>();
  const add = (to: Map<number, bigint>, day: number, sats: bigint) => {
    if (day >= first) to.set(day, (to.get(day) ?? 0n) + sats);
  };
  const upTo = (of: Map<number, bigint>, last: number) =>
    [...of].reduce((total, [day, sats]) => (day <= last ? total + sats : total), 0n);
  const undecidedDays: number[] = [];
  // A payment listed twice (two pages read while one arrived) counts once.
  for (const payment of new Map(payments.map((payment) => [payment.id, payment])).values()) {
    if (payment.direction === "send") {
      const transfer = feeTransferOf(key, walletId, payment);
      if (transfer === null) continue;
      const { day, seq } = transfer;
      nextSeq.set(day, Math.max(nextSeq.get(day) ?? 0, seq + 1));
      if (payment.status !== "failed") add(paid, day, payment.amountSats + payment.feeSats);
      continue;
    }
    const fee = feeOf(payment, subject, context);
    if (fee === null) continue;
    const day = feeDayOf(payment.timestamp);
    if (fee === "unknown") {
      undecidedDays.push(day);
      continue;
    }
    add(owed, day, fee.keptSats);
    if (fee.releasedSats === "unknown") {
      const release = releaseOf(payment.timestamp, context.splits.splitReleases);
      if (release !== null) undecidedDays.push(feeDayOf(release.at));
    } else if (fee.releasedAt !== null) {
      add(owed, feeDayOf(fee.releasedAt), fee.releasedSats);
    }
  }
  // What was owed and not sent up to each settled day, counted from the first: the same for all of
  // them, more where a receipt came late or the balance was too small, less where a device whose
  // clock was wrong sent the same days again. The third lowest is what "all settled" counts:
  // neither the former nor two of the latter change it.
  const gaps = settled.map((day) => upTo(owed, day) - upTo(paid, day));
  const base = gaps.sort((a, b) => Number(a - b))[2] ?? 0n;
  const sent = upTo(paid, Infinity) + base;
  const dueUpTo = (day: number) => {
    const due = upTo(owed, day) - sent;
    return due > 0n ? due : 0n;
  };
  const today = feeDayOf(now);
  const waiting = undecidedDays.filter((day) => day >= first);
  const recent = waiting.filter((day) => today - day < FEE_LOOKBACK_DAYS);
  return {
    dueSats: dueUpTo(Infinity),
    undecided: recent.length > 0,
    plan(through, balanceSats) {
      if (recent.length < waiting.length) {
        logFailure("Receipts are left without their fee: their origin was never read");
      }
      const covered = [...owed.keys()].map(dueUpTo).filter((sats) => sats <= balanceSats);
      const transfers: FeeTransfer[] = [];
      let planned = 0n;
      for (const day of through === "now"
        ? [lastClosedFeeMonthDay(now), today]
        : [lastClosedFeeMonthDay(now)]) {
        const due = dueUpTo(day);
        const sats = covered.reduce((most, some) => (some > most && some <= due ? some : most), 0n);
        if (sats > planned) {
          transfers.push({ day, dueSats: sats - planned, seq: nextSeq.get(day) ?? 0 });
          planned = sats;
        }
        if (sats < due) return { transfers, left: true };
      }
      return { transfers, left: false };
    }
  };
}
