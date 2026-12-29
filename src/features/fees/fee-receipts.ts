import { FEE_MAX_TRANSFERS_PER_DAY } from "@/config/fees";
import { satsToFiatMinor } from "@/features/wallet/model";
import type { WalletPayment } from "@/lib/breez/types";
import { feeDayOf } from "@/lib/fees/fee-day";
import { feeTransferHead } from "@/lib/fees/fee-id";
import { FEE_NOTE } from "@/lib/fees/fee-invoice";
import type { PaymentRate } from "@/lib/rates/payment-rates";
import { currencyDigits } from "@/lib/terminal/amount";

/*
 * The fees sattle.me's own wallet receives (isFeeAccount), a transfer from each merchant's: told
 * from its other receipts, and added up by month. Pure.
 */

/**
 * Whether sattle.me's wallet received `payment` as fees: by its note, or without any (a transfer
 * that left without it, collect.ts) by its id, whose head names a day and a number (fee-id.ts). The
 * seal cannot be checked, the sender's key not being known here: another transfer's random id reads
 * as one about twice in a billion.
 */
export function isFeeReceipt(payment: WalletPayment): boolean {
  const { direction, network, status, amountSats, description, id, timestamp } = payment;
  if (direction !== "receive" || network !== "spark" || status !== "completed") return false;
  if (amountSats <= 0n) return false;
  if (description) return description === FEE_NOTE;
  const head = feeTransferHead(id);
  return (
    head !== null && head.seq < FEE_MAX_TRANSFERS_PER_DAY && head.day <= feeDayOf(timestamp) + 1
  );
}

/** `payments` told apart: the fees received, and the others. */
export function splitFeeReceipts(payments: readonly WalletPayment[]): {
  fees: WalletPayment[];
  others: WalletPayment[];
} {
  const fees: WalletPayment[] = [];
  const others: WalletPayment[] = [];
  for (const payment of payments) (isFeeReceipt(payment) ? fees : others).push(payment);
  return { fees, others };
}

/** The fees received in a calendar month, local to the device: at least one, the newest first. */
export type FeeMonth = { key: string; payments: WalletPayment[]; sats: bigint };

/** `receipts` by month, the newest first. */
export function feeMonths(receipts: readonly WalletPayment[]): FeeMonth[] {
  const months = new Map<string, FeeMonth>();
  for (const payment of [...receipts].sort((a, b) => b.timestamp - a.timestamp)) {
    const date = new Date(payment.timestamp * 1000);
    const key = `${date.getFullYear()}-${date.getMonth() + 1}`;
    const month = months.get(key) ?? { key, payments: [], sats: 0n };
    month.payments.push(payment);
    month.sats += payment.amountSats;
    months.set(key, month);
  }
  return [...months.values()];
}

/**
 * What `payments` were worth, each at the rate recorded at it (`rates`, by payment id); null when
 * one has none, or when they are in several currencies.
 */
export function feeReceiptsValue(
  payments: readonly WalletPayment[],
  rates: ReadonlyMap<string, PaymentRate>
): { minor: bigint; digits: number; currency: string } | null {
  const currency = payments[0] && rates.get(payments[0].id)?.currency;
  if (currency === undefined) return null;
  const digits = currencyDigits(currency);
  let minor = 0n;
  for (const { id, amountSats } of payments) {
    const rate = rates.get(id);
    if (rate?.currency !== currency) return null;
    minor += satsToFiatMinor(amountSats, digits, rate.rate);
  }
  return { minor, digits, currency };
}
