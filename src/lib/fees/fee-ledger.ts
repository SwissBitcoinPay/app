import {
  FEE_LOOKBACK_DAYS,
  FEE_MAX_DAYS_PER_RUN,
  FEE_MAX_TRANSFERS_PER_DAY,
  FEE_TERMS
} from "@/config/fees";
import type { WalletPayment } from "@/lib/breez/types";
import { logFailure } from "@/lib/log/log";

import { feeDayOf, lastClosedFeeDay } from "./fee-day";
import { feeTransferOf } from "./fee-id";
import { feeOf, type FeeContext, type FeeSubject } from "./fee-of";
import { releaseOf } from "./sale-windows";

/*
 * What a wallet owes sattle.me, day by day (fee-day.ts), all read from its own history: the fees of
 * what it received that day and of the shares kept in bitcoin that day, less what its transfers of
 * that day's fees already sent (feeTransferOf). Nothing is stored: a day sent for too little (a
 * receipt synced late) is completed by the next pass, never sent twice. Pure.
 */

/** A day to send: what it still owes, and the number of its next transfer (after the last one's). */
export type FeeDay = { day: number; dueSats: bigint; seq: number };

export type FeeLedger = {
  /** What the wallet owes, the current day included: never part of its balance as shown. */
  dueSats: bigint;
  /** A receipt of the last FEE_LOOKBACK_DAYS cannot be told yet: its day cannot be sent. */
  undecided: boolean;
  /**
   * The days to send now, the oldest first: up to the last one over ("closed"), or the current one
   * too ("now": a wallet to empty). At most FEE_MAX_DAYS_PER_RUN.
   */
  plan(through: "closed" | "now"): FeeDay[];
};

/** Nothing owed: no fee in this build, or on this wallet. */
export const EMPTY_LEDGER: FeeLedger = { dueSats: 0n, undecided: false, plan: () => [] };

/**
 * The first day whose fees may still be due: FEE_LOOKBACK_DAYS before the last one sent, the ones
 * before being taken as settled; the terms' first one when none was sent.
 */
export function firstOpenFeeDay(subject: FeeSubject, lastSent: number | null): number {
  const { firstDay } = FEE_TERMS[subject];
  return lastSent === null ? firstDay : Math.max(firstDay, lastSent - FEE_LOOKBACK_DAYS);
}

/** The last day whose fees `payments` sent, whatever became of the transfer; null for none. */
export function lastFeeDaySent(
  payments: readonly WalletPayment[],
  key: Uint8Array,
  walletId: string
): number | null {
  let last: number | null = null;
  for (const payment of payments) {
    const transfer = feeTransferOf(key, walletId, payment);
    if (transfer !== null) last = Math.max(last ?? transfer.day, transfer.day);
  }
  return last;
}

/** The ledger of `payments`: every payment of the wallet since its first open day at least. */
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
  const days = new Map<number, { owed: bigint; paid: bigint; seq: number }>();
  const dayOf = (day: number) => {
    const entry = days.get(day) ?? { owed: 0n, paid: 0n, seq: 0 };
    days.set(day, entry);
    return entry;
  };
  const undecidedDays: number[] = [];
  // A payment listed twice (two pages read while one arrived) counts once.
  for (const payment of new Map(payments.map((payment) => [payment.id, payment])).values()) {
    if (payment.direction === "send") {
      const transfer = feeTransferOf(key, walletId, payment);
      if (transfer === null) continue;
      const entry = dayOf(transfer.day);
      entry.seq = Math.max(entry.seq, transfer.seq + 1);
      if (payment.status !== "failed") entry.paid += payment.amountSats + payment.feeSats;
      continue;
    }
    const fee = feeOf(payment, subject, context);
    if (fee === null) continue;
    const day = feeDayOf(payment.timestamp);
    if (fee === "unknown") {
      undecidedDays.push(day);
      continue;
    }
    dayOf(day).owed += fee.keptSats;
    if (fee.releasedSats === "unknown") {
      const release = releaseOf(payment.timestamp, context.splits.splitReleases);
      if (release !== null) undecidedDays.push(feeDayOf(release.at));
    } else if (fee.releasedAt !== null) {
      dayOf(feeDayOf(fee.releasedAt)).owed += fee.releasedSats;
    }
  }
  const first = firstOpenFeeDay(subject, lastFeeDaySent(payments, key, walletId));
  const today = feeDayOf(now);
  const open = [...days]
    .filter(([day, { owed, paid }]) => day >= first && owed > paid)
    .map(([day, { owed, paid, seq }]): FeeDay => ({ day, dueSats: owed - paid, seq }))
    .sort((a, b) => a.day - b.day);
  const due = open.filter(({ seq }) => seq < FEE_MAX_TRANSFERS_PER_DAY);
  const waiting = undecidedDays.filter((day) => day >= first);
  const recent = waiting.filter((day) => today - day < FEE_LOOKBACK_DAYS);
  return {
    dueSats: due.reduce((total, { dueSats }) => total + dueSats, 0n),
    undecided: recent.length > 0,
    plan(through) {
      if (due.length < open.length) {
        logFailure("A day of the fees is given up: too many transfers");
      }
      if (recent.length < waiting.length) {
        logFailure("Receipts are left without their fee: their origin was never read");
      }
      const last = through === "now" ? today : lastClosedFeeDay(now);
      return due.filter(({ day }) => day <= last).slice(0, FEE_MAX_DAYS_PER_RUN);
    }
  };
}
