import type { ActivityItem } from "@/features/activity/model";
import type { Sale } from "@/features/sales/load";
import { salesBuckets } from "@/features/sales/period";
import { percentages, summarize, type SalesSummary } from "@/features/sales/summary";
import type { WalletPayment } from "@/lib/breez/types";

const DAYS = { first: "2026-12-10", last: "2026-12-11" };
const AT = Date.UTC(2026, 11, 10, 9) / 1000;

type Network = WalletPayment["network"];

function payment(sats: bigint, network: Network, over: Partial<WalletPayment> = {}): WalletPayment {
  return {
    id: `${network}-${sats}`,
    direction: "receive",
    status: "completed",
    amountSats: sats,
    feeSats: 0n,
    timestamp: AT,
    network,
    ...over
  };
}

/** A sale of `minor` cents (null: no value known) paid by `payments`. */
function sale(
  minor: bigint | null,
  payments: WalletPayment[],
  { digits = 2, sats, ...over }: Partial<ActivityItem> & { digits?: number } = {}
): Sale {
  const paid = sats ?? payments.reduce((sum, { amountSats }) => sum + amountSats, 0n);
  return {
    row: {
      item: {
        id: "sale",
        source: "pos",
        timestamp: AT,
        note: "",
        fiat: null,
        sats: paid,
        state: null,
        rest: null,
        by: { kind: "you" },
        payments,
        link: null,
        ...over
      },
      kind: "paid",
      sats: paid,
      feeSats: null
    },
    value: minor === null ? null : { minor, digits }
  };
}

const summaryOf = (
  sales: Sale[],
  over: Partial<Parameters<typeof summarize>[0]> = {}
): SalesSummary =>
  summarize({
    sales,
    cardSales: [],
    buckets: salesBuckets(DAYS),
    currency: "CHF",
    digits: 2,
    unit: "fiat",
    ...over
  });

describe("the total", () => {
  it("adds up each sale's value, its sats beside, in its day's cell", () => {
    const summary = summaryOf([
      sale(1005n, [payment(10_000n, "lightning")]),
      sale(2010n, [payment(20_000n, "spark")]),
      sale(5n, [payment(50n, "bitcoin")], { timestamp: AT + 86_400 })
    ]);
    expect(summary).toMatchObject({
      unit: "fiat",
      count: 3,
      total: 3020n,
      totalMinor: 3020n,
      totalSats: 30_050n,
      digits: 2,
      unvalued: null,
      cardApart: null,
      cardUnknown: false
    });
    expect(summary.cells.map(({ amount, count }) => [amount, count])).toEqual([
      [3015n, 2],
      [5n, 1]
    ]);
  });

  it("is exact past a number's range, and between amounts recorded with other decimals", () => {
    const large = 9_007_199_254_740_993n;
    const summary = summaryOf([
      sale(large, [], { sats: 1n }),
      sale(3n, [], { sats: 1n, digits: 0 }),
      sale(1n, [], { sats: 1n, digits: 3 })
    ]);
    expect(summary.digits).toBe(3);
    expect(summary.total).toBe(large * 10n + 3001n);
    expect(summary.cells[0]!.amount).toBe(summary.total);
  });

  it("is in sats when they are shown first, its value beside", () => {
    const summary = summaryOf([sale(1000n, [payment(10_000n, "lightning")])], { unit: "sats" });
    expect(summary).toMatchObject({
      unit: "sats",
      total: 10_000n,
      totalMinor: 1000n,
      unvalued: null
    });
    expect(summary.methods[0]!.amount).toBe(10_000n);
  });

  it("is in sats as soon as a sale has no value, never a total short of it", () => {
    const summary = summaryOf([
      sale(1000n, [payment(10_000n, "lightning")]),
      sale(null, [payment(700n, "lightning")]),
      sale(null, [payment(50n, "spark")])
    ]);
    expect(summary).toMatchObject({
      unit: "sats",
      total: 10_750n,
      totalMinor: null,
      unvalued: { count: 2, sats: 750n }
    });
  });

  it("is 0 without a sale, its cells empty and no share listed", () => {
    const summary = summaryOf([]);
    expect(summary).toMatchObject({ unit: "fiat", count: 0, total: 0n, totalSats: 0n });
    expect(summary.cells).toHaveLength(2);
    expect([summary.methods, summary.sellers, summary.origins]).toEqual([[], [], []]);
  });

  it("adds up a year of a busy shop", () => {
    const paid = sale(100n, [payment(1000n, "lightning")]);
    expect(summaryOf(Array.from({ length: 150_000 }, () => paid)).total).toBe(15_000_000n);
  });
});

describe("the sales paid by bank card", () => {
  const card = (minor: number, currency: string) => ({ minor, digits: 2, currency });

  it("stay out of the total, a sum a currency", () => {
    const summary = summaryOf([sale(1000n, [payment(10_000n, "lightning")])], {
      cardSales: [card(500, "CHF"), card(250, "EUR"), card(20, "CHF")]
    });
    expect(summary).toMatchObject({ count: 1, total: 1000n, cardUnknown: false });
    expect(summary.cardApart).toEqual({
      count: 3,
      sums: [
        { minor: 520n, digits: 2, currency: "CHF" },
        { minor: 250n, digits: 2, currency: "EUR" }
      ]
    });
  });

  it("are told unknown, never none, when the period is not read", () => {
    expect(summaryOf([], { cardSales: null })).toMatchObject({
      cardApart: null,
      cardUnknown: true
    });
  });
});

describe("the shares", () => {
  const amounts = (shares: { key: unknown; amount: bigint }[]) =>
    shares.map(({ key, amount }) => [key, amount]);

  it("split a sale paid on two networks by their sats, to the cent", () => {
    const summary = summaryOf([
      sale(
        1000n,
        [
          payment(10_000n, "bitcoin"),
          payment(20_000n, "lightning"),
          // Neither received nor done: no share of the sale.
          payment(99_000n, "spark", { direction: "send" }),
          payment(99_000n, "spark", { status: "failed" })
        ],
        { sats: 30_000n }
      )
    ]);
    expect(amounts(summary.methods)).toEqual([
      ["lightning", 667n],
      ["bitcoin", 333n]
    ]);
    expect(summary.methods.map(({ percent }) => percent)).toEqual([67, 33]);
  });

  it("tell what names no network as other, last", () => {
    const summary = summaryOf([
      sale(300n, [], { sats: 3000n, by: null }),
      sale(100n, [payment(1000n, "unknown")]),
      sale(50n, [payment(500n, "spark")])
    ]);
    expect(amounts(summary.methods)).toEqual([
      ["spark", 50n],
      ["other", 400n]
    ]);
  });

  it("tell who took the sales: you first, the integrations together and nobody last", () => {
    const paid = [payment(1000n, "lightning")];
    const member = (id: string, name: string) => ({ kind: "member", id, name }) as const;
    const integration = (id: string) => ({ kind: "integration", id, name: id }) as const;
    const summary = summaryOf([
      sale(1n, paid, { by: null }),
      sale(2n, paid, { by: integration("shop"), source: "integration" }),
      sale(3n, paid, { by: integration("till"), source: "integration" }),
      sale(4n, paid, { by: member("a", "Alice") }),
      sale(9n, paid, { by: member("b", "Alice") }),
      sale(1n, paid, { by: { kind: "you" }, source: "link" }),
      sale(4n, paid, { by: null, source: "integration" })
    ]);
    expect(amounts(summary.sellers)).toEqual([
      [{ kind: "you" }, 1n],
      [member("b", "Alice"), 9n],
      [member("a", "Alice"), 4n],
      [{ kind: "integrations" }, 5n],
      [{ kind: "none" }, 5n]
    ]);
    expect(amounts(summary.origins)).toEqual([
      [{ kind: "pos" }, 14n],
      [{ kind: "link" }, 1n],
      [{ kind: "integration", by: null }, 4n],
      [{ kind: "integration", by: integration("till") }, 3n],
      [{ kind: "integration", by: integration("shop") }, 2n]
    ]);
  });

  it("tell the payment pages' sales as an origin of their own, taken by the integrations", () => {
    const paid = [payment(1000n, "lightning")];
    const page = (id: string) => ({ by: { kind: "page", id, name: id }, source: "page" }) as const;
    const shop = { kind: "integration", id: "shop", name: "shop" } as const;
    const summary = summaryOf([
      sale(1n, paid),
      sale(2n, paid, page("workshop")),
      sale(3n, paid, page("entrance")),
      sale(7n, paid, { by: shop, source: "integration" })
    ]);
    expect(summary).toMatchObject({ count: 4, total: 13n });
    expect(amounts(summary.sellers)).toEqual([
      [{ kind: "you" }, 1n],
      [{ kind: "integrations" }, 12n]
    ]);
    expect(amounts(summary.origins)).toEqual([
      [{ kind: "pos" }, 1n],
      [{ kind: "page" }, 5n],
      [{ kind: "integration", by: shop }, 7n]
    ]);
  });
});

describe("the percentages", () => {
  it("add up to 100, those cut the most rounded up", () => {
    expect(percentages([1n, 1n, 1n])).toEqual([34, 33, 33]);
    expect(percentages([8249n, 1299n, 452n])).toEqual([82, 13, 5]);
  });

  it("leave a share under 1 % at 0, and all of them when there is nothing", () => {
    expect(percentages([99_900n, 100n])).toEqual([100, 0]);
    expect(percentages([0n, 0n])).toEqual([0, 0]);
    expect(percentages([])).toEqual([]);
  });
});
