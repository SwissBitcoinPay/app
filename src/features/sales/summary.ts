import type { ActivityBy, Fiat } from "@/features/activity/model";
import type { AmountUnit } from "@/features/settings/amount-unit-format";
import type { WalletPayment } from "@/lib/breez/types";
import { rescaleMinor, splitFiatShares, sumMinor } from "@/lib/terminal/amount";

import type { MinorAmount, Sale } from "./load";
import type { SalesBucket, SalesBuckets } from "./period";

/*
 * What "Statistics" shows of a period's sales (load.ts), added up without any read: integer sats and
 * integer minor units only. The total, its cells and its shares count the sales paid in bitcoin;
 * those paid by bank card stay apart, as their money is in Stripe and they are known over a month
 * only.
 */

/** A share of the total: its amount in the summary's unit, and its percentage (percentages). */
export type Share<Key> = { key: Key; amount: bigint; percent: number };

/** How a sale was paid: the wallet's networks, `other` for what tells none (the v2 history). */
export const PAYMENT_METHODS = ["lightning", "bitcoin", "spark", "other"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/**
 * Who took a sale: the owner, an employee or an assistant, anything of "Integrations" (a payment
 * page included), or nobody named.
 */
export type Seller =
  | Exclude<ActivityBy, { kind: "integration" | "page" }>
  | { kind: "integrations" }
  | { kind: "none" };

/** Where a sale was made; an integration without a name when nothing tells which. */
export type Origin =
  | { kind: "pos" }
  | { kind: "link" }
  | { kind: "page" }
  | { kind: "integration"; by: Extract<ActivityBy, { kind: "integration" }> | null };

export type SalesSummary = {
  /**
   * What the amounts are written in: the merchant's currency (minor units of `digits` decimals), or
   * sats, when they are shown first or when a sale has no value in the currency.
   */
  unit: AmountUnit;
  currency: string;
  digits: number;
  count: number;
  total: bigint;
  totalSats: bigint;
  /** The total in the currency; null when a sale has no value in it (`unvalued`). */
  totalMinor: bigint | null;
  /** The sales whose value is not known, null when there are none. */
  unvalued: { count: number; sats: bigint } | null;
  /** The chart's cells, the oldest first. */
  cells: (SalesBucket & { amount: bigint; count: number })[];
  methods: Share<PaymentMethod>[];
  sellers: Share<Seller>[];
  origins: Share<Origin>[];
  /** The sales paid by bank card, a sum a currency; null when none is known. */
  cardApart: { count: number; sums: (MinorAmount & { currency: string })[] } | null;
  /** Those of the period are not known: to be told so, never as none. */
  cardUnknown: boolean;
};

/**
 * The percentage of each of `amounts` in their sum: integers that add up to 100, those cut the most
 * getting the units left (largest remainder). 0 for a share under 1 % that gets none, and for all
 * when the sum is 0.
 */
export function percentages(amounts: readonly bigint[]): number[] {
  const total = amounts.reduce((sum, amount) => sum + amount, 0n);
  if (total === 0n) return amounts.map(() => 0);
  const percents = amounts.map((amount) => Number((amount * 100n) / total));
  const left = 100 - percents.reduce((sum, percent) => sum + percent, 0);
  const cut = amounts
    .map((amount, index) => ({ index, rest: (amount * 100n) % total }))
    .sort((a, b) => (a.rest === b.rest ? a.index - b.index : a.rest > b.rest ? -1 : 1));
  for (const { index } of cut.slice(0, left)) percents[index]!++;
  return percents;
}

/** Amounts added up by what they are for, in the order first met. */
class Tally<Key> {
  private readonly sums = new Map<string, { key: Key; amount: bigint }>();

  add(id: string, key: Key, amount: bigint): void {
    this.sums.set(id, { key, amount: (this.sums.get(id)?.amount ?? 0n) + amount });
  }

  /** The shares that are not empty, by `rank` (the lowest first), then the largest first. */
  shares(rank: (key: Key) => number): Share<Key>[] {
    const sums = [...this.sums.values()]
      .filter(({ amount }) => amount > 0n)
      .sort(
        (a, b) =>
          rank(a.key) - rank(b.key) || (a.amount === b.amount ? 0 : a.amount > b.amount ? -1 : 1)
      );
    const percents = percentages(sums.map(({ amount }) => amount));
    return sums.map((sum, index) => ({ ...sum, percent: percents[index]! }));
  }
}

const methodOf = (network: WalletPayment["network"]): PaymentMethod =>
  network === "unknown" ? "other" : network;

const SELLER_RANKS = { you: 0, member: 1, integrations: 2, none: 3 } as const;
const ORIGIN_RANKS = { pos: 0, link: 1, page: 2, integration: 3 } as const;

function sellerOf(by: ActivityBy | null): Seller {
  if (by === null) return { kind: "none" };
  return by.kind === "integration" || by.kind === "page" ? { kind: "integrations" } : by;
}

function originOf({ item }: Sale["row"]): Origin {
  if (item.source === "link" || item.source === "page") return { kind: item.source };
  if (item.source !== "integration") return { kind: "pos" };
  return { kind: "integration", by: item.by?.kind === "integration" ? item.by : null };
}

/**
 * `amount` of a sale among the networks of its payments received, by their sats (splitFiatShares:
 * the parts add up to it); all "other" when it has none.
 */
function byMethod({ item }: Sale["row"], amount: bigint): [PaymentMethod, bigint][] {
  const received = item.payments.filter(
    ({ direction, status }) => direction === "receive" && status === "completed"
  );
  const sats = received.map(({ amountSats }) => amountSats);
  const all = sats.reduce((sum, part) => sum + part, 0n);
  if (all === 0n) return [["other", amount]];
  // A sale's amount is always within a number's exact range, in minor units as in sats.
  return splitFiatShares(Number(amount), all, sats).map((part, index) => [
    methodOf(received[index]!.network),
    BigInt(part)
  ]);
}

/**
 * The summary of a period's sales. `currency` and `digits`: the merchant's currency, its decimals
 * (more when a sale was recorded with more: nothing is rounded). `unit`: what the device shows
 * first.
 */
export function summarize({
  sales,
  cardSales,
  buckets,
  currency,
  digits: currencyDigits,
  unit: shownFirst
}: {
  sales: readonly Sale[];
  cardSales: readonly Fiat[] | null;
  buckets: SalesBuckets;
  currency: string;
  digits: number;
  unit: AmountUnit;
}): SalesSummary {
  let value: MinorAmount = { minor: 0n, digits: currencyDigits };
  let totalSats = 0n;
  const unvalued = { count: 0, sats: 0n };
  for (const { row, value: own } of sales) {
    totalSats += row.sats;
    if (own) value = sumMinor([value, own]);
    else {
      unvalued.count++;
      unvalued.sats += row.sats;
    }
  }
  const { digits } = value;
  const totalMinor = unvalued.count > 0 ? null : value.minor;
  const unit = totalMinor === null ? "sats" : shownFirst;

  const cells = buckets.cells.map((cell) => ({ ...cell, amount: 0n, count: 0 }));
  const methods = new Tally<PaymentMethod>();
  const sellers = new Tally<Seller>();
  const origins = new Tally<Origin>();
  for (const { row, value: own } of sales) {
    // Rescaled up to the most digits met: always exact.
    const amount = unit === "fiat" && own ? rescaleMinor(own.minor, own.digits, digits)! : row.sats;
    const cell = cells[buckets.bucketOf(row.item.timestamp)]!;
    cell.amount += amount;
    cell.count++;
    for (const [method, part] of byMethod(row, amount)) methods.add(method, method, part);
    const seller = sellerOf(row.item.by);
    sellers.add(seller.kind === "member" ? `member:${seller.id}` : seller.kind, seller, amount);
    const origin = originOf(row);
    origins.add(
      origin.kind === "integration" ? `integration:${origin.by?.id ?? ""}` : origin.kind,
      origin,
      amount
    );
  }

  const cards = new Map<string, MinorAmount>();
  for (const fiat of cardSales ?? []) {
    const sum = cards.get(fiat.currency) ?? { minor: 0n, digits: fiat.digits };
    cards.set(fiat.currency, sumMinor([sum, { minor: BigInt(fiat.minor), digits: fiat.digits }]));
  }

  return {
    unit,
    currency,
    digits,
    count: sales.length,
    total: unit === "fiat" ? value.minor : totalSats,
    totalSats,
    totalMinor,
    unvalued: unvalued.count > 0 ? unvalued : null,
    cells,
    methods: methods.shares((method) => PAYMENT_METHODS.indexOf(method)),
    sellers: sellers.shares(({ kind }) => SELLER_RANKS[kind]),
    origins: origins.shares(({ kind }) => ORIGIN_RANKS[kind]),
    cardApart: cardSales?.length
      ? {
          count: cardSales.length,
          sums: [...cards].map(([code, sum]) => ({ ...sum, currency: code }))
        }
      : null,
    cardUnknown: cardSales === null
  };
}
