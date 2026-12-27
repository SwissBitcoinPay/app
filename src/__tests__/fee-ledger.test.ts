import { encodeWalletSecret } from "@/lib/breez/secret";
import type { WalletPayment } from "@/lib/breez/types";
import { feeDayEnd, feeDayOf, feeDayStart, lastClosedFeeDay } from "@/lib/fees/fee-day";
import { feeTransferId, internalTransferId } from "@/lib/fees/fee-id";
import { feeLedger, firstOpenFeeDay } from "@/lib/fees/fee-ledger";
import {
  cardFeeOf,
  feeOf,
  feeTotal,
  type FeeContext,
  type FeeSubject,
  type PaymentFee
} from "@/lib/fees/fee-of";
import { coveredBySale, releaseOf, saleWindows } from "@/lib/fees/sale-windows";
import type { AccountSplits } from "@/lib/settings/merchant";
import { deriveFeeKey, deriveTeamKeys } from "@/lib/team/keys";

/*
 * What a wallet owes sattle.me (src/lib/fees/): the days, what became of each receipt's share to
 * convert, the fee of a payment, and the ledger day by day. Fictitious payments.
 */

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const key = deriveFeeKey(deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC })));
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const START = Date.UTC(2026, 11, 31, 23) / 1000;
const DAY = 86_400;
/** The seventh day of the fees, at noon. */
const T = START + 6 * DAY + DAY / 2;
const TXID = "ab".repeat(32);

let next = 0;
function payment(patch: Partial<WalletPayment> = {}): WalletPayment {
  next += 1;
  return {
    id: `payment-${next}`,
    direction: "receive",
    status: "completed",
    amountSats: 10_000n,
    feeSats: 0n,
    timestamp: T,
    network: "lightning",
    ...patch
  };
}

const splits = (patch: Partial<AccountSplits> = {}): AccountSplits => ({
  bitcoinPercent: 70,
  splitSince: START - 100 * DAY,
  formerSplits: [],
  splitReleases: [],
  ...patch
});

const context = (patch: Partial<FeeContext> = {}): FeeContext => ({
  key,
  cardSends: { ids: new Set(), through: T + 100 * DAY },
  splits: splits(),
  sales: [],
  legacyTransfers: new Set(),
  recovered: { txids: new Set(), through: T + 100 * DAY },
  ...patch
});

const release = (since: number, through: number, at = through) => ({ since, through, at });

describe("the fees' days", () => {
  it("start at midnight in Zurich, the first with 2027, the cards' first with February", () => {
    expect(feeDayStart(0)).toBe(START);
    expect(feeDayOf(START - 1)).toBe(-1);
    expect(feeDayOf(START)).toBe(0);
    expect(feeDayOf(feeDayEnd(0) - 1)).toBe(0);
    expect(feeDayOf(feeDayEnd(0))).toBe(1);
    expect(feeDayStart(31)).toBe(Date.UTC(2027, 0, 31, 23) / 1000);
  });

  it("are over an hour after their end", () => {
    expect(lastClosedFeeDay(feeDayEnd(4) + 3_599)).toBe(3);
    expect(lastClosedFeeDay(feeDayEnd(4) + 3_600)).toBe(4);
    expect(lastClosedFeeDay(START)).toBeLessThan(0);
  });
});

describe("what became of the share to convert", () => {
  const sale = (oid: string, paymentHash = "a", at = T) => ({ oid, at, paymentHash });
  const paid = new Set(["a", "b"]);

  it("reads the windows of the sales paid, whichever the version of their oid", () => {
    const at = START + 10;
    expect(
      saleWindows(
        [
          sale(`sattle-split-2:${at + 200}:${at + 300}`, "b"),
          sale(`sattle-split-1:${at + 100}`),
          // Its payment failed, or never left; a sale of "Sell".
          sale(`sattle-split-2:${at + 300}:${at + 400}`, "c"),
          sale("6f1d2c3b-4a59-4e68-9d7c-8b6a5f4e3d2c")
        ],
        paid,
        splits()
      )
    ).toEqual([
      // The first version does not say since when: since the split of its time.
      { since: splits().splitSince, checkpoint: at + 100 },
      { since: at + 200, checkpoint: at + 300 }
    ]);
    // Or since the sale before it.
    expect(
      saleWindows(
        [sale(`sattle-split-1:${at + 100}`), sale(`sattle-split-1:${at + 300}`, "b")],
        paid,
        splits()
      )[1]
    ).toEqual({ since: at + 100, checkpoint: at + 300 });
    // The share changed since: the start of the one of its time.
    expect(
      saleWindows(
        [sale(`sattle-split-1:${at + 100}`, "a", at + 150)],
        paid,
        splits({ splitSince: at + 200, formerSplits: [{ since: at, bitcoinPercent: 50 }] })
      )
    ).toEqual([{ since: at, checkpoint: at + 100 }]);
  });

  it("covers a receipt after a window's start, up to its end", () => {
    const window = { since: 100, checkpoint: 200 };
    expect([100, 101, 200, 201].map((at) => coveredBySale(at, [window]))).toEqual([
      false,
      true,
      true,
      false
    ]);
    const kept = release(100, 200, 250);
    expect([100, 101, 200, 201].map((at) => releaseOf(at, [kept]))).toEqual([
      null,
      kept,
      kept,
      null
    ]);
  });
});

describe("the fee on a payment received", () => {
  const fee = (
    patch: Partial<WalletPayment> = {},
    of: Partial<FeeContext> = {},
    subject: FeeSubject = "account"
  ) => feeOf(payment(patch), subject, context(of));

  it("is 1 % of the share kept in bitcoin, rounded down", () => {
    // 1 % of 70 % of 42 500 sats: 297.5.
    expect(fee({ amountSats: 42_500n })).toEqual({
      keptSats: 297n,
      releasedSats: 0n,
      releasedAt: null,
      keptPercent: 70
    });
    const at = (bitcoinPercent: number) => fee({}, { splits: splits({ bitcoinPercent }) });
    expect(at(100)).toMatchObject({ keptSats: 100n, keptPercent: 100 });
    expect(at(0)).toMatchObject({ keptSats: 0n, releasedSats: 0n, keptPercent: 0 });
    expect(fee({ amountSats: 99n }, { splits: splits({ bitcoinPercent: 100 }) })).toMatchObject({
      keptSats: 0n
    });
  });

  it("is that of the split of its time", () => {
    const of = {
      splits: splits({
        bitcoinPercent: 20,
        splitSince: T,
        formerSplits: [{ since: START, bitcoinPercent: 80 }]
      })
    };
    expect(fee({ timestamp: T }, of)).toMatchObject({ keptSats: 80n, keptPercent: 80 });
    expect(fee({ timestamp: T + 1 }, of)).toMatchObject({ keptSats: 20n, keptPercent: 20 });
  });

  it("adds the share to convert once kept in bitcoin, unless it was sold", () => {
    const releases = splits({ splitReleases: [release(T - 10, T, T + 50)] });
    const sales = [{ since: T - 10, checkpoint: T }];
    // Together 1 % of the whole payment.
    const released = fee({ amountSats: 42_500n }, { splits: releases }) as PaymentFee;
    expect(released).toEqual({
      keptSats: 297n,
      releasedSats: 128n,
      releasedAt: T + 50,
      keptPercent: 70
    });
    expect(feeTotal(released)).toBe(425n);
    expect(fee({}, { splits: releases, sales })).toMatchObject({ releasedSats: 0n });
    expect(fee({}, { sales })).toMatchObject({ keptSats: 70n, releasedSats: 0n });
    // The sales not read: whether it was sold is not known; what is kept is.
    const unread = fee({}, { splits: releases, sales: null }) as PaymentFee;
    expect(unread).toMatchObject({ keptSats: 70n, releasedSats: "unknown" });
    expect(feeTotal(unread)).toBe(70n);
    expect(fee({}, { sales: null })).toMatchObject({ keptSats: 70n, releasedSats: 0n });
  });

  it("is none on what is no taking, nor before the fees", () => {
    expect(fee({ timestamp: START - 1 })).toBeNull();
    // Received before them, released since: free all the same.
    expect(
      fee(
        { timestamp: START - 1 },
        { splits: splits({ splitReleases: [release(START - 10, START + 10)] }) }
      )
    ).toBeNull();
    expect(fee({ timestamp: START })).not.toBeNull();
    expect(fee({ direction: "send" })).toBeNull();
    expect(fee({ status: "pending" })).toBeNull();
    expect(fee({ status: "failed" })).toBeNull();
    expect(fee({ amountSats: 0n })).toBeNull();
    expect(fee({ network: "unknown" })).toBeNull();
    // The v2 app's funds.
    expect(fee({ senderComment: "sbp-v2-migration" })).toBeNull();
    expect(
      fee({ network: "bitcoin", txId: TXID }, { legacyTransfers: new Set([TXID]) })
    ).toBeNull();
  });

  it("is taken on-chain, but on the wallet's own funds recovered", () => {
    const deposit = { network: "bitcoin", txId: TXID.toUpperCase() } as const;
    expect(fee(deposit)).toMatchObject({ keptSats: 70n });
    expect(fee({ network: "bitcoin" })).toBeNull();
    expect(fee(deposit, { recovered: { txids: new Set([TXID]), through: T + DAY } })).toBeNull();
    // Not read up to it: not known.
    expect(fee(deposit, { recovered: null })).toBe("unknown");
    expect(fee(deposit, { recovered: { txids: new Set(), through: T - 1 } })).toBe("unknown");
  });

  it("is taken on a Spark transfer from outside, as on any receipt, never on a card's return", () => {
    const spark = { network: "spark" } as const;
    expect(fee(spark)).toMatchObject({ keptSats: 70n });
    const marked = { ...spark, id: internalTransferId(key) };
    expect(fee(marked)).toBeNull();
    // Told by its id alone, the cards' wallets not read.
    expect(fee(marked, { cardSends: null })).toBeNull();
    // An earlier version's return: found among what the cards' wallets sent.
    const cardSends = { ids: new Set(["old-return"]), through: T };
    expect(fee({ ...spark, id: "Old-Return" }, { cardSends })).toBeNull();
    expect(fee(spark, { cardSends: null })).toBe("unknown");
    expect(fee({ ...spark, timestamp: T + 1 }, { cardSends })).toBe("unknown");
  });

  it("is 0.5 % on what a card's wallet receives from February on, its transfers free", () => {
    const at = feeDayStart(31);
    const card = (patch: Partial<WalletPayment>) => fee({ timestamp: at, ...patch }, {}, "card");
    expect(card({ amountSats: 4_199n })).toEqual({
      keptSats: 20n,
      releasedSats: 0n,
      releasedAt: null,
      keptPercent: null
    });
    expect(card({ timestamp: at - 1 })).toBeNull();
    expect(card({ network: "spark" })).toBeNull();
    // As the card's history tells it, on a device without the card's wallet.
    type Movement = Parameters<typeof cardFeeOf>[0];
    const movement: Movement = {
      kind: "recharge",
      way: "invoice",
      at: at * 1000,
      amountSats: 4_199n
    };
    expect(cardFeeOf(movement)).toBe(20n);
    expect(cardFeeOf({ ...movement, at: at * 1000 - 1 })).toBeNull();
    expect(cardFeeOf({ ...movement, way: "main" })).toBeNull();
    expect(cardFeeOf({ ...movement, kind: "return" })).toBeNull();
  });
});

describe("the ledger", () => {
  /** Noon of `day`, in the split of 70 % in bitcoin. */
  const noon = (day: number) => feeDayStart(day) + DAY / 2;
  const received = (day: number, patch: Partial<WalletPayment> = {}) =>
    payment({ timestamp: noon(day), ...patch });
  const sent = (
    day: number,
    amountSats: bigint,
    { seq = 0, ...patch }: Partial<WalletPayment> & { seq?: number } = {}
  ) =>
    payment({
      id: feeTransferId(key, WALLET, day, seq),
      direction: "send",
      network: "spark",
      amountSats,
      timestamp: feeDayEnd(day) + 4_000,
      ...patch
    });
  const ledger = (
    payments: WalletPayment[],
    now = noon(6),
    of: Partial<FeeContext> = {},
    subject: FeeSubject = "account"
  ) => feeLedger({ payments, key, walletId: WALLET, subject, context: context(of), now });

  beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it("counts each day's fees, what was sent for it taken off, today's not sent yet", () => {
    const twice = received(4);
    const of = ledger([received(4), twice, { ...twice }, received(5), sent(4, 70n), received(6)]);
    // 4: 140 − 70. 5: 70. 6: 70, today.
    expect(of.dueSats).toBe(210n);
    expect(of.plan("closed")).toEqual([
      { day: 4, dueSats: 70n, seq: 1 },
      { day: 5, dueSats: 70n, seq: 0 }
    ]);
    expect(of.plan("now")).toHaveLength(3);
    // The hour after the day's end is not over.
    expect(ledger([received(5)], feeDayEnd(5) + 100).plan("closed")).toEqual([]);
  });

  it("counts a transfer still leaving, with its cost, and never one that failed", () => {
    expect(ledger([received(5), sent(5, 60n, { status: "pending", feeSats: 10n })]).dueSats).toBe(
      0n
    );
    const failed = ledger([received(5), sent(5, 70n, { status: "failed" })]);
    expect(failed.plan("closed")).toEqual([{ day: 5, dueSats: 70n, seq: 1 }]);
    // Sent for too much: nothing comes back, and no other day pays less.
    expect(ledger([received(4), sent(4, 500n), received(5)]).dueSats).toBe(70n);
  });

  it("puts the fees of a release on the day it was made, however old its receipts", () => {
    const old = received(0);
    const of = {
      splits: splits({ splitReleases: [release(feeDayStart(0), feeDayEnd(0), noon(20))] })
    };
    const settled = sent(19, 1n);
    expect(ledger([old, settled], noon(21), of).plan("closed")).toEqual([
      { day: 20, dueSats: 30n, seq: 0 }
    ]);
  });

  it("leaves the days before the last one sent less a week as settled", () => {
    expect(firstOpenFeeDay("account", null)).toBe(0);
    expect(firstOpenFeeDay("card", null)).toBe(31);
    expect(firstOpenFeeDay("account", 20)).toBe(13);
    expect(firstOpenFeeDay("card", 33)).toBe(31);
    const of = ledger([received(12), received(13), sent(20, 1n)], noon(21));
    expect(of.plan("closed").map(({ day }) => day)).toEqual([13]);
  });

  it("says when a receipt of the week cannot be told, and leaves an older one", () => {
    const spark = { network: "spark" } as const;
    const unread = { cardSends: null };
    expect(ledger([received(5, spark)], noon(6), unread)).toMatchObject({
      dueSats: 0n,
      undecided: true
    });
    expect(ledger([received(5, spark)], noon(12), unread).undecided).toBe(false);
    // Whether what was released was sold: its day is the release's.
    const of = {
      sales: null,
      splits: splits({ splitReleases: [release(feeDayStart(0), feeDayEnd(0), noon(5))] })
    };
    expect(ledger([received(0)], noon(6), of)).toMatchObject({ dueSats: 70n, undecided: true });
  });

  it("sends a month a pass, and gives a day up after sixteen transfers", () => {
    const days = Array.from({ length: 40 }, (_, day) => received(day));
    expect(ledger(days, noon(41)).plan("closed")).toHaveLength(31);
    const failed = sent(5, 70n, { seq: 15, status: "failed" });
    const of = ledger([received(5), failed]);
    expect(of.dueSats).toBe(0n);
    expect(of.plan("closed")).toEqual([]);
    expect(
      ledger([received(5), sent(5, 70n, { seq: 14, status: "failed" })]).plan("closed")
    ).toEqual([{ day: 5, dueSats: 70n, seq: 15 }]);
  });

  it("counts the fees of a card's wallet on its own terms", () => {
    const of = ledger([received(30), received(31)], noon(33), {}, "card");
    expect(of.plan("closed")).toEqual([{ day: 31, dueSats: 50n, seq: 0 }]);
  });
});
