import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountTeamKeys } from "@/features/account/session";
import { closeAccountWallet } from "@/features/account/wallet-access";
import { ACTIVITY_LOOKBACK_SECONDS } from "@/features/activity/load";
import type { ActivityItem, BankCardSale } from "@/features/activity/model";
import type { ExportSources } from "@/features/activity/useActivity";
import { readAccountFees } from "@/features/fees/available";
import { CARD_KNOWN_SECONDS, loadSales } from "@/features/sales/load";
import * as exportLoad from "@/features/wallet/export/load";
import * as paymentRates from "@/features/wallet/payment-rates";
import { connectWallet } from "@/lib/breez/wallet";
import { nowUnix } from "@/lib/clock";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { pointHourOf } from "@/lib/rates/sources";
import { declareInvoice, saleRegistry, takerTag } from "@/lib/registry/registry";
import { deriveBusinessRegistry, ownerDevicesSecret, ownerTakerKey } from "@/lib/team/keys";

import { openMerchantAccount, testSeed } from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import { makeInvoice, preimagePair } from "../../jest/lightning";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * What "Statistics" reads of a period (src/features/sales/load.ts), from the real wallet layer over
 * the fake SDK and the fake relays.
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getWalletConfig: () => ({ network: "mainnet", apiKey: "test-api-key" }),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../features/fees/available", () => {
  const actual = jest.requireActual("../features/fees/available");
  return { ...actual, readAccountFees: jest.fn(actual.readAccountFees) };
});

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");

const DAY = 86_400;
const now = nowUnix();
const range = { start: now - DAY, end: now };
const paidAt = now - 3600;
const TRANSFER = "c".repeat(64);

const hashOf = (n: number) => preimagePair(n).paymentHash;

function payment(
  id: string,
  sats: number,
  hash: string,
  paymentType = sdk.PaymentType.Receive,
  at = paidAt
): Record<string, unknown> {
  return {
    id,
    paymentType,
    status: sdk.PaymentStatus.Completed,
    amount: BigInt(sats),
    fees: BigInt(0),
    timestamp: BigInt(at),
    method: sdk.PaymentMethod.Lightning,
    details: {
      tag: sdk.PaymentDetails_Tags.Lightning,
      inner: { invoice: "lnbc1", destinationPubkey: "02ab", htlcDetails: { paymentHash: hash } }
    }
  };
}

/** Declares a sale of the owner's point of sale, paid by payment `n`. */
async function declareSale(n: number, sats: number, minor: number, currency = "CHF") {
  const team = getAccountTeamKeys()!;
  const pr = makeInvoice({
    amountMsat: BigInt(sats) * 1000n,
    paymentHash: hashOf(n),
    timestamp: paidAt - 60,
    expirySeconds: 600
  });
  const sale = saleRegistry(deriveBusinessRegistry(team), new Uint8Array(32).fill(n));
  await declareInvoice(
    {
      ...sale,
      taker: takerTag(ownerTakerKey(ownerDevicesSecret(team)), sale.saleKeys.nostr.publicKey)
    },
    { pr, decoded: decodeBolt11(pr)!, verifyUrl: "https://breez.tips/verify/x" },
    { fiat: { minor, digits: 2, currency }, note: "" }
  );
}

const cardSale = (id: string, at = paidAt): BankCardSale => ({
  sale: id.repeat(64),
  fiat: { minor: 1250, digits: 2, currency: "CHF" },
  note: "",
  paidAt: at,
  stripe: { paymentIntent: `pi_${id}`, brand: "visa", last4: "4242" },
  by: { kind: "you" }
});

const sourcesWith = (bankCardSales: BankCardSale[] = [], unread = 0): ExportSources => ({
  records: {
    sales: [],
    links: [],
    receiptLinks: [],
    bankCardSales,
    unread,
    members: new Map(),
    roster: { employees: [], integrations: [], pages: [], assistants: [], removed: [] }
  },
  orders: [],
  invoices: []
});

describe("the sales of a period", () => {
  beforeEach(async () => {
    relays.resetRelays();
    sdk.resetFakeWallet();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    await openMerchantAccount({ displayCurrency: "CHF", relays: [...DEFAULT_RELAYS] });
    await connectWallet(testSeed());
  });

  afterEach(async () => {
    await closeAccountWallet();
    closeAccount();
    jest.restoreAllMocks();
  });

  it("are the sales paid alone, at their amounts typed, without a rate nor a fee read", async () => {
    const read = jest.spyOn(paymentRates, "readPaymentRates");
    await declareSale(7, 18_420, 1746);
    sdk.fakeWallet.payments = [
      payment("sent", 150_000, "b".repeat(64), sdk.PaymentType.Send),
      payment("tip", 5000, TRANSFER),
      payment("sale", 18_420, hashOf(7))
    ];
    const { sales, cardSales, readAt } = await loadSales(range, sourcesWith(), "CHF", now);
    expect(sales.map(({ row, value }) => [row.sats, value])).toEqual([
      [18_420n, { minor: 1746n, digits: 2 }]
    ]);
    expect(cardSales).toEqual([]);
    expect(readAt).toBe(now);
    expect(read).not.toHaveBeenCalled();
    expect(readAccountFees).not.toHaveBeenCalled();
  });

  it("value a sale typed in another currency at the rate recorded in the merchant's, else not", async () => {
    await declareSale(7, 20_000, 1800, "EUR");
    await declareSale(8, 30_000, 2700, "EUR");
    await declareSale(9, 10_000, 1000);
    sdk.fakeWallet.payments = [
      payment("none", 30_000, hashOf(8)),
      payment("rated", 20_000, hashOf(7)),
      payment("typed", 10_000, hashOf(9))
    ];
    jest.spyOn(paymentRates, "paymentRatesWritten").mockResolvedValue();
    const rate = {
      payment: "rated",
      at: paidAt,
      currency: "CHF",
      hour: pointHourOf(paidAt),
      rate: 100_000
    };
    const read = jest
      .spyOn(paymentRates, "readPaymentRates")
      .mockResolvedValue(new Map([["rated", rate]]));
    const { sales } = await loadSales(range, sourcesWith(), "CHF", now);
    expect(new Map(sales.map(({ row, value }) => [row.sats, value?.minor ?? null]))).toEqual(
      new Map([
        [20_000n, 2000n],
        [30_000n, null],
        [10_000n, 1000n]
      ])
    );
    // A rate in another currency is not the merchant's: no conversion through it.
    read.mockResolvedValue(new Map([["rated", { ...rate, currency: "USD" }]]));
    const other = await loadSales(range, sourcesWith(), "CHF", now);
    expect(other.sales.filter(({ value }) => value === null)).toHaveLength(2);
    // Not read by a majority: no total at all.
    read.mockResolvedValue(null);
    await expect(loadSales(range, sourcesWith(), "CHF", now)).rejects.toMatchObject({
      failure: "unread"
    });
  });

  it("count a payment page's sale, never a deposit to a page whose sale nothing proves", async () => {
    const item: ActivityItem = {
      id: "sale",
      source: "page",
      timestamp: paidAt,
      note: "",
      fiat: { minor: 1746, digits: 2, currency: "CHF" },
      sats: 18_420n,
      state: null,
      rest: null,
      by: { kind: "page", id: "a1".repeat(16), name: "Workshop" },
      payments: [
        {
          id: "p1",
          direction: "receive",
          status: "completed",
          amountSats: 18_420n,
          feeSats: 0n,
          timestamp: paidAt,
          network: "bitcoin"
        }
      ],
      link: null
    };
    jest
      .spyOn(exportLoad, "loadPeriodItems")
      .mockResolvedValue([item, { ...item, id: "deposit", fiat: null, saleUntold: true }]);
    const { sales } = await loadSales(range, sourcesWith(), "CHF", now);
    expect(sales.map(({ row, value }) => [row.item.id, value])).toEqual([
      ["sale", { minor: 1746n, digits: 2 }]
    ]);
  });

  it("tell those paid by bank card apart, over the days their records cover only", async () => {
    const sources = sourcesWith([cardSale("a"), cardSale("b", now - 3 * DAY)]);
    const day = await loadSales(range, sources, "CHF", now);
    expect(day.sales).toEqual([]);
    expect(day.cardSales).toEqual([{ minor: 1250, digits: 2, currency: "CHF" }]);

    const within = { start: now - CARD_KNOWN_SECONDS, end: now };
    expect((await loadSales(within, sources, "CHF", now)).cardSales).toHaveLength(2);
    const past = { start: within.start - 1, end: now };
    expect((await loadSales(past, sources, "CHF", now)).cardSales).toBeNull();
    expect(CARD_KNOWN_SECONDS).toBeLessThan(ACTIVITY_LOOKBACK_SECONDS);
    // 30 days, the day an hour longer, always hold within it.
    expect(CARD_KNOWN_SECONDS).toBeGreaterThan(30 * DAY + 3600);
  });

  it("are not told while anything they need was not read, or a sale paid has no amount yet", async () => {
    await expect(loadSales(range, sourcesWith([], 1), "CHF", now)).rejects.toMatchObject({
      failure: "unread"
    });
    await expect(
      loadSales(range, { ...sourcesWith(), invoices: null }, "CHF", now)
    ).rejects.toMatchObject({ failure: "unread" });
    // A sale told paid whose amount the wallet does not know yet.
    const receiving = sourcesWith();
    receiving.records!.links = [
      {
        id: "1".repeat(64),
        saleAuthor: "2".repeat(64),
        key: new Uint8Array(32),
        relays: [],
        createdAt: paidAt,
        fiat: { minor: 1000, digits: 2, currency: "CHF" },
        note: "",
        endsAt: now + DAY,
        final: { status: "paid", received: 0n, due: 1000n, lightning: [], transactions: [] },
        by: null
      }
    ];
    await expect(loadSales(range, receiving, "CHF", now)).rejects.toMatchObject({
      failure: "receiving"
    });
    sdk.fakeWallet.payments = [payment("sale", 18_420, hashOf(7))];
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await expect(loadSales(range, sourcesWith(), "CHF", now)).rejects.toMatchObject({
      failure: "unread"
    });
  });
});
