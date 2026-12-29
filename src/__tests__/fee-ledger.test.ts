import { encodeWalletSecret } from "@/lib/breez/secret";
import type { WalletPayment } from "@/lib/breez/types";
import {
  feeDayEnd,
  feeDayOf,
  feeDayStart,
  feeMonthStartDay,
  lastClosedFeeDay,
  lastClosedFeeMonthDay
} from "@/lib/fees/fee-day";
import { feeTransferId, internalTransferId } from "@/lib/fees/fee-id";
import { feeLedger, feeLedgerStart } from "@/lib/fees/fee-ledger";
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
 * What a wallet owes sattle.me (src/lib/fees/): the days and the months, what became of each receipt's
 * share to convert, the fee of a payment, and the ledger month by month. Fictitious payments.
 */

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const key = deriveFeeKey(deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC })));
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const START = Date.UTC(2026, 11, 31, 23) / 1000;
const DAY = 86_400;
/** The seventh day of the fees, at noon. */
const T = START + 6 * DAY + DAY / 2;
/** The last days of January, February and March 2027. */
const [JAN, FEB, MAR] = [30, 58, 89] as const;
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

  it("make the calendar's months, whatever their length and the year", () => {
    const lengths = new Set<number>();
    for (let month = 0; month < 30; month += 1) {
      const first = feeDayOf(Date.UTC(2027, month, 1, 12) / 1000);
      const last = feeDayOf(Date.UTC(2027, month + 1, 0, 12) / 1000);
      lengths.add(last - first + 1);
      for (const day of [first, first + 14, last]) expect(feeMonthStartDay(day)).toBe(first);
      expect(feeMonthStartDay(last + 1)).toBe(last + 1);
      expect(feeDayStart(first)).toBe(Date.UTC(2027, month, 1) / 1000 - 3_600);
    }
    // February 2028 has 29 days.
    expect([...lengths].sort()).toEqual([28, 29, 30, 31]);
    expect([JAN, FEB, MAR].map((day) => feeMonthStartDay(day + 1))).toEqual([31, 59, 90]);
  });

  it("make months over an hour after their end, none during the first", () => {
    expect(lastClosedFeeMonthDay(START)).toBeLessThan(0);
    expect(lastClosedFeeMonthDay(feeDayStart(14))).toBe(-1);
    expect(lastClosedFeeMonthDay(feeDayEnd(JAN) + 3_599)).toBe(-1);
    expect(lastClosedFeeMonthDay(feeDayEnd(JAN) + 3_600)).toBe(JAN);
    expect(lastClosedFeeMonthDay(feeDayEnd(FEB) + 3_599)).toBe(JAN);
    expect(lastClosedFeeMonthDay(feeDayEnd(FEB) + 3_600)).toBe(FEB);
    // December's, in the new year.
    expect(lastClosedFeeMonthDay(Date.UTC(2028, 0, 1) / 1000)).toBe(364);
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
    now = noon(JAN + 1),
    of: Partial<FeeContext> = {},
    subject: FeeSubject = "account"
  ) => {
    const read = feeLedger({ payments, key, walletId: WALLET, subject, context: context(of), now });
    return {
      ...read,
      /** What leaves now for the months over. */
      transfer: () => read.plan("closed", 1_000_000n).transfers[0] ?? null
    };
  };

  beforeEach(() => jest.spyOn(console, "warn").mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it("sends all that is owed for the months over in one transfer, this month's not yet", () => {
    const twice = received(4);
    const of = ledger([
      ...[received(4), twice, { ...twice }, received(JAN)],
      ...[sent(4, 70n), received(JAN + 1)]
    ]);
    // 4: 140 − 70. The month's last day: 70. The next month's first day, today: 70.
    expect(of.dueSats).toBe(210n);
    expect(of.transfer()).toEqual({ day: JAN, dueSats: 140n, seq: 0 });
    // A wallet to empty: this month's apart, the first transfer the one any other device sends.
    expect(of.plan("now", 210n)).toEqual({
      transfers: [
        { day: JAN, dueSats: 140n, seq: 0 },
        { day: JAN + 1, dueSats: 70n, seq: 0 }
      ],
      left: false
    });
    expect(of.plan("now", 209n)).toEqual({
      transfers: [{ day: JAN, dueSats: 140n, seq: 0 }],
      left: true
    });
    // Nothing during the month, nor in the hour after its end.
    for (const now of [noon(6), noon(JAN), feeDayEnd(JAN) + 100]) {
      expect(ledger([received(5)], now)).toMatchObject({ dueSats: 70n });
      expect(ledger([received(5)], now).plan("closed", 1_000n)).toEqual({
        transfers: [],
        left: false
      });
    }
  });

  it("settles three late months at once, then nothing, then a late receipt of theirs alone", () => {
    const late = [0, JAN, JAN + 1, FEB, MAR].map((day) => received(day));
    const now = noon(MAR + 1);
    expect(ledger(late, now).plan("closed", 350n)).toEqual({
      transfers: [{ day: MAR, dueSats: 350n, seq: 0 }],
      left: false
    });
    const settled = [...late, sent(MAR, 350n)];
    expect(ledger(settled, now).dueSats).toBe(0n);
    expect(ledger(settled, now).plan("closed", 1_000n)).toEqual({ transfers: [], left: false });
    const more = [...settled, received(1, { amountSats: 5_000n })];
    expect(ledger(more, now).transfer()).toEqual({ day: MAR, dueSats: 35n, seq: 1 });
  });

  it("sends at the month's end what a wallet emptied during it, or a daily version, did not", () => {
    // Emptied on day 14, received again since.
    const emptied = [received(3), received(14), sent(14, 140n), received(20)];
    expect(ledger(emptied, noon(21)).transfer()).toBeNull();
    expect(ledger(emptied).transfer()).toEqual({ day: JAN, dueSats: 70n, seq: 0 });
    // Emptied on the month's last day itself.
    const last = [received(JAN), sent(JAN, 70n), received(JAN, { timestamp: noon(JAN) + 60 })];
    expect(ledger(last).transfer()).toEqual({ day: JAN, dueSats: 70n, seq: 1 });
    // A device still on the version that sends every day, between two months' ends.
    const daily = [27, 28, 29, JAN, JAN + 1, JAN + 2];
    const both = daily.flatMap((day) => [received(day), sent(day, 70n)]);
    expect(ledger(both, noon(JAN + 3))).toMatchObject({ dueSats: 0n });
    expect(ledger([...both, received(FEB)], noon(FEB + 1)).transfer()).toEqual({
      day: FEB,
      dueSats: 70n,
      seq: 0
    });
  });

  it("names the last month's end whatever its receipts, so that two devices give one id", () => {
    expect(ledger([received(1)]).transfer()).toMatchObject({ day: JAN, seq: 0 });
    expect(ledger([received(1), received(JAN)]).transfer()).toMatchObject({ day: JAN, seq: 0 });
    // On any day of the month after.
    expect(ledger([received(1)], noon(FEB)).transfer()).toMatchObject({ day: JAN, seq: 0 });
  });

  it("sends up to the last day the balance covers whole, the rest later", () => {
    const days = [received(0), received(2), received(4)];
    // Named after the month's last day all the same: a device that sees more sats gives this id too.
    expect(ledger(days).plan("closed", 209n)).toEqual({
      transfers: [{ day: JAN, dueSats: 140n, seq: 0 }],
      left: true
    });
    expect(ledger(days).plan("closed", 69n)).toEqual({ transfers: [], left: true });
    expect(ledger([...days, sent(JAN, 140n)]).plan("closed", 70n)).toEqual({
      transfers: [{ day: JAN, dueSats: 70n, seq: 1 }],
      left: false
    });
  });

  it("counts a transfer still leaving, with its cost, and never one that failed", () => {
    expect(ledger([received(5), sent(5, 60n, { status: "pending", feeSats: 10n })]).dueSats).toBe(
      0n
    );
    const failed = ledger([received(4), received(5), sent(JAN, 140n, { status: "failed" })]);
    expect(failed.transfer()).toEqual({ day: JAN, dueSats: 140n, seq: 1 });
    // The next month's transfer takes them over.
    const months = [received(4), sent(JAN, 70n, { seq: 15, status: "failed" })];
    expect(ledger(months, noon(FEB + 1)).transfer()).toEqual({ day: FEB, dueSats: 70n, seq: 0 });
  });

  it("takes what was sent twice off the next fees", () => {
    // From a device whose clock was wrong: 70 sats twice.
    const both = [received(0), received(1), sent(0, 70n), sent(1, 140n)];
    expect(ledger(both).dueSats).toBe(0n);
    expect(ledger([...both, received(2)]).transfer()).toBeNull();
    expect(ledger([...both, received(2), received(4)]).transfer()).toEqual({
      day: JAN,
      dueSats: 70n,
      seq: 0
    });
  });

  it("puts the fees of a release on the day it was made, however old its receipts", () => {
    const old = received(0);
    const of = {
      splits: splits({ splitReleases: [release(feeDayStart(0), feeDayEnd(0), noon(20))] })
    };
    // The receipts themselves are before the ledger's start.
    const settled = [1, 2, 3, 4, 5, 19].map((day) => sent(day, 0n));
    expect(ledger([old, ...settled], noon(JAN + 1), of).transfer()).toEqual({
      day: JAN,
      dueSats: 30n,
      seq: 0
    });
  });

  it("starts after a transfer, with enough of them a week before the last one", () => {
    const start = (days: number[], subject: FeeSubject = "account") =>
      feeLedgerStart(
        days.map((day) => sent(day, 1n)),
        key,
        WALLET,
        subject
      );
    const start0 = { first: 0, settled: [] };
    expect(start([])).toEqual(start0);
    expect(start([], "card")).toEqual({ first: 31, settled: [] });
    expect(start([1, 2, 3, 4, 20])).toEqual(start0);
    expect(start([1, 2, 3, 4, 5, 11])).toEqual(start0);
    expect(start([12, 5, 4, 3, 2, 1, 0])).toEqual({
      first: 2,
      settled: [1, 2, 3, 4, 5, 12]
    });
    // Neither one that failed nor one sent before its day was over tells where all is settled.
    const others = [
      sent(6, 1n, { status: "failed" }),
      sent(7, 1n, { timestamp: noon(7) }),
      ...[1, 2, 3, 4, 5, 20].map((day) => sent(day, 1n))
    ];
    expect(feeLedgerStart(others, key, WALLET, "account").settled).toEqual([1, 2, 3, 4, 5, 20]);
    // The days before it are taken as settled.
    const sends = [3, 4, 5, 6, 7, 20].map((day) => sent(day, 0n));
    expect(ledger([received(3), ...sends], noon(21)).dueSats).toBe(0n);
  });

  it("stays exact over the months, whatever its start leaves behind", () => {
    const payments: WalletPayment[] = [];
    let owed = 0n;
    let paid = 0n;
    const receive = (day: number, amountSats: bigint) => {
      payments.push(received(day, { amountSats }));
      owed += (((amountSats * 70n) / 100n) * 100n) / 10_000n;
    };
    const send = (day: number, sats: bigint, seq: number) => {
      payments.push(sent(day, sats, { seq }));
      paid += sats;
    };
    const planned = (day: number) => ledger(payments, feeDayEnd(day) + 4_000).transfer();
    let ends = 0;
    for (let day = 0; day < 731; day += 1) {
      receive(day, 10_000n + 100n * BigInt(day % 11));
      // The version that sends every day, until the middle of February.
      if (day < 45) {
        send(day, owed - paid, 0);
        continue;
      }
      if (feeMonthStartDay(day + 1) !== day + 1) continue;
      ends += 1;
      // The app closed for months.
      if ([5, 8, 14, 15].includes(ends)) continue;
      // Known in the next month only.
      if (ends === 3 || ends === 12) receive(day - 35, 50_000n);
      // A device whose clock is late sends the month before under its own end: it leaves twice.
      if (ends === 6 || ends === 9) {
        const before = feeMonthStartDay(day) - 1;
        const [all, late] = [planned(day)!, planned(before)!];
        send(before, late.dueSats, late.seq);
        send(day, all.dueSats, all.seq);
        continue;
      }
      const transfer = planned(day);
      if (transfer !== null) send(day, transfer.dueSats, transfer.seq);
      expect(planned(day)).toBeNull();
      // All that is owed, never more than what had already left.
      expect([day, paid]).toEqual([day, transfer === null && paid > owed ? paid : owed]);
    }
    expect(ends).toBe(23);
    expect(paid).toBe(owed);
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

  it("counts the fees of a card's wallet on its own terms", () => {
    const of = ledger([received(30), received(31)], noon(FEB + 1), {}, "card");
    expect(of.transfer()).toEqual({ day: FEB, dueSats: 50n, seq: 0 });
  });
});
