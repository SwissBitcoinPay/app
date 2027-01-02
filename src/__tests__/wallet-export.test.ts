import i18n from "@/i18n";

import { legacyHistoryItems } from "@/features/activity/legacy-history";
import {
  ownerActivity,
  type ActivityItem,
  type DeclaredSale,
  type RecordedSale
} from "@/features/activity/model";
import {
  DEFAULT_COLUMNS,
  EXPORT_COLUMNS,
  exportCsv,
  needsValues,
  type ExportColumn
} from "@/features/wallet/export/csv";
import {
  btcText,
  plainMinor,
  plainRate,
  rateText,
  rowLabel,
  rowRemark
} from "@/features/wallet/export/describe";
import {
  SALE_SPAN_SECONDS,
  exportWindow,
  loadExportRows,
  saleHashesOf
} from "@/features/wallet/export/load";
import { glyphSize } from "@/features/wallet/export/PeriodChoice";
import {
  EXPORT_FIRST_DAY,
  PRESET_PERIODS,
  periodDays,
  periodGlyph,
  timeRange
} from "@/features/wallet/export/period";
import { fontFace } from "@/features/wallet/export/report-font-face";
import { reportFontFaces } from "@/features/wallet/export/report-fonts";
import type * as WebReportFonts from "@/features/wallet/export/report-fonts.web";
import { reportHtml } from "@/features/wallet/export/report-html";
import {
  exportRows,
  mtpSaleAmount,
  ownRate,
  recordedRate,
  rowRate,
  rowValue,
  shownRate,
  type ExportRow,
  type RateFraction,
  type RowValue,
  type ShownRate
} from "@/features/wallet/export/rows";
import { exportFileName, valuesOf } from "@/features/wallet/export/run";
import * as paymentRates from "@/features/wallet/payment-rates";
import { PAYMENTS_PAGE_SIZE, readWalletPayments } from "@/features/wallet/payments-history";
import type { Roster } from "@/features/team/roster";
import type { WalletPayment } from "@/lib/breez/types";
import { listWalletPaymentsPage } from "@/lib/breez/wallet";
import { legacyRowRef } from "@/lib/legacy-v2/history";
import { formatDate } from "@/lib/locale/date";
import type { MtpSaleRecord } from "@/lib/mtpelerin/sale-record";
import { receivedMinor } from "@/lib/mtpelerin/transfer-fee";
import type { PaymentRate } from "@/lib/rates/payment-rates";
import { BRIDGED_CURRENCIES, pointHourOf } from "@/lib/rates/sources";
import { rateToFraction } from "@/lib/terminal/amount";
import { fontAssets } from "@/theme/fonts";

import type * as FileSystemFake from "../../jest/expo-file-system";

jest.mock("../lib/breez/wallet", () => ({
  ...jest.requireActual("../lib/breez/wallet"),
  listWalletPaymentsPage: jest.fn()
}));

// The app's font files as expo-asset hands them over: a file of the cache per module (the fake
// file system), none for a module whose file cannot be read.
const mockFontFiles = new Map<unknown, string | null>();
jest.mock("expo-asset", () => ({
  Asset: {
    fromModule: (module: unknown) => ({
      downloadAsync: async () => {
        const localUri = mockFontFiles.get(module);
        if (localUri === undefined) throw new Error("No such asset");
        return { localUri };
      }
    })
  }
}));

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const listPage = jest.mocked(listWalletPaymentsPage);
const t = i18n.t.bind(i18n);

/** 24.10.2026 at 14:32 (UTC, the tests' time zone). */
const NOW = Date.UTC(2026, 9, 24, 14, 32) / 1000;

function payment(overrides: Partial<WalletPayment> = {}): WalletPayment {
  return {
    id: "p",
    direction: "receive",
    status: "completed",
    amountSats: 1000n,
    feeSats: 0n,
    timestamp: NOW - 3600,
    network: "lightning",
    paymentHash: "aa".repeat(32),
    ...overrides
  };
}

/** The rate recorded at `paid` (src/lib/rates/payment-rates.ts), in francs. */
function rateOf(paid: WalletPayment, rate: number): PaymentRate {
  return {
    payment: paid.id,
    at: paid.timestamp,
    currency: "CHF",
    hour: pointHourOf(paid.timestamp),
    rate
  };
}

function item(overrides: Partial<ActivityItem> = {}): ActivityItem {
  const timestamp = overrides.timestamp ?? NOW - 3600;
  return {
    id: "sale:1",
    source: "pos",
    timestamp,
    note: "Table 12",
    fiat: { minor: 1746, digits: 2, currency: "CHF" },
    sats: 17_460n,
    state: null,
    rest: null,
    by: { kind: "you" },
    payments: [payment({ timestamp, amountSats: overrides.sats ?? 17_460n })],
    link: null,
    ...overrides
  };
}

function row(overrides: Partial<ActivityItem> = {}): ExportRow {
  const [first] = exportRows([item(overrides)], { start: 0, end: NOW });
  if (!first) throw new Error("Not a line");
  return first;
}

/** The payment hash of the sending that paid a sale to Mt Pelerin. */
const SALE_HASH = "77".repeat(32);

/**
 * A sale to Mt Pelerin (sale-record.ts) of 2,213 sats wired at once: an order of 1.20 CHF, 1.00 CHF
 * of transfer fee taken from it (src/__tests__/activity-model.test.ts).
 */
const MTP_SALE: MtpSaleRecord = {
  paymentHash: SALE_HASH,
  at: NOW - 1802,
  orderId: "64a0c0de0000000000000006",
  shortId: "X7K2P9",
  sats: 2213n,
  received: { amount: { units: 120n, scale: 2 }, currency: "CHF" },
  rate: { units: 54231n, scale: 8 },
  fees: null,
  transferFeeMinor: 100,
  deferred: false,
  reference: "SALE SATTLE 16-11",
  oid: "o",
  account: { id: "a", iban: "CH9300762011623852957", currency: "CHF", label: null, holder: "J" }
};

/** The sending that paid it: its 2,213 sats and 10 sats of network fees. */
const SALE_PAYMENT = payment({
  id: "m",
  direction: "send",
  paymentHash: SALE_HASH,
  amountSats: 2213n,
  feeSats: 10n,
  timestamp: NOW - 1800,
  description: "1.2 CHF for 64a0c0de0000000000000006"
});

/** The line of a sending that paid `sale` (as ownerActivity tells it), none without one. */
function soldRow(
  sale: MtpSaleRecord | null = MTP_SALE,
  overrides: Partial<ActivityItem> = {}
): ExportRow {
  return row({
    id: `payment:${SALE_PAYMENT.id}`,
    source: "send",
    note: "",
    fiat: null,
    sats: SALE_PAYMENT.amountSats,
    by: null,
    timestamp: SALE_PAYMENT.timestamp,
    payments: [SALE_PAYMENT],
    ...(sale ? { mtpSale: sale } : {}),
    ...overrides
  });
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  listPage.mockReset();
});

describe("the period", () => {
  // Friday 24 October 2026.
  const today = new Date(2026, 9, 24, 14, 32);
  const custom = { first: "2026-10-03", last: "2026-10-09" };

  it("gives v2's presets, never past today", () => {
    expect(periodDays("thisMonth", today, custom)).toEqual({
      first: "2026-10-01",
      last: "2026-10-24"
    });
    expect(periodDays("lastMonth", today, custom)).toEqual({
      first: "2026-09-01",
      last: "2026-09-30"
    });
    expect(periodDays("thisYear", today, custom)).toEqual({
      first: "2026-01-01",
      last: "2026-10-24"
    });
    expect(periodDays("lastYear", today, custom)).toEqual({
      first: "2025-01-01",
      last: "2025-12-31"
    });
  });

  it("takes last month across a year, and its last day whatever its length", () => {
    expect(periodDays("lastMonth", new Date(2027, 0, 5), custom)).toEqual({
      first: "2026-12-01",
      last: "2026-12-31"
    });
    expect(periodDays("lastMonth", new Date(2028, 2, 31), custom)).toEqual({
      first: "2028-02-01",
      last: "2028-02-29"
    });
  });

  it("takes two days chosen only when they make a period", () => {
    expect(periodDays("custom", today, custom)).toEqual(custom);
    expect(periodDays("custom", today, { first: "2026-10-24", last: "2026-10-24" })).toEqual({
      first: "2026-10-24",
      last: "2026-10-24"
    });
    // The first after the last, the last after today, before Bitcoin's first block, not a day.
    expect(periodDays("custom", today, { first: "2026-10-10", last: "2026-10-09" })).toBeNull();
    expect(periodDays("custom", today, { first: "2026-10-01", last: "2026-10-25" })).toBeNull();
    expect(periodDays("custom", today, { first: "2009-01-02", last: "2026-01-02" })).toBeNull();
    expect(EXPORT_FIRST_DAY).toBe("2009-01-03");
    // A v2 account's history copied (src/features/migration/history-import.ts): years before v3.
    expect(periodDays("custom", today, { first: "2023-01-01", last: "2024-12-31" })).toEqual({
      first: "2023-01-01",
      last: "2024-12-31"
    });
    expect(periodDays("custom", today, { first: EXPORT_FIRST_DAY, last: "2026-01-02" })).toEqual({
      first: EXPORT_FIRST_DAY,
      last: "2026-01-02"
    });
    expect(periodDays("custom", today, { first: "2026-02-30", last: "2026-03-02" })).toBeNull();
    expect(periodDays("custom", today, { first: "2026-1-1", last: "2026-03-02" })).toBeNull();
  });

  it("writes on each preset's page its month's short name or its year, in the device's locale", () => {
    const glyphs = (languageTag: string) =>
      PRESET_PERIODS.map((period) =>
        periodGlyph(period, periodDays(period, today, custom), languageTag)
      );
    expect(glyphs("en-CH")).toEqual(["OCT", "SEPT", "2026", "2025"]);
    expect(glyphs("de-CH")).toEqual(["OKT", "SEP", "2026", "2025"]);
    // A tag the engine refuses: the default locale's, never a throw (the sheet renders it).
    expect(() => glyphs("en-US@posix")).not.toThrow();
  });

  it("fits the longest month names of the app's languages on their page", () => {
    // Up to 4 characters, and a year: their own size.
    expect(glyphSize("OCT.", false)).toBe(10.5);
    expect(glyphSize("2026", true)).toBe(11.5);
    // Finnish "TOUKO" and "MARRAS" (39 and 45.7 pt at 10.5): down to the page's 37 pt.
    expect(glyphSize("TOUKO", false) * (39 / 10.5)).toBeLessThanOrEqual(37);
    expect(glyphSize("MARRAS", false) * (45.7 / 10.5)).toBeLessThanOrEqual(37);
    expect(glyphSize("", false)).toBe(10.5);
    // A year the device's locale writes longer ("2026年"): smaller too, never cut.
    expect(glyphSize("2026年", true)).toBeLessThan(11.5);
  });

  it("covers its days from the first midnight to the last second of the last day", () => {
    expect(timeRange({ first: "2026-10-01", last: "2026-10-31" })).toEqual({
      start: Date.UTC(2026, 9, 1) / 1000,
      end: Date.UTC(2026, 10, 1) / 1000 - 1
    });
  });
});

describe("the lines", () => {
  const range = { start: NOW - 86_400, end: NOW };

  it("keeps the rows done of the period, the oldest first, sent ones negative with their fees", () => {
    const sent = item({
      id: "payment:s",
      source: "send",
      timestamp: NOW - 600,
      note: "",
      fiat: null,
      sats: 150_000n,
      by: null,
      payments: [
        payment({
          id: "s",
          direction: "send",
          amountSats: 150_000n,
          feeSats: 12n,
          timestamp: NOW - 600
        })
      ]
    });
    const received = item({
      id: "payment:r",
      source: "receive",
      timestamp: NOW - 1200,
      fiat: null,
      sats: 5000n
    });
    const paid = item({ id: "sale:a", timestamp: NOW - 1800 });
    const rows = exportRows(
      [
        sent,
        received,
        paid,
        item({ id: "link:open", source: "link", state: "open", sats: null, payments: [] }),
        item({ id: "sale:under", state: "underpaid" }),
        item({ id: "payment:f", source: "send", state: "failed" }),
        item({ id: "invoice:d", source: "link", state: "draft", sats: null, payments: [] }),
        // Out of the period, on both sides.
        item({ id: "sale:old", timestamp: range.start - 1 }),
        item({ id: "sale:new", timestamp: range.end + 1 })
      ],
      range
    );
    expect(rows.map((line) => [line.item.id, line.kind, line.sats, line.feeSats])).toEqual([
      ["sale:a", "paid", 17_460n, null],
      ["payment:r", "received", 5000n, null],
      ["payment:s", "sent", -150_000n, 12n]
    ]);
    // Its bounds are in it.
    expect(exportRows([item({ timestamp: range.start })], range)).toHaveLength(1);
    expect(exportRows([item({ timestamp: range.end })], range)).toHaveLength(1);
  });

  it('leaves out "Funds recovered": the merchant\'s own funds, whose sales are lines already', () => {
    const recovered = item({
      id: "payment:r",
      source: "recovered",
      note: "",
      fiat: null,
      sats: 49_000n,
      by: null
    });
    expect(
      exportRows([recovered, item()], { start: 0, end: NOW }).map(({ item: i }) => i.id)
    ).toEqual(["sale:1"]);
  });

  it("leaves out a paid link whose payments were not read: another period's line", () => {
    expect(exportRows([item({ id: "link:x", source: "link", payments: [] })], range)).toEqual([]);
  });

  it("makes no statement while a sale seen paid on-chain is not in the wallet yet", () => {
    expect(() =>
      exportRows([item({ sats: null, payments: [], pendingCredit: "other" })], range)
    ).toThrow(expect.objectContaining({ failure: "receiving" }));
  });

  it("adds up a sending's fees of its completed payments only", () => {
    const line = row({
      source: "send",
      fiat: null,
      sats: 100n,
      payments: [
        payment({ id: "a", direction: "send", feeSats: 3n }),
        payment({ id: "b", direction: "send", feeSats: 5n }),
        payment({ id: "c", direction: "send", feeSats: 7n, status: "failed" })
      ]
    });
    expect(line.feeSats).toBe(8n);
  });
});

describe("the values", () => {
  it("takes a sale's own amount, its payment's rate beside it", () => {
    const line = row();
    expect(rowValue(line, new Map())).toEqual({
      minor: 1746n,
      currency: "CHF",
      digits: 2,
      feeMinor: null,
      own: true,
      rate: null,
      // Its own price: 17.46 CHF for 17,460 sats.
      shown: { scaled: 10_000_000n, decimals: 2, currency: "CHF" }
    });
    const recorded = rateOf(line.item.payments[0]!, 69_400);
    expect(rowValue(line, new Map([["p", recorded]]))).toMatchObject({
      minor: 1746n,
      rate: recorded
    });
  });

  it("values sats at the rate recorded at their payment, rounded to the nearest cent", () => {
    // 12,345 sats at 69,400 CHF: 8.567... CHF.
    const line = row({ source: "receive", fiat: null, sats: 12_345n });
    const recorded = rateOf(line.item.payments[0]!, 69_400);
    expect(rowValue(line, new Map([["p", recorded]]))).toEqual({
      minor: 857n,
      currency: "CHF",
      digits: 2,
      feeMinor: null,
      own: false,
      rate: recorded,
      shown: { scaled: 6_940_000n, decimals: 2, currency: "CHF" }
    });
    // Another payment's rate is not its own: bitcoin only.
    expect(rowValue(line, new Map([["other", { ...recorded, payment: "other" }]]))).toBeNull();
    // In the currency recorded, with its decimals.
    const yen = { ...recorded, currency: "JPY", rate: 10_000_000 };
    expect(rowValue(line, new Map([["p", yen]]))).toMatchObject({
      minor: 1235n,
      currency: "JPY",
      digits: 0
    });
  });

  it("keeps a sale typed in another currency in it", () => {
    const line = row({ fiat: { minor: 2000, digits: 2, currency: "EUR" }, sats: 30_000n });
    const recorded = rateOf(line.item.payments[0]!, 100_000);
    expect(rowValue(line, new Map([["p", recorded]]))).toMatchObject({
      minor: 2000n,
      currency: "EUR",
      own: true,
      rate: recorded
    });
  });

  it("values a sale typed in sats or BTC as a transfer: its sats at its payment's rate, never in SAT", () => {
    // Its row as the activity makes it (saleFiatOf): its sats alone, its amount in SATS_CURRENCY.
    const fiat = { minor: 12_345, digits: 0, currency: "SAT" };
    const paid = payment({ amountSats: 12_345n });
    const declared: DeclaredSale = { author: "s1", fiat, note: "Table 4" };
    const recorded: RecordedSale = {
      paymentHash: paid.paymentHash!,
      fiat,
      note: "Table 4",
      sats: 12_345n,
      createdAt: paid.timestamp - 60,
      expiresAt: paid.timestamp + 540,
      paidAt: paid.timestamp,
      sale: "s1",
      underpaid: null,
      by: null
    };
    const [made] = ownerActivity({
      payments: [paid],
      declarations: new Map([[paid.paymentHash!, [declared]]]),
      links: [],
      sales: [recorded],
      now: NOW
    });
    expect(made).toMatchObject({ source: "pos", fiat: null, sats: 12_345n });
    const [line] = exportRows([made!], { start: 0, end: NOW });
    // 12,345 sats at 69,400 CHF: 8.567... CHF, as a transfer's (not its own amount).
    const recordedRate = rateOf(paid, 69_400);
    const value = rowValue(line!, new Map([["p", recordedRate]]));
    expect(value).toEqual({
      minor: 857n,
      currency: "CHF",
      digits: 2,
      feeMinor: null,
      own: false,
      rate: recordedRate,
      shown: { scaled: 6_940_000n, decimals: 2, currency: "CHF" }
    });
    // Neither an amount nor a currency entered: no "SAT" anywhere.
    const csv = exportCsv([line!], [value], {
      columns: [
        "bitcoinAmount",
        "fiatAmount",
        "originalAmount",
        "originalCurrency",
        "originalPrice"
      ],
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    });
    expect(csv.slice(1).split("\r\n")[1]).toBe("0,00012345;8,57;;;");
    expect(csv).not.toMatch(/\bSAT\b/);
  });

  it("signs a sending negative, its fees at the same rate", () => {
    const line = row({
      source: "send",
      fiat: null,
      sats: 150_000n,
      payments: [payment({ direction: "send", amountSats: 150_000n, feeSats: 1840n })]
    });
    const rates = new Map([["p", rateOf(line.item.payments[0]!, 100_000)]]);
    expect(rowValue(line, rates)).toMatchObject({ minor: -15_000n, feeMinor: 184n });
    const free = row({
      source: "send",
      fiat: null,
      sats: 10n,
      payments: [payment({ direction: "send", amountSats: 10n, feeSats: 0n })]
    });
    expect(rowValue(free, rates)?.feeMinor).toBe(0n);
  });

  it("takes the rate of the line's latest payment done", () => {
    const first = payment({ id: "a", timestamp: NOW - 7200 });
    const latest = payment({ id: "b", timestamp: NOW - 3600 });
    const failed = payment({ id: "c", timestamp: NOW - 60, status: "failed" });
    const line = row({ source: "link", fiat: null, payments: [failed, latest, first] });
    const rates = new Map(
      [first, latest, failed].map((each) => [each.id, rateOf(each, 100_000)] as const)
    );
    expect(rowRate(line, rates)?.payment).toBe("b");
  });

  it("asks no relay when no line was paid", async () => {
    await expect(valuesOf([])).resolves.toEqual([]);
  });
});

describe("the price written beside a value", () => {
  const SATS_PER_BTC = 100_000_000n;
  /** `a / b` rounded half up (a ≥ 0, b > 0). */
  const halfUp = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);
  /** What a reader makes of `sats` at `price`: minor units, rounded half up. */
  const product = (sats: bigint, price: ShownRate, digits: number) =>
    halfUp(
      sats * price.scaled * 10n ** BigInt(digits),
      SATS_PER_BTC * 10n ** BigInt(price.decimals)
    );
  const sale = (minor: number, digits: number, currency: string, sats: bigint) =>
    row({ fiat: { minor, digits, currency }, sats });

  it("takes a sale's own price, its amount over its sats, with its currency's decimals", () => {
    // 50.00 CHF for 100,263 sats: 49,868.84 CHF, which makes 50.00 again.
    expect(ownRate(sale(5000, 2, "CHF", 100_263n))).toEqual({
      scaled: 4_986_884n,
      decimals: 2,
      currency: "CHF"
    });
    // A sale typed in euros: its price in euros.
    expect(ownRate(sale(5000, 2, "EUR", 107_500n))).toEqual({
      scaled: 4_651_163n,
      decimals: 2,
      currency: "EUR"
    });
    // Without decimals (JPY), and with three (KWD).
    expect(ownRate(sale(1500, 0, "JPY", 9_999n))).toEqual({
      scaled: 15_001_500n,
      decimals: 0,
      currency: "JPY"
    });
    expect(ownRate(sale(15_250, 3, "KWD", 50_000n))).toEqual({
      scaled: 30_500_000n,
      decimals: 3,
      currency: "KWD"
    });
    // A line without an amount typed has none of its own.
    expect(ownRate(row({ source: "receive", fiat: null }))).toBeNull();
  });

  it("adds a decimal above 1 BTC only when its currency's do not make the amount again", () => {
    // 296,912.34 CHF for 3.12345678 BTC: 95,058.89 makes 296,912.33, 95,058.892 the amount.
    const big = ownRate(sale(29_691_234, 2, "CHF", 312_345_678n))!;
    expect(big).toEqual({ scaled: 95_058_892n, decimals: 3, currency: "CHF" });
    expect(product(312_345_678n, big, 2)).toBe(29_691_234n);
    expect(product(312_345_678n, { ...big, scaled: 9_505_889n, decimals: 2 }, 2)).toBe(29_691_233n);
    // 1.25 BTC for 118,765.43 CHF: its two decimals are enough.
    expect(ownRate(sale(11_876_543, 2, "CHF", 125_000_000n))).toMatchObject({ decimals: 2 });
  });

  it("takes the share received of a sale accepted short", () => {
    // 3.06 of its 5.00 CHF, for the 30,000 sats received (applyAcceptances).
    const accepted = row({
      fiat: { minor: 306, digits: 2, currency: "CHF" },
      sats: 30_000n,
      acceptance: {
        status: "accepted",
        received: 30_000n,
        due: 49_000n,
        at: NOW - 1800,
        fiat: { minor: 500, digits: 2, currency: "CHF" }
      }
    });
    expect(rowValue(accepted, new Map())?.shown).toEqual({
      scaled: 1_020_000n,
      decimals: 2,
      currency: "CHF"
    });
  });

  it("tells none without sats or without an amount", () => {
    expect(ownRate(sale(0, 2, "CHF", 1000n))).toBeNull();
    expect(ownRate(sale(1000, 2, "CHF", 0n))).toBeNull();
    expect(shownRate(0n, 100n, 2, { numerator: 1n, denominator: 1n }, "CHF")).toBeNull();
    expect(shownRate(100n, 0n, 2, { numerator: 1n, denominator: 1n }, "CHF")).toBeNull();
  });

  it("writes a price recorded with its currency's decimals, more only when needed", () => {
    // 12,345 sats at 69,400.123 CHF: 8.57 CHF, which 69,400.12 makes again.
    const transfer = row({ source: "receive", fiat: null, sats: 12_345n });
    const at = (rate: number, currency = "CHF") =>
      rowValue(
        transfer,
        new Map([["p", { ...rateOf(transfer.item.payments[0]!, rate), currency }]])
      );
    expect(at(69_400.123)?.shown).toEqual({ scaled: 6_940_012n, decimals: 2, currency: "CHF" });
    // In yen: no decimals.
    expect(at(10_000_000.4, "JPY")?.shown).toEqual({
      scaled: 10_000_000n,
      decimals: 0,
      currency: "JPY"
    });
    // A product near a half of a cent needs more: 0.01 BTC at 71,011.4951 CHF is 710.114951 CHF,
    // 710.11, where 71,011.50 would make 710.115, 710.12 (half up): 71,011.495 makes 710.11.
    const near = row({ source: "receive", fiat: null, sats: 1_000_000n });
    const value = rowValue(near, new Map([["p", rateOf(near.item.payments[0]!, 71_011.4951)]]))!;
    expect(value.minor).toBe(71_011n);
    expect(value.shown).toEqual({ scaled: 71_011_495n, decimals: 3, currency: "CHF" });
    expect(product(1_000_000n, value.shown!, 2)).toBe(71_011n);
    // A sending's price: its sats unsigned.
    const sending = row({
      source: "send",
      fiat: null,
      sats: 150_000n,
      payments: [payment({ direction: "send", amountSats: 150_000n })]
    });
    expect(
      rowValue(sending, new Map([["p", rateOf(sending.item.payments[0]!, 100_000)]]))?.shown
    ).toEqual({ scaled: 10_000_000n, decimals: 2, currency: "CHF" });
    // Without a rate recorded: no value, no price.
    expect(rowValue(transfer, new Map())).toBeNull();
    // A value of nothing (1 sat at 100 CHF): no price told.
    const dust = row({ source: "receive", fiat: null, sats: 1n });
    expect(rowValue(dust, new Map([["p", rateOf(dust.item.payments[0]!, 100)]]))).toMatchObject({
      minor: 0n,
      shown: null
    });
  });

  it("always makes the amount again, with the fewest decimals that do", () => {
    // A fixed sequence of draws (xorshift): the same every run.
    let state = 0x2545f4914f6cdd1dn;
    const next = (below: bigint) => {
      state ^= (state << 13n) & 0xffffffffffffffffn;
      state ^= state >> 7n;
      state ^= (state << 17n) & 0xffffffffffffffffn;
      return state % below;
    };
    const fewest = (
      sats: bigint,
      minor: bigint,
      digits: number,
      exact: RateFraction,
      price: ShownRate
    ) => {
      expect(product(sats, price, digits)).toBe(minor);
      if (price.decimals === digits) return;
      // A decimal fewer would not make it.
      const scale = 10n ** BigInt(price.decimals - 1);
      const fewer = {
        ...price,
        scaled: halfUp(exact.numerator * scale, exact.denominator),
        decimals: price.decimals - 1
      };
      expect(product(sats, fewer, digits)).not.toBe(minor);
    };
    for (let draw = 0; draw < 3000; draw++) {
      const digits = [0, 2, 3][Number(next(3n))]!;
      // Up to 21 million BTC, a third of the draws below 1 BTC.
      const sats = 1n + (draw % 3 === 0 ? next(SATS_PER_BTC) : next(2_100_000_000_000_000n));
      // A sale's own price: an amount near what its sats were worth (1,000 to 200,000 a BTC).
      const price = 1_000n + next(199_000n);
      const minor = 1n + (sats * price * 10n ** BigInt(digits)) / SATS_PER_BTC;
      const own = { numerator: minor * SATS_PER_BTC, denominator: sats * 10n ** BigInt(digits) };
      const shown = shownRate(sats, minor, digits, own, "XXX");
      expect(shown).not.toBeNull();
      fewest(sats, minor, digits, own, shown!);
      // Below 1 BTC: never a decimal more; above, at most 8.
      if (sats < SATS_PER_BTC) expect(shown!.decimals).toBe(digits);
      expect(shown!.decimals).toBeLessThanOrEqual(digits + 8);
      // A price recorded, a float of up to 8 decimals read as its digits.
      const rate = Number(price) + Number(next(100_000_000n)) / 1e8;
      const exact = rateToFraction(rate);
      const valued = halfUp(
        sats * exact.numerator * 10n ** BigInt(digits),
        SATS_PER_BTC * exact.denominator
      );
      if (valued === 0n) continue;
      const recorded = shownRate(sats, valued, digits, exact, "XXX");
      expect(recorded).not.toBeNull();
      fewest(sats, valued, digits, exact, recorded!);
    }
  });

  it("gives the v2 history its own prices: a sale's, else the v2 server's", async () => {
    const read = jest.spyOn(paymentRates, "readPaymentRates");
    const items = legacyHistoryItems([
      {
        ref: legacyRowRef("sale-1"),
        kind: "sale",
        channel: "pos",
        at: NOW - 600,
        sats: 52_000n,
        fiat: { minor: 5000, digits: 2, currency: "CHF" },
        note: "",
        rate: { price: 96_000, currency: "CHF" }
      },
      {
        ref: legacyRowRef("payout-1"),
        kind: "withdraw",
        channel: null,
        at: NOW - 300,
        sats: 250_000n,
        fiat: null,
        note: "",
        rate: { price: 95_432.1, currency: "CHF" }
      }
    ]);
    const lines = exportRows(items, { start: 0, end: NOW });
    // No payment of the wallet among them: values all the same, without reading any relay.
    const values = await valuesOf(lines);
    expect(read).not.toHaveBeenCalled();
    expect(values).toEqual([
      expect.objectContaining({
        minor: 5000n,
        own: true,
        shown: { scaled: 9_615_385n, decimals: 2, currency: "CHF" }
      }),
      expect.objectContaining({
        minor: -23_858n,
        own: false,
        shown: { scaled: 9_543_210n, decimals: 2, currency: "CHF" }
      })
    ]);
    read.mockRestore();
  });
});

describe("the amounts written", () => {
  it("writes minor units and sats exactly, never through a float", () => {
    expect(plainMinor(123_456n, 2, ",")).toBe("1234,56");
    expect(plainMinor(-5n, 2, ".")).toBe("-0.05");
    expect(plainMinor(1200n, 0, ",")).toBe("1200");
    // Beyond a float's exact range: every digit kept.
    expect(plainMinor(2_100_000_000_000_001n, 8, ".")).toBe("21000000.00000001");
    expect(btcText(150_000n, "fr-CH", true)).toBe("+0,00150000 BTC");
    expect(btcText(-123_456_789n, "en-US", true)).toBe("−1.23456789 BTC");
    expect(btcText(0n, "en-US", true)).toBe("0.00000000 BTC");
    // A price: its whole part grouped to read, plain for a spreadsheet, every decimal kept.
    const price = { scaled: 9_505_889_200_000_001n, decimals: 11, currency: "CHF" };
    expect(rateText(price, "en-US")).toBe("95,058.89200000001");
    expect(rateText({ scaled: 4_986_884n, decimals: 2, currency: "CHF" }, "en-US")).toBe(
      "49,868.84"
    );
    expect(rateText({ scaled: 15_001_500n, decimals: 0, currency: "JPY" }, "en-US")).toBe(
      "15,001,500"
    );
    expect(plainRate(price, ",")).toBe("95058,89200000001");
    expect(plainRate({ scaled: 15_001_500n, decimals: 0, currency: "JPY" }, ".")).toBe("15001500");
  });

  it("names a line by its invoice, its note, or what the wallet tells of a transfer", () => {
    expect(
      rowLabel(
        row({
          source: "link",
          invoice: {
            id: "i",
            number: "2026-0042",
            recipient: "Smith Ltd",
            status: "sent",
            dueDate: null
          }
        }),
        t,
        "en-US"
      )
    ).toBe("2026-0042 · Smith Ltd");
    expect(rowLabel(row(), t, "en-US")).toBe("Table 12");
    expect(rowLabel(row({ note: "" }), t, "en-US")).toBe("");
    const transfer = (overrides: Partial<WalletPayment>) =>
      row({ source: "receive", note: "", fiat: null, payments: [payment(overrides)] });
    expect(rowLabel(transfer({ lightningAddress: "bakehouse@wallet.example" }), t, "en-US")).toBe(
      "bakehouse@wallet.example"
    );
    expect(rowLabel(transfer({ network: "bitcoin", paymentHash: undefined }), t, "en-US")).toBe(
      "Deposit"
    );
    expect(rowLabel(transfer({}), t, "en-US")).toBe("");
    // A sending to a contact: its name as it was then, before what the wallet tells.
    const contact = {
      payment: "p",
      contact: "0f".repeat(16),
      label: "Alice",
      icon: "user",
      color: "lagoon",
      at: 0
    };
    const toContact = (overrides: Partial<WalletPayment>) => {
      const line = transfer(overrides);
      return { ...line, item: { ...line.item, source: "send" as const, contact } };
    };
    expect(rowLabel(toContact({ lightningAddress: "alice@wallet.example" }), t, "en-US")).toBe(
      "Alice · alice@wallet.example"
    );
    expect(rowLabel(toContact({}), t, "en-US")).toBe("Alice");
  });

  it("names the file after the business and the period, in characters files take", () => {
    const days = { first: "2026-10-01", last: "2026-10-31" };
    expect(exportFileName("Fine Bakery", days, "csv")).toBe(
      "Fine-Bakery_2026-10-01_2026-10-31.csv"
    );
    expect(exportFileName("Müller “Zürich” / Kraków", days, "pdf")).toBe(
      "Müller-Zürich-Kraków_2026-10-01_2026-10-31.pdf"
    );
    expect(exportFileName("../..", days, "pdf")).toBe("export_2026-10-01_2026-10-31.pdf");
  });
});

describe("the CSV", () => {
  const sale = row({ note: '=HYPERLINK("https://evil")', timestamp: NOW - 3600 });
  const sent = row({
    id: "payment:s",
    source: "send",
    note: "",
    fiat: null,
    sats: 150_000n,
    by: null,
    timestamp: NOW - 60,
    payments: [
      payment({
        id: "s",
        direction: "send",
        amountSats: 150_000n,
        feeSats: 12n,
        network: "bitcoin",
        paymentHash: undefined,
        txId: "8e2d6b3a"
      })
    ]
  });
  const chf = (minor: bigint, at: ExportRow, feeMinor: bigint | null): RowValue => ({
    minor,
    currency: "CHF",
    digits: 2,
    feeMinor,
    own: feeMinor === null,
    rate: rateOf(at.item.payments[0]!, 69_400.123),
    shown: { scaled: 6_940_012n, decimals: 2, currency: "CHF" }
  });
  const values: RowValue[] = [chf(1746n, sale, null), chf(-10_410n, sent, 1n)];

  it("writes v2's columns in its order, in the device's locale, each formula made inert", () => {
    const csv = exportCsv([sale, sent], values, {
      columns: [...EXPORT_COLUMNS].reverse(),
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    });
    expect(csv.startsWith("﻿")).toBe(true);
    expect(csv.endsWith("\r\n")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe(
      "Date and time;Description;Source;By;Payment type;Reference;Amount in BTC;Fees in BTC;" +
        "Amount in CHF;Fees in CHF;Amount entered;Currency entered;Price in the currency entered;" +
        "Bitcoin price in CHF;Remark"
    );
    // A note that starts as a formula stays text, quoted for its quote marks.
    expect(lines[1]).toBe(
      `24.10.2026 13:32;"'=HYPERLINK(""https://evil"")";Point of sale;You;Lightning;${"aa".repeat(32)};` +
        "0,00017460;;17,46;;17,46;CHF;100000,00;69400,12;"
    );
    // Negative amounts stay numbers: never made inert.
    expect(lines[2]).toBe(
      "24.10.2026 14:31;Withdrawal;Sent;;Bitcoin;8e2d6b3a;-0,00150000;0,00000012;-104,10;0,01;;;;69400,12;"
    );
    expect(lines[3]).toBe("");
  });

  it("separates by commas where the decimal separator is a point, quoting what holds one", () => {
    const csv = exportCsv([sale], [values[0]!], {
      columns: ["dateAndTime", "bitcoinAmount", "fiatAmount"],
      currency: "CHF",
      digits: 2,
      languageTag: "de-CH",
      t
    });
    expect(csv.slice(1).split("\r\n")[1]).toBe('"24.10.2026, 13:32",0.00017460,17.46');
  });

  it("leaves a value not known empty, never 0", () => {
    const csv = exportCsv([sale], [null], {
      columns: ["bitcoinAmount", "fiatAmount", "bitcoinPrice"],
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    });
    expect(csv.slice(1).split("\r\n")[1]).toBe("0,00017460;;");
  });

  it("writes the three decimals of a currency that has them", () => {
    // 0.330 OMR for 1,057 sats: 31,220.435 OMR per bitcoin.
    const rials = row({ fiat: { minor: 330, digits: 3, currency: "OMR" }, sats: 1057n });
    const csv = exportCsv([rials], [rowValue(rials, new Map())], {
      columns: ["fiatAmount", "originalAmount", "originalCurrency", "originalPrice"],
      currency: "OMR",
      digits: 3,
      languageTag: "fr-CH",
      t
    });
    expect(csv.slice(1).split("\r\n")[1]).toBe("0,330;0,330;OMR;31220,435");
  });

  it("tells a value in another currency in its own columns only", () => {
    const columns = [
      "fiatAmount",
      "fiatFees",
      "originalAmount",
      "originalCurrency",
      "originalPrice",
      "bitcoinPrice"
    ];
    const options = {
      columns: columns as ExportColumn[],
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    };
    // A sale typed in euros: its amount where it was typed, its own price in euros beside it
    // (20.00 EUR for 17,460 sats); no value in francs, but the price of bitcoin in francs recorded
    // at its payment, which converts its BTC.
    const euros = row({ fiat: { minor: 2000, digits: 2, currency: "EUR" } });
    const typed = rowValue(euros, new Map([["p", rateOf(euros.item.payments[0]!, 69_400)]]));
    expect(exportCsv([euros], [typed], options).slice(1).split("\r\n")[1]).toBe(
      ";;20,00;EUR;114547,54;69400,00"
    );
    // Its rate recorded with more decimals than francs have: the fewest that make its sats' value
    // in francs again (0.01 BTC at 71,011.4951 CHF: 710.11 CHF, at 71,011.495).
    const big = row({ fiat: { minor: 70_000, digits: 2, currency: "EUR" }, sats: 1_000_000n });
    const near = rowValue(big, new Map([["p", rateOf(big.item.payments[0]!, 71_011.4951)]]));
    expect(exportCsv([big], [near], options).slice(1).split("\r\n")[1]).toBe(
      ";;700,00;EUR;70000,00;71011,495"
    );
    // Without a rate recorded: none in francs.
    expect(
      exportCsv([euros], [rowValue(euros, new Map())], options)
        .slice(1)
        .split("\r\n")[1]
    ).toBe(";;20,00;EUR;114547,54;");
    // A transfer whose rate was recorded in euros (the account's currency then): nothing in francs.
    const transfer = row({ source: "receive", fiat: null, sats: 10_000n });
    const inEuros = { ...rateOf(transfer.item.payments[0]!, 60_000), currency: "EUR" };
    const value = rowValue(transfer, new Map([["p", inEuros]]));
    expect(value).toMatchObject({ minor: 600n, currency: "EUR" });
    expect(exportCsv([transfer], [value], options).slice(1).split("\r\n")[1]).toBe(";;;;;");
  });

  it("writes a value recorded with other decimals in the currency's own when exact, else its own", () => {
    const options = {
      columns: ["fiatAmount", "fiatFees"] as ExportColumn[],
      currency: "HUF",
      digits: 0,
      languageTag: "fr-CH",
      t
    };
    const huf = (minor: bigint, digits: number, feeMinor: bigint | null): RowValue => ({
      minor,
      currency: "HUF",
      digits,
      feeMinor,
      own: false,
      rate: null,
      shown: null
    });
    const line = (value: RowValue) => exportCsv([sale], [value], options).slice(1).split("\r\n")[1];
    // Recorded with 2 decimals (before HUF had none): 1 500,00 HUF is 1 500 HUF.
    expect(line(huf(150_000n, 2, 300n))).toBe("1500;3");
    // A fraction the currency cannot write: as recorded, never rounded nor left out.
    expect(line(huf(150_037n, 2, null))).toBe("1500,37;");
    // Its fees too: the amount and its fees with the same decimals.
    expect(line(huf(150_000n, 2, 37n))).toBe("1500,00;0,37");
    // With fewer decimals than the currency's: always exact.
    expect(
      exportCsv([sale], [huf(1500n, 0, null)], { ...options, digits: 2 }).split("\r\n")[1]
    ).toBe("1500,00;");
  });

  it("ticks v2's columns, the fees and the price of bitcoin by default", () => {
    const csv = exportCsv([], null, {
      columns: DEFAULT_COLUMNS,
      currency: "EUR",
      digits: 2,
      languageTag: "fr-CH",
      t
    });
    expect(csv).toBe(
      "﻿Date and time;Description;Source;Reference;Amount in BTC;Fees in BTC;Amount in EUR;" +
        "Fees in EUR;Bitcoin price in EUR;Remark\r\n"
    );
    // The price needs the lines' values; "Price in the currency entered" is the line's own.
    expect(needsValues(DEFAULT_COLUMNS)).toBe(true);
    expect(needsValues(["originalAmount", "originalCurrency", "originalPrice"])).toBe(false);
  });

  it("writes the price each value was made with, plain, in the merchant's currency only", () => {
    // 12,345 sats received at 69,400.123 CHF: 8.57 CHF, at 69,400.12 CHF.
    const transfer = row({ source: "receive", fiat: null, sats: 12_345n });
    const value = rowValue(
      transfer,
      new Map([["p", rateOf(transfer.item.payments[0]!, 69_400.123)]])
    );
    const big = row({
      fiat: { minor: 29_691_234, digits: 2, currency: "CHF" },
      sats: 312_345_678n
    });
    const lines = (languageTag: string, currency = "CHF") =>
      exportCsv([transfer, big], [value, rowValue(big, new Map())], {
        columns: ["bitcoinPrice"],
        currency,
        digits: 2,
        languageTag,
        t
      })
        .slice(1)
        .split("\r\n");
    // No grouping, the locale's decimal separator, a decimal more where the value needs it.
    expect(lines("fr-CH")).toEqual(["Bitcoin price in CHF", "69400,12", "95058,892", ""]);
    expect(lines("de-CH")).toEqual(["Bitcoin price in CHF", "69400.12", "95058.892", ""]);
    // Prices in francs have no place in the column of euros.
    expect(lines("fr-CH", "EUR")).toEqual(["Bitcoin price in EUR", "", "", ""]);
  });

  it("writes a sale's own price in the currency entered, from the line alone", () => {
    const options = {
      columns: ["originalAmount", "originalCurrency", "originalPrice"] as ExportColumn[],
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    };
    // 50.00 EUR for 107,500 sats, a sale of a shop in francs: 46,511.63 EUR for 1 BTC.
    const euros = row({ fiat: { minor: 5000, digits: 2, currency: "EUR" }, sats: 107_500n });
    // 17.46 CHF for 17,460 sats.
    const francs = row();
    const transfer = row({ source: "receive", fiat: null, sats: 10_000n });
    // No values read (no column in francs): the price is the line's own all the same.
    expect(exportCsv([euros, francs, transfer], null, options).slice(1).split("\r\n")).toEqual([
      "Amount entered;Currency entered;Price in the currency entered",
      "50,00;EUR;46511,63",
      "17,46;CHF;100000,00",
      ";;",
      ""
    ]);
  });
});

describe('the remark ("Remark")', () => {
  /**
   * An "Underpaid" sale the owner accepted: 30,000 of its 49,000 sats, its line at what it
   * received, 3.06 of its 5.00 CHF (applyAcceptances).
   */
  const ACCEPTED_AT = NOW - 1800;
  const accepted = row({
    fiat: { minor: 306, digits: 2, currency: "CHF" },
    sats: 30_000n,
    acceptance: {
      status: "accepted",
      received: 30_000n,
      due: 49_000n,
      at: ACCEPTED_AT,
      fiat: { minor: 500, digits: 2, currency: "CHF" }
    }
  });
  const TEXT =
    "Difference of 1,94 CHF / 0,00019000 BTC, accepted by the owner on 24.10.2026 at 14:02";

  it("tells the difference accepted, in the sale's currency and in BTC, when and by whom", () => {
    expect(rowRemark(accepted, t, "fr-CH")).toBe(TEXT);
    // A sale in sats alone: in BTC only.
    const inSats = row({
      fiat: null,
      sats: 30_000n,
      acceptance: {
        status: "accepted",
        received: 30_000n,
        due: 49_000n,
        at: ACCEPTED_AT,
        fiat: null
      }
    });
    expect(rowRemark(inSats, t, "fr-CH")).toBe(
      "Difference of 0,00019000 BTC, accepted by the owner on 24.10.2026 at 14:02"
    );
    // More received since it was accepted: the difference that is left.
    const more = row({ ...accepted.item, sats: 40_000n });
    expect(rowRemark(more, t, "fr-CH")).toBe(
      "Difference of 0,92 CHF / 0,00009000 BTC, accepted by the owner on 24.10.2026 at 14:02"
    );
    // Nothing to say of any other line.
    expect(rowRemark(row(), t, "fr-CH")).toBe("");
  });

  it("writes it in its column, the line at what was received", () => {
    const value = rowValue(accepted, new Map());
    expect(value).toMatchObject({ minor: 306n, currency: "CHF", own: true });
    const csv = exportCsv([accepted], [value], {
      columns: ["fiatAmount", "remark"],
      currency: "CHF",
      digits: 2,
      languageTag: "fr-CH",
      t
    });
    expect(csv.slice(1).split("\r\n")).toEqual(["Amount in CHF;Remark", `3,06;${TEXT}`, ""]);
  });

  it("gives the statement a column of remarks only when a line has one", () => {
    const options = {
      businessName: "Fine Bakery",
      days: { first: "2026-10-01", last: "2026-10-24" },
      currency: "CHF",
      digits: 2,
      language: "en",
      languageTag: "fr-CH",
      t,
      madeAt: new Date(NOW * 1000)
    };
    const plain = row({ id: "sale:2" });
    const without = reportHtml([plain], [rowValue(plain, new Map())], options);
    expect(without).not.toContain("Remark");
    const html = reportHtml(
      [plain, accepted],
      [rowValue(plain, new Map()), rowValue(accepted, new Map())],
      options
    );
    expect(html).toContain("<th>Remark</th>");
    expect(html).toContain(`<td class="remark">${TEXT}</td>`);
    // The line without one keeps its cell, empty.
    expect(html).toContain('<td class="remark"></td>');
  });
});

describe("the PDF statement", () => {
  const options = {
    businessName: "Fine <Bakery>",
    days: { first: "2026-10-01", last: "2026-10-24" },
    currency: "CHF",
    digits: 2,
    language: "en",
    languageTag: "en-CH",
    t,
    madeAt: new Date(NOW * 1000)
  };
  const sale = row({ id: "sale:a", note: "<b>Table</b>", timestamp: NOW - 7200 });
  const received = row({
    id: "payment:r",
    source: "receive",
    fiat: null,
    sats: 5000n,
    timestamp: NOW - 3600
  });
  const sent = row({
    id: "payment:s",
    source: "send",
    fiat: null,
    sats: 150_000n,
    by: null,
    timestamp: NOW - 60,
    payments: [payment({ id: "s", direction: "send", amountSats: 150_000n, feeSats: 12n })]
  });
  const rows = [sale, received, sent];
  const rates = new Map(
    rows.map((line) => {
      const [paid] = line.item.payments;
      return [paid!.id, rateOf(paid!, 100_000)] as const;
    })
  );
  const values = rows.map((line) => rowValue(line, rates));
  /** A line of the summary: its BTC and its value in the currency. */
  const total = (html: string, label: string) => {
    const found = new RegExp(
      `<td>${label}</td><td class="num">([^<]*)</td><td class="num">([^<]*)</td>`
    ).exec(html);
    return found ? [found[1], found[2]] : undefined;
  };
  /** A line of the list, by its date. */
  const line = (html: string, at: number) => {
    const date = formatDate(new Date(at * 1000), "en-CH", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit"
    });
    return new RegExp(`<tr>\\n  <td class="date">${date}</td>\\n([\\s\\S]*?)\\n</tr>`).exec(
      html
    )?.[1];
  };

  it("adds up values of one currency recorded with other decimals, exactly, with the most", () => {
    const huf = (minor: bigint, digits: number): RowValue => ({
      minor,
      currency: "HUF",
      digits,
      feeMinor: null,
      own: false,
      rate: null,
      shown: null
    });
    // 1 500,37 HUF recorded with 2 decimals (before HUF had none) and 1 500 HUF with 0.
    const html = reportHtml([sale, received], [huf(150_037n, 2), huf(1500n, 0)], {
      ...options,
      currency: "HUF",
      digits: 0
    });
    expect(total(html, "Total received")).toEqual(["+0.00022460 BTC", "+3&#39;000.37 HUF"]);
  });

  it("adds up the lines it lists, by source, in BTC and in the currency", () => {
    const html = reportHtml(rows, values, options);
    expect(total(html, "Number of transactions")).toEqual(["", "3"]);
    expect(total(html, "of which point of sale")).toEqual(["", "1"]);
    expect(total(html, "of which received")).toEqual(["", "1"]);
    expect(total(html, "of which sent")).toEqual(["", "1"]);
    // No line of a source without any.
    expect(html).not.toContain("of which invoices");
    expect(html).not.toContain("of which integrations");
    // 17.46 CHF typed + 5 000 sats at 100 000 CHF; 150 000 sats sent, 12 sats of fees (0.012 CHF).
    expect(total(html, "Total received")).toEqual(["+0.00022460 BTC", "+22.46 CHF"]);
    expect(total(html, "Total sent")).toEqual(["−0.00150000 BTC", "−150.00 CHF"]);
    expect(total(html, "Sending fees")).toEqual(["−0.00000012 BTC", "−0.01 CHF"]);
    expect(html).toContain("From 1 October 2026 to 24 October 2026");
    expect(html).toContain("Issued on 24 October 2026");
    expect(html).toContain(
      '<p class="notes">A sale counts at the amount entered, in its currency; its price is that amount divided by the bitcoin received. Any other transaction counts at the value of its bitcoin at the price recorded when it was paid (source: CoinGecko). A transaction without a recorded price has no value in a currency: it counts in the BTC totals only.</p>'
    );
    // CoinGecko quotes the franc: no conversion to tell.
    expect(html).not.toContain("fixed rate");
    // v2's layout: the sattle.me logo at its head and foot, no company named as its issuer, the
    // period on its band; the system's font without the brand's (reportFontFaces).
    expect(html.match(/<svg class="logo"[^>]*aria-label="sattle\.me"/g)).toHaveLength(2);
    expect(html).toContain('<div class="band">From 1 October 2026 to 24 October 2026</div>');
    expect(html).toContain("<h1>Transactions report</h1>");
    expect(html).not.toMatch(/Swiss Bitcoin Pay|ARIF|FINMA|@font-face/);
    // Everything typed escaped.
    expect(html).toContain("Fine &lt;Bakery&gt;");
    expect(html).toContain("&lt;b&gt;Table&lt;/b&gt;");
    expect(html).not.toContain("<b>Table");
  });

  it("lists each line in BTC and in the currency, its source under its label, its price under its value", () => {
    const unnamed = row({ id: "sale:b", note: "", timestamp: NOW - 5400 });
    const html = reportHtml(
      [sale, unnamed, received, sent],
      [values[0]!, rowValue(unnamed, rates), values[1]!, values[2]!],
      options
    );
    // Date, description, BTC, value: no "Source" nor "By" any more; the amounts on their right edge.
    expect(html).toContain(
      [
        "  <thead><tr>",
        "    <th>Date and time</th>",
        "    <th>Description</th>",
        '    <th class="num">Amount (BTC)</th>',
        '    <th class="num">Amount (CHF)</th>',
        "  </tr></thead>"
      ].join("\n")
    );
    expect(html).toContain(".list th.num { text-align: right; }");
    expect(line(html, sale.item.timestamp)).toBe(
      [
        '  <td><div class="label">&lt;b&gt;Table&lt;/b&gt;</div><div class="source">Point of sale</div></td>',
        '  <td class="num">+0.00017460 BTC</td>',
        '  <td class="num"><div class="fiat">+17.46 CHF</div><div class="rate">1 BTC = 100&#39;000.00 CHF</div></td>'
      ].join("\n")
    );
    // Without a label: its source alone, in the same small style.
    expect(line(html, unnamed.item.timestamp)).toContain(
      '<td><div class="source">Point of sale</div></td>'
    );
    // A transfer: valued at the price recorded at its payment.
    expect(line(html, received.item.timestamp)).toContain(
      '<td class="num"><div class="fiat">+5.00 CHF</div><div class="rate">1 BTC = 100&#39;000.00 CHF</div></td>'
    );
    expect(line(html, sent.item.timestamp)).toBe(
      [
        '  <td><div class="label">Table 12</div><div class="source">Sent</div></td>',
        '  <td class="num">−0.00150000 BTC</td>',
        '  <td class="num"><div class="fiat">−150.00 CHF</div><div class="rate">1 BTC = 100&#39;000.00 CHF</div></td>'
      ].join("\n")
    );
    // A source is escaped as any text.
    const plain = t as unknown as (key: string, values?: object) => string;
    const tricky = ((key: string, values?: object) =>
      key === "activity.sources.pos" ? "<i>POS</i>" : plain(key, values)) as unknown as typeof t;
    const escaped = reportHtml([unnamed], [rowValue(unnamed, rates)], { ...options, t: tricky });
    expect(escaped).toContain('<div class="source">&lt;i&gt;POS&lt;/i&gt;</div>');
  });

  it("writes a price with the decimals that make the value again", () => {
    // 296,912.34 CHF for 3.12345678 BTC: 95,058.89 would make 296,912.33.
    const big = row({
      id: "sale:big",
      fiat: { minor: 29_691_234, digits: 2, currency: "CHF" },
      sats: 312_345_678n
    });
    const html = reportHtml([big], [rowValue(big, new Map())], options);
    expect(line(html, big.item.timestamp)).toContain(
      '<td class="num"><div class="fiat">+296&#39;912.34 CHF</div><div class="rate">1 BTC = 95&#39;058.892 CHF</div></td>'
    );
  });

  it("tells a line without a value in BTC only, out of the totals in the currency", () => {
    // The reception's rate was never recorded (a payment over a year old when first seen).
    const html = reportHtml(rows, [values[0]!, null, values[2]!], options);
    expect(line(html, received.item.timestamp)).toContain(
      '<td class="num">+0.00005000 BTC</td>\n  <td class="num"><div class="fiat">—</div></td>'
    );
    expect(total(html, "Total received")).toEqual(["+0.00022460 BTC", "+17.46 CHF"]);
  });

  it("tells no total in the currency of lines none of which has a value, never 0", () => {
    const html = reportHtml(rows, [null, null, null], options);
    expect(total(html, "Total received")).toEqual(["+0.00022460 BTC", "—"]);
    expect(total(html, "Total sent")).toEqual(["−0.00150000 BTC", "—"]);
    expect(total(html, "Sending fees")).toEqual(["−0.00000012 BTC", "—"]);
    // The values' header names the merchant's currency; the note is there all the same.
    expect(html).toContain('<th class="num">Amount (CHF)</th>');
    expect(html).toContain("it counts in the BTC totals only.</p>");
    expect(html).not.toContain('<div class="rate">');
  });

  describe("in a currency CoinGecko does not quote, priced through another", () => {
    const HOUR = pointHourOf(NOW - 60);
    // The lines' values in dinars, each at the rate recorded at its hour (the sale: as typed).
    const dinars = values.map((value, index) =>
      value
        ? {
            ...value,
            currency: "RSD",
            digits: 2,
            rate: value.rate && {
              ...value.rate,
              currency: "RSD",
              hour: HOUR - (rows.length - 1 - index) * 3600
            }
          }
        : null
    );
    const rsd = { ...options, currency: "RSD", digits: 2 };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("tells the fixed factor its lines' rates used", () => {
      const html = reportHtml(rows, dinars, rsd);
      expect(html).toContain(
        "(source: CoinGecko). A transaction without a recorded price has no value in a currency: it counts in the BTC totals only. Prices in RSD: CoinGecko&#39;s in EUR, converted at a fixed rate reviewed every year: 117.6319 RSD to 1 EUR.</p>"
      );
    });

    it("tells each factor, the next ones with the day they start", () => {
      jest.replaceProperty(BRIDGED_CURRENCIES, "RSD", {
        via: "EUR",
        periods: [
          { from: 0, factor: 117.6319 },
          { from: HOUR, factor: 118.25 }
        ],
        until: HOUR + 24 * 3600
      });
      const html = reportHtml(rows, dinars, rsd);
      const day = new Date(HOUR * 1000).toLocaleDateString("en-CH", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC"
      });
      expect(html).toContain(
        `reviewed every year: 117.6319 RSD to 1 EUR; 118.25 RSD to 1 EUR from ${day}.</p>`
      );
    });

    it("tells a parity defined the other way round as it is defined", () => {
      const rials = dinars.map((value) =>
        value
          ? {
              ...value,
              currency: "OMR",
              digits: 3,
              rate: value.rate && { ...value.rate, currency: "OMR" }
            }
          : null
      );
      const html = reportHtml(rows, rials, { ...rsd, currency: "OMR", digits: 3 });
      expect(html).toContain(
        "Prices in OMR: CoinGecko&#39;s in USD, converted at a fixed rate reviewed every year: 2.6008 USD to 1 OMR.</p>"
      );
    });

    it("tells a parity fixed by law as such", () => {
      const francs = dinars.map((value) =>
        value
          ? { ...value, currency: "XPF", rate: value.rate && { ...value.rate, currency: "XPF" } }
          : null
      );
      const html = reportHtml(rows, francs, { ...rsd, currency: "XPF" });
      expect(html).toContain(
        "Prices in XPF: CoinGecko&#39;s in EUR, converted at the fixed parity of 119.33174 XPF to 1 EUR.</p>"
      );
    });

    it("tells the factor of the price in dinars of a sale typed in euros", () => {
      const euros = row({
        id: "sale:e",
        fiat: { minor: 2000, digits: 2, currency: "EUR" },
        sats: 30_000n,
        timestamp: NOW - 5400
      });
      const value = rowValue(euros, rates)!;
      const html = reportHtml(
        [euros],
        [{ ...value, rate: { ...value.rate!, currency: "RSD", hour: HOUR } }],
        rsd
      );
      expect(html).toContain('<div class="rate">1 BTC = 100&#39;000.00 RSD</div>');
      expect(html).toContain("117.6319 RSD to 1 EUR.</p>");
    });

    it("tells none without a rate in it", () => {
      const html = reportHtml(rows, [null, null, null], rsd);
      expect(html).not.toContain("fixed rate");
    });

    it("tells none for lines copied from the v2 account, priced by its server", () => {
      const copied = rows.map((row, index) => ({
        ...row,
        item: {
          ...row.item,
          imported: { kind: "sale" as const, rate: dinars[index]?.rate ?? null }
        }
      }));
      const html = reportHtml(copied, dinars, rsd);
      expect(html).not.toContain("fixed rate");
    });
  });

  it("draws it in Plus Jakarta Sans when its weights are given", () => {
    const fontFaces = fontFace(500, "data:font/ttf;base64,AAAA");
    const html = reportHtml(rows, values, { ...options, fontFaces });
    expect(html).toContain(
      '@font-face{font-family:"Plus Jakarta Sans";font-weight:500;font-style:normal;src:url("data:font/ttf;base64,AAAA") format("truetype")}'
    );
    expect(html).toContain('font-family: "Plus Jakarta Sans"');
  });

  it("embeds the brand's weights from the app's own files, or draws without them", async () => {
    const { Directory, File, Paths } = fileSystem;
    const names = ["PlusJakartaSans-Medium", "PlusJakartaSans-Bold", "PlusJakartaSans-ExtraBold"];
    // Under Jest every font file is the same module: one file stands for each.
    for (const name of names) mockFontFiles.set(fontAssets[name as keyof typeof fontAssets], null);
    // A file that does not read: no font rather than no statement.
    expect(await reportFontFaces()).toBe("");

    new Directory(Paths.cache, "fonts").create({ intermediates: true, idempotent: true });
    const file = new File(Paths.cache, "fonts", "PlusJakartaSans.ttf");
    file.writeSync(new Uint8Array([1, 2, 3]));
    for (const name of names) {
      mockFontFiles.set(fontAssets[name as keyof typeof fontAssets], file.uri);
    }
    expect((await reportFontFaces()).split("\n")).toEqual([
      fontFace(500, "data:font/ttf;base64,AQID"),
      fontFace(700, "data:font/ttf;base64,AQID"),
      fontFace(800, "data:font/ttf;base64,AQID")
    ]);
  });

  it("gives no total of the fees a payout copied from the v2 account does not tell", () => {
    const [payout] = exportRows(
      legacyHistoryItems([
        {
          ref: legacyRowRef("id-1"),
          kind: "withdraw",
          channel: null,
          at: NOW - 600,
          sats: 40_000n,
          fiat: null,
          note: "",
          rate: { price: 60_000, currency: "CHF" }
        }
      ]),
      { start: NOW - 86_400, end: NOW + 60 }
    );
    const lines = [...rows, payout!];
    const html = reportHtml(lines, [...values, rowValue(payout!, rates)], options);
    // 150.00 CHF sent with its fees, 24.00 CHF of the payout without: no total of the fees.
    expect(total(html, "Total sent")).toEqual(["−0.00190000 BTC", "−174.00 CHF"]);
    expect(total(html, "Sending fees")).toBeUndefined();
    // Its value at the price the former service recorded, said without naming it.
    expect(line(html, NOW - 600)).toContain('<div class="rate">1 BTC = 60&#39;000.00 CHF</div>');
    expect(html).toContain("the price it had recorded");
    expect(html).not.toMatch(/Swiss Bitcoin Pay/);
    // Without it: the total of the fees, and the usual note.
    const own = reportHtml(rows, values, options);
    expect(total(own, "Sending fees")).toEqual(["−0.00000012 BTC", "−0.01 CHF"]);
    expect(own).not.toContain("it had recorded");
  });

  it("adds up each currency apart, the merchant's first", () => {
    const euros = row({
      id: "sale:e",
      fiat: { minor: 2000, digits: 2, currency: "EUR" },
      sats: 30_000n,
      timestamp: NOW - 5400
    });
    const lines = [sale, euros, received, sent];
    const html = reportHtml(
      lines,
      [values[0]!, rowValue(euros, rates), values[1]!, values[2]!],
      options
    );
    const summary = html.slice(html.indexOf('<table class="summary">'), html.indexOf("</table>"));
    expect(summary).toContain(
      [
        '<tr class="lead"><td>Total received</td><td class="num">+0.00052460 BTC</td><td class="num">+22.46 CHF</td></tr>',
        '<tr class="lead"><td></td><td class="num"></td><td class="num">+20.00 EUR</td></tr>'
      ].join("\n")
    );
    expect(total(html, "Total sent")).toEqual(["−0.00150000 BTC", "−150.00 CHF"]);
    // Each value says its currency: the header does not name one. The sale in euros at its own
    // price in euros (20.00 EUR for 30,000 sats), then at the price in francs recorded at its
    // payment.
    expect(html).toContain('<th class="num">Amount (currency)</th>');
    expect(line(html, euros.item.timestamp)).toContain(
      '<td class="num"><div class="fiat">+20.00 EUR</div><div class="rate">1 BTC = 66&#39;666.67 EUR</div><div class="rate">1 BTC = 100&#39;000.00 CHF</div></td>'
    );
    // A sale in francs tells its own price only; without a rate recorded, the sale in euros too.
    expect(line(html, sale.item.timestamp)?.match(/class="rate"/g)).toHaveLength(1);
    const unpriced = reportHtml([euros], [rowValue(euros, new Map())], options);
    expect(line(unpriced, euros.item.timestamp)?.match(/class="rate"/g)).toHaveLength(1);
  });

  it("says when the period has no transaction, and adds up nothing sent", () => {
    const html = reportHtml([], [], options);
    expect(total(html, "Number of transactions")).toEqual(["", "0"]);
    expect(total(html, "Total received")).toEqual(["0.00000000 BTC", "0.00 CHF"]);
    expect(html).not.toContain("Total sent");
    expect(html).toContain("No completed transaction in this period.");
    expect(html).toContain('<p class="notes">');
  });
});

describe("a month of the fees received on sattle.me's own account", () => {
  // Its transfers at 100 000 and 50 000 CHF: 10.00 and 15.00 CHF for 40 000 sats.
  const transfers = [
    payment({ id: "f2", network: "spark", amountSats: 30_000n, timestamp: NOW - 60 }),
    payment({ id: "f1", network: "spark", amountSats: 10_000n, timestamp: NOW - 7200 })
  ];
  const fees = row({
    id: "fees:2026-10",
    source: "fees",
    note: "",
    fiat: null,
    sats: 40_000n,
    by: null,
    timestamp: NOW - 60,
    payments: transfers
  });
  const rates = new Map([
    ["f2", rateOf(transfers[0]!, 50_000)],
    ["f1", rateOf(transfers[1]!, 100_000)]
  ]);
  const missing = new Map([["f2", rateOf(transfers[0]!, 50_000)]]);

  it("is worth its transfers' values together, at their average price", () => {
    expect(rowValue(fees, rates)).toMatchObject({
      minor: 2500n,
      currency: "CHF",
      feeMinor: null,
      own: false,
      rate: null,
      rates: [rates.get("f2"), rates.get("f1")],
      shown: { scaled: 6_250_000n, decimals: 2, currency: "CHF" }
    });
    // One without its rate: bitcoin only.
    expect(rowValue(fees, missing)).toBeNull();
  });

  it("is one line of the CSV, without any reference", async () => {
    await i18n.changeLanguage("fr");
    const csv = (of: typeof rates) =>
      exportCsv([fees], [rowValue(fees, of)], {
        columns: ["label", "source", "network", "reference", "bitcoinAmount", "fiatAmount"],
        currency: "CHF",
        digits: 2,
        languageTag: "fr-CH",
        t
      }).split("\r\n")[1];
    expect(csv(rates)).toBe(
      "Frais sattle.me · octobre 2026 · 2 versements;Frais sattle.me;Spark;;0,00040000;25,00"
    );
    expect(csv(missing)).toBe(
      "Frais sattle.me · octobre 2026 · 2 versements;Frais sattle.me;Spark;;0,00040000;"
    );
  });

  it("is told apart in the statement: its lines, its transfers and their total", () => {
    const options = {
      businessName: "sattle.me",
      days: { first: "2026-10-01", last: "2026-10-24" },
      currency: "CHF",
      digits: 2,
      language: "en",
      languageTag: "en-CH",
      t,
      madeAt: new Date(NOW * 1000)
    };
    const sale = row({ timestamp: NOW - 9000 });
    const html = reportHtml([sale, fees], [rowValue(sale, rates), rowValue(fees, rates)], options);
    const total = (label: string) => {
      const at = html.indexOf(`<td>${label}</td>`);
      return at < 0
        ? null
        : [...html.slice(at).matchAll(/<td class="num">([^<]*)</g)]
            .slice(0, 2)
            .map(([, text]) => text);
    };
    expect(total("of which sattle.me fees")).toEqual(["", "1"]);
    expect(total("Total received")).toEqual(["+0.00057460 BTC", "+42.46 CHF"]);
    expect(total("of which sattle.me fees received (2 transfers)")).toEqual([
      "+0.00040000 BTC",
      "+25.00 CHF"
    ]);
    expect(html).toContain("sattle.me fees · October 2026 · 2 transfers");
    // None received: nothing of it.
    expect(reportHtml([sale], [rowValue(sale, rates)], options)).not.toContain("fees received");
  });
});

describe("a sending that paid a sale to Mt Pelerin", () => {
  /** The rate recorded at the sending's payment: 1 BTC = 69,400 CHF. */
  const RATE = rateOf(SALE_PAYMENT, 69_400);
  const rates = new Map([[SALE_PAYMENT.id, RATE]]);
  /** 1.20 CHF for 2,213 sats: 54,225.03 CHF for 1 BTC. */
  const PRICE: ShownRate = { scaled: 5_422_503n, decimals: 2, currency: "CHF" };
  /** The same sale wired in euros: 1.25 EUR, 1.00 EUR of transfer fee, 56,484.41 EUR for 1 BTC. */
  const EUROS: MtpSaleRecord = {
    ...MTP_SALE,
    shortId: "E4R0S1",
    received: { amount: { units: 125n, scale: 2 }, currency: "EUR" },
    account: { ...MTP_SALE.account, currency: "EUR" }
  };
  /** Its line valued as any other sending: its sats and fees at the rate recorded. */
  const plain = (line: ExportRow): RowValue => ({
    minor: -154n,
    currency: "CHF",
    digits: 2,
    feeMinor: 1n,
    own: false,
    rate: RATE,
    shown: recordedRate(2213n, RATE)
  });

  describe("its value", () => {
    it("is its order's amount, its fees its transfer fee and its network fees at its price", () => {
      const line = soldRow();
      expect(mtpSaleAmount(line)).toEqual({ minor: 120n, digits: 2, currency: "CHF" });
      // 1.20 CHF sent, at 54,225.03 CHF (BTC times it makes 1.20 CHF again); 1.00 CHF of transfer
      // fee and 10 sats at that price (0.0054 CHF, rounded half up): 1.01 CHF.
      expect(rowValue(line, rates)).toEqual({
        minor: -120n,
        currency: "CHF",
        digits: 2,
        feeMinor: 101n,
        own: true,
        rate: RATE,
        shown: PRICE
      });
      expect(ownRate(line)).toEqual(PRICE);
      // Without a rate recorded: the same, from its record alone.
      expect(rowValue(line, new Map())).toEqual({
        minor: -120n,
        currency: "CHF",
        digits: 2,
        feeMinor: 101n,
        own: true,
        rate: null,
        shown: PRICE
      });
    });

    it("counts no transfer fee for a deferred sale, its network fees only", () => {
      const deferred = soldRow({ ...MTP_SALE, deferred: true, transferFeeMinor: 0 });
      expect(rowValue(deferred, rates)).toMatchObject({ minor: -120n, feeMinor: 1n, own: true });
    });

    it("rounds an order's amount down to its currency's decimals, as its details do", () => {
      // 1.20999 CHF: 1.20 CHF, what its details tell received (0.20 CHF) and its transfer fee.
      const amount = { units: 120_999n, scale: 5 };
      const line = soldRow({ ...MTP_SALE, received: { amount, currency: "CHF" } });
      const value = rowValue(line, rates);
      expect(value).toMatchObject({ minor: -120n, feeMinor: 101n, shown: PRICE });
      expect(-value!.minor).toBe(BigInt(receivedMinor(amount, "CHF", 100)! + 100));
    });

    it("keeps the currency it wires, never converted", () => {
      // 1.25 EUR, 10 sats at 56,484.41 EUR (0.0056 EUR): 1.01 EUR of fees.
      expect(rowValue(soldRow(EUROS), rates)).toEqual({
        minor: -125n,
        currency: "EUR",
        digits: 2,
        feeMinor: 101n,
        own: true,
        rate: RATE,
        shown: { scaled: 5_648_441n, decimals: 2, currency: "EUR" }
      });
    });

    it("is any sending's without its record, or with an order of nothing or past a number", () => {
      // No record found (a majority of the relays answered): the sending it is, as before.
      const without = soldRow(null);
      expect(mtpSaleAmount(without)).toBeNull();
      expect(rowValue(without, rates)).toEqual(plain(without));
      expect(rowRemark(without, t, "fr-CH")).toBe("");
      for (const amount of [
        { units: 0n, scale: 2 },
        { units: 10n ** 17n, scale: 0 }
      ]) {
        const line = soldRow({ ...MTP_SALE, received: { amount, currency: "CHF" } });
        expect(mtpSaleAmount(line)).toBeNull();
        expect(rowValue(line, rates)).toEqual(plain(line));
        expect(rowRemark(line, t, "fr-CH")).toBe("");
      }
      // A reception never paid one.
      const received = soldRow(MTP_SALE, { source: "receive" });
      expect(mtpSaleAmount(received)).toBeNull();
      expect(rowValue(received, rates)).toMatchObject({ minor: 154n, own: false });
    });
  });

  describe("its remark", () => {
    it("tells its order, what is left for the bank account, and the transfer fee taken", () => {
      expect(rowRemark(soldRow(), t, "fr-CH")).toBe(
        "Sale to Mt Pelerin, order X7K2P9: 0,20 CHF for your bank account, after a transfer fee of 1,00 CHF"
      );
      // A deferred sale: no transfer fee to tell.
      expect(rowRemark(soldRow({ ...MTP_SALE, transferFeeMinor: 0 }), t, "fr-CH")).toBe(
        "Sale to Mt Pelerin, order X7K2P9: 1,20 CHF for your bank account"
      );
      // In the currency it wires.
      expect(rowRemark(soldRow(EUROS), t, "fr-CH")).toBe(
        "Sale to Mt Pelerin, order E4R0S1: 0,25 EUR for your bank account, after a transfer fee of 1,00 EUR"
      );
      // A transfer fee above the order: nothing left, never a negative amount.
      expect(rowRemark(soldRow({ ...MTP_SALE, transferFeeMinor: 150 }), t, "fr-CH")).toBe(
        "Sale to Mt Pelerin, order X7K2P9: 0,00 CHF for your bank account, after a transfer fee of 1,50 CHF"
      );
    });
  });

  describe("in the CSV", () => {
    const columns: ExportColumn[] = [
      "bitcoinAmount",
      "bitcoinFees",
      "fiatAmount",
      "fiatFees",
      "originalAmount",
      "originalCurrency",
      "originalPrice",
      "bitcoinPrice",
      "remark"
    ];
    const csvLine = (line: ExportRow, value: RowValue | null, languageTag = "fr-CH") =>
      exportCsv([line], [value], { columns, currency: "CHF", digits: 2, languageTag, t })
        .slice(1)
        .split("\r\n")[1];

    it("writes a sale wired in the merchant's currency at its order's amount, with its fees", () => {
      const line = soldRow();
      expect(csvLine(line, rowValue(line, rates))).toBe(
        "-0,00002213;0,00000010;-1,20;1,01;-1,20;CHF;54225,03;54225,03;" +
          "Sale to Mt Pelerin, order X7K2P9: 0,20 CHF for your bank account, after a transfer fee of 1,00 CHF"
      );
    });

    it("writes the example line of the default columns, in French", async () => {
      await i18n.changeLanguage("fr");
      const line = soldRow();
      const csv = exportCsv([line], [rowValue(line, rates)], {
        columns: DEFAULT_COLUMNS,
        currency: "CHF",
        digits: 2,
        languageTag: "fr-CH",
        t
      });
      expect(csv.slice(1).split("\r\n")).toEqual([
        "Date et heure;Libellé;Source;Référence;Montant en BTC;Frais en BTC;Montant en CHF;" +
          "Frais en CHF;Cours du bitcoin en CHF;Remarque",
        `24.10.2026 14:02;1.2 CHF for 64a0c0de0000000000000006;Envoi;${SALE_HASH};-0,00002213;` +
          "0,00000010;-1,20;1,01;54225,03;Vente à Mt Pelerin, ordre X7K2P9 : 0,20 CHF pour votre " +
          "compte bancaire, après 1,00 CHF de frais de virement",
        ""
      ]);
    });

    it("leaves the merchant's currency's columns empty for a sale wired in another", () => {
      // Its amount, currency and price where an amount entered goes; the price of bitcoin in francs
      // recorded at its payment, which converts its BTC.
      const line = soldRow(EUROS);
      expect(csvLine(line, rowValue(line, rates))).toBe(
        "-0,00002213;0,00000010;;;-1,25;EUR;56484,41;69400,00;" +
          "Sale to Mt Pelerin, order E4R0S1: 0,25 EUR for your bank account, after a transfer fee of 1,00 EUR"
      );
      // Without a rate recorded: no price in francs.
      expect(csvLine(line, rowValue(line, new Map()))).toBe(
        "-0,00002213;0,00000010;;;-1,25;EUR;56484,41;;" +
          "Sale to Mt Pelerin, order E4R0S1: 0,25 EUR for your bank account, after a transfer fee of 1,00 EUR"
      );
    });

    it("writes its order where an amount entered goes, without any column in the currency", () => {
      const options = {
        columns: ["originalAmount", "originalCurrency", "originalPrice"] as ExportColumn[],
        currency: "CHF",
        digits: 2,
        languageTag: "fr-CH",
        t
      };
      expect(needsValues(options.columns)).toBe(false);
      expect(
        exportCsv([soldRow(), soldRow(EUROS)], null, options)
          .slice(1)
          .split("\r\n")
      ).toEqual([
        "Amount entered;Currency entered;Price in the currency entered",
        "-1,20;CHF;54225,03",
        "-1,25;EUR;56484,41",
        ""
      ]);
    });

    it("quotes its remark as any field, and makes it inert", () => {
      const line = soldRow({ ...MTP_SALE, shortId: 'X7"K2,P9' });
      // Where "," separates the columns: the remark quoted, its quote doubled.
      expect(csvLine(line, rowValue(line, rates), "de-CH")).toBe(
        "-0.00002213,0.00000010,-1.20,1.01,-1.20,CHF,54225.03,54225.03," +
          '"Sale to Mt Pelerin, order X7""K2,P9: 0.20 CHF for your bank account, after a transfer fee of 1.00 CHF"'
      );
      // A translation that would start as a formula stays text.
      const plainT = t as unknown as (key: string, values?: object) => string;
      const formula = ((key: string, values?: object) =>
        key === "walletExport.remarks.mtpSaleFee"
          ? `=${plainT(key, values)}`
          : plainT(key, values)) as unknown as typeof t;
      const csv = exportCsv([soldRow()], null, {
        columns: ["remark"],
        currency: "CHF",
        digits: 2,
        languageTag: "fr-CH",
        t: formula
      });
      expect(csv.slice(1).split("\r\n")[1]).toBe(
        "'=Sale to Mt Pelerin, order X7K2P9: 0,20 CHF for your bank account, after a transfer fee of 1,00 CHF"
      );
    });
  });

  describe("in the PDF statement", () => {
    const options = {
      businessName: "Fine Bakery",
      days: { first: "2026-10-01", last: "2026-10-24" },
      currency: "CHF",
      digits: 2,
      language: "en",
      languageTag: "en-CH",
      t,
      madeAt: new Date(NOW * 1000)
    };
    /** Another sending of the period: 150,000 sats, 12 sats of fees, at 100,000 CHF. */
    const sent = row({
      id: "payment:s",
      source: "send",
      note: "",
      fiat: null,
      sats: 150_000n,
      by: null,
      timestamp: NOW - 60,
      payments: [payment({ id: "s", direction: "send", amountSats: 150_000n, feeSats: 12n })]
    });
    const sentRates = new Map([...rates, ["s", rateOf(sent.item.payments[0]!, 100_000)]]);
    /** A total of the summary: its line, then the lines of its other currencies. */
    const total = (html: string, label: string) => {
      const lines = [
        ...html.matchAll(
          /<tr class="(?:lead|sub)"><td>([^<]*)<\/td><td class="num">([^<]*)<\/td><td class="num">([^<]*)<\/td><\/tr>/g
        )
      ].map(([, name, btc, value]) => ({ name, sums: [btc, value] }));
      const at = lines.findIndex(({ name }) => name === label);
      const next = lines.findIndex(({ name }, index) => index > at && name !== "");
      return lines.slice(at, next === -1 ? undefined : next).map(({ sums }) => sums);
    };
    const NOTE =
      "A sale to Mt Pelerin counts at the amount of its order, in the currency of the transfer, before Mt Pelerin's transfer fee; its price is that amount divided by the bitcoin sold. Its transfer fee is counted in the sending fees, in the currency.";

    it("lists it at its order's amount and price, its remark beside, and says how it counts", () => {
      const lines = [soldRow(), sent];
      const html = reportHtml(
        lines,
        lines.map((line) => rowValue(line, sentRates)),
        options
      );
      expect(html).toContain(
        '<td class="num">−0.00002213 BTC</td>\n  <td class="num"><div class="fiat">−1.20 CHF</div><div class="rate">1 BTC = 54&#39;225.03 CHF</div></td>'
      );
      expect(html).toContain("<th>Remark</th>");
      expect(html).toContain(
        '<td class="remark">Sale to Mt Pelerin, order X7K2P9: 0.20 CHF for your bank account, after a transfer fee of 1.00 CHF</td>'
      );
      expect(html).toContain('<th class="num">Amount (CHF)</th>');
      // 150.00 CHF + 1.20 CHF sent; 0.012 CHF of fees + 1.01 CHF (its transfer fee and 10 sats at
      // its price): each column adds up to the last sat and the last cent.
      expect(total(html, "Total sent")[0]).toEqual(["−0.00152213 BTC", "−151.20 CHF"]);
      expect(total(html, "Sending fees")[0]).toEqual(["−0.00000022 BTC", "−1.02 CHF"]);
      // Its sentence after the one of the values, before any of a currency priced through another.
      expect(html).toContain(
        `<p class="notes">A sale counts at the amount entered, in its currency; its price is that amount divided by the bitcoin received. Any other transaction counts at the value of its bitcoin at the price recorded when it was paid (source: CoinGecko). A transaction without a recorded price has no value in a currency: it counts in the BTC totals only. ${NOTE.replaceAll("'", "&#39;")}</p>`
      );
    });

    it("adds up each currency it wires apart, a total of the fees in each", () => {
      const lines = [soldRow(), soldRow(EUROS, { id: "payment:e", timestamp: NOW - 1500 }), sent];
      const html = reportHtml(
        lines,
        lines.map((line) => rowValue(line, sentRates)),
        options
      );
      expect(html).toContain('<th class="num">Amount (currency)</th>');
      expect(total(html, "Total sent")).toEqual([
        ["−0.00154426 BTC", "−151.20 CHF"],
        ["", "−1.25 EUR"]
      ]);
      // In BTC its network fees only; in each currency its transfer fee too.
      expect(total(html, "Sending fees")).toEqual([
        ["−0.00000032 BTC", "−1.02 CHF"],
        ["", "−1.01 EUR"]
      ]);
      // In euros at its own price, then at the price in francs recorded at its payment.
      expect(html).toContain(
        '<div class="fiat">−1.25 EUR</div><div class="rate">1 BTC = 56&#39;484.41 EUR</div><div class="rate">1 BTC = 69&#39;400.00 CHF</div>'
      );
    });

    it("says nothing of Mt Pelerin without such a line", () => {
      const lines = [soldRow(null), sent];
      const html = reportHtml(
        lines,
        lines.map((line) => rowValue(line, sentRates)),
        options
      );
      expect(html).not.toContain("Mt Pelerin");
      expect(html).not.toContain("Remark");
      expect(total(html, "Sending fees")[0]).toEqual(["−0.00000022 BTC", "−0.02 CHF"]);
    });
  });
});

describe("the statement's font on the web", () => {
  // The frame's document is not at the page's address (srcdoc): the font files by their whole URL.
  const saved = Object.getOwnPropertyDescriptor(globalThis, "document");
  beforeEach(() => {
    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { baseURI: "https://app.example/wallet" }
    });
  });
  afterEach(() => {
    if (saved) Object.defineProperty(globalThis, "document", saved);
    else delete (globalThis as { document?: unknown }).document;
  });

  /** report-fonts.web.ts's rules, the web app's font files as Metro exports them (`sources`). */
  async function webFaces(sources: Record<string, unknown>): Promise<string> {
    let faces = "";
    try {
      await jest.isolateModulesAsync(async () => {
        jest.doMock("../theme/fonts", () => ({ fontAssets: { ...fontAssets, ...sources } }));
        /* eslint-disable-next-line @typescript-eslint/no-require-imports -- loaded after the mock */
        const web = require("../features/wallet/export/report-fonts.web") as typeof WebReportFonts;
        faces = await web.reportFontFaces();
      });
    } finally {
      // The mock outlives the isolated registry: a module this file loads later would get it.
      jest.dontMock("../theme/fonts");
    }
    return faces;
  }

  it("declares each weight at its file's URL, or draws without the files that have none", async () => {
    expect(
      (
        await webFaces({
          "PlusJakartaSans-Medium": "/assets/PlusJakartaSans-Medium.ttf",
          "PlusJakartaSans-Bold": { uri: "/assets/PlusJakartaSans-Bold.ttf" },
          "PlusJakartaSans-ExtraBold": "https://cdn.example/PlusJakartaSans-ExtraBold.ttf"
        })
      ).split("\n")
    ).toEqual([
      fontFace(500, "https://app.example/assets/PlusJakartaSans-Medium.ttf"),
      fontFace(700, "https://app.example/assets/PlusJakartaSans-Bold.ttf"),
      fontFace(800, "https://cdn.example/PlusJakartaSans-ExtraBold.ttf")
    ]);
    // A module id rather than a URL: that weight in the system's font, the statement still made.
    expect(
      (
        await webFaces({
          "PlusJakartaSans-Medium": 7,
          "PlusJakartaSans-Bold": "/assets/PlusJakartaSans-Bold.ttf",
          "PlusJakartaSans-ExtraBold": null
        })
      ).split("\n")
    ).toEqual([fontFace(700, "https://app.example/assets/PlusJakartaSans-Bold.ttf")]);
  });
});

describe("the read", () => {
  it("reads the payments a day around the period, and each link's whole sale it may hold", () => {
    const range = { start: 1_000_000, end: 2_000_000 };
    expect(exportWindow(range, [], 9_000_000)).toEqual({
      start: range.start - SALE_SPAN_SECONDS,
      end: range.end + SALE_SPAN_SECONDS
    });
    // Never past now.
    expect(exportWindow(range, [], range.end + 10)).toEqual({
      start: range.start - SALE_SPAN_SECONDS,
      end: range.end + 10
    });
    const invoice = { createdAt: range.start - 5_000_000, endsAt: range.end + 7_000_000 };
    expect(exportWindow(range, [invoice], 20_000_000)).toEqual({
      start: invoice.createdAt - SALE_SPAN_SECONDS,
      end: range.end + 7_000_000 + SALE_SPAN_SECONDS
    });
    // A link the period cannot hold a payment of leaves it alone.
    const before = { createdAt: 0, endsAt: range.start - SALE_SPAN_SECONDS - 1 };
    const after = { createdAt: range.end + SALE_SPAN_SECONDS + 1, endsAt: 9_000_000 };
    expect(exportWindow(range, [before, after], 9_000_000)).toEqual({
      start: range.start - SALE_SPAN_SECONDS,
      end: range.end + SALE_SPAN_SECONDS
    });
  });

  it("reads the sales to Mt Pelerin of the period's sendings done only, each once", () => {
    const range = { start: NOW - 86_400, end: NOW };
    const sent = (overrides: Partial<WalletPayment>) =>
      payment({ direction: "send", paymentHash: SALE_HASH, ...overrides });
    expect(
      saleHashesOf(
        [
          sent({ id: "a" }),
          // Another payment of the same invoice: its hash once.
          sent({ id: "b" }),
          sent({ id: "c", paymentHash: "88".repeat(32), timestamp: range.start }),
          // A reception, a sending not done, one without a hash, one out of the period.
          payment({ id: "d", paymentHash: "99".repeat(32) }),
          sent({ id: "e", paymentHash: "aa".repeat(32), status: "pending" }),
          sent({ id: "f", paymentHash: "bb".repeat(32), status: "failed" }),
          sent({ id: "g", paymentHash: undefined, txId: "8e2d6b3a" }),
          sent({ id: "h", paymentHash: "cc".repeat(32), timestamp: range.start - 1 }),
          sent({ id: "i", paymentHash: "dd".repeat(32), timestamp: range.end + 1 })
        ],
        range
      )
    ).toEqual([SALE_HASH, "88".repeat(32)]);
    // None to read: no relay asked (loadExportRows).
    expect(saleHashesOf([payment({ id: "r" })], range)).toEqual([]);
  });

  it("reads every page of the wallet, a payment shifted by a newer one kept once", async () => {
    const all = Array.from({ length: PAYMENTS_PAGE_SIZE + 3 }, (_, index) =>
      payment({ id: `p${index}`, timestamp: NOW - index })
    );
    listPage
      .mockResolvedValueOnce({ payments: all.slice(0, PAYMENTS_PAGE_SIZE), listed: 200 })
      // A payment received meanwhile: the second page starts with the first's last one again.
      .mockResolvedValueOnce({ payments: all.slice(PAYMENTS_PAGE_SIZE - 1), listed: 4 });
    const read = await readWalletPayments(NOW - 86_400);
    expect(listPage.mock.calls).toEqual([
      [{ since: NOW - 86_400, offset: 0, limit: PAYMENTS_PAGE_SIZE }],
      [{ since: NOW - 86_400, offset: PAYMENTS_PAGE_SIZE, limit: PAYMENTS_PAGE_SIZE }]
    ]);
    expect(read.map(({ id }) => id)).toEqual(all.map(({ id }) => id));
  });

  it("makes no statement before the roster was read: sales would be told as receptions", async () => {
    const range = { start: NOW - 86_400, end: NOW };
    const sources = { records: null, orders: [], invoices: [] };
    await expect(loadExportRows(range, sources, NOW)).rejects.toMatchObject({ failure: "unread" });
    await expect(
      loadExportRows(
        range,
        {
          ...sources,
          records: {
            sales: [],
            links: [],
            receiptLinks: [],
            bankCardSales: [],
            unread: 0,
            members: new Map(),
            roster: null
          }
        },
        NOW
      )
    ).rejects.toMatchObject({ failure: "unread" });
    expect(listPage).not.toHaveBeenCalled();
  });

  it("makes no statement while a holder's records or the invoices were not read", async () => {
    const range = { start: NOW - 86_400, end: NOW };
    const roster: Roster = {
      employees: [],
      integrations: [],
      assistants: [],
      pages: [],
      removed: []
    };
    const records = {
      sales: [],
      links: [],
      receiptLinks: [],
      bankCardSales: [],
      unread: 0,
      members: new Map(),
      roster
    };
    // An employee's records no relay gave: its links and who took its sales are not known.
    await expect(
      loadExportRows(range, { records: { ...records, unread: 1 }, orders: [], invoices: [] }, NOW)
    ).rejects.toMatchObject({ failure: "unread" });
    // The invoices not read: their links are not known, never "no invoice".
    await expect(
      loadExportRows(range, { records, orders: [], invoices: null }, NOW)
    ).rejects.toMatchObject({ failure: "unread" });
    expect(listPage).not.toHaveBeenCalled();
  });
});
