import type { WalletPayment } from "@/lib/breez/types";
import { internalTransferId } from "@/lib/fees/fee-id";
import type { SaleWindow } from "@/lib/fees/sale-windows";
import {
  everConverts,
  lastSplitCheckpoint,
  paidHashes,
  pendingFloor,
  pendingSplit,
  splitCheckpointOf,
  splitDue,
  splitOid,
  splitReceipts,
  splitWindowOf,
  splitWithin,
  type SplitExclusions,
  type SplitOrder
} from "@/lib/mtpelerin/split";
import type { AccountSplits } from "@/lib/settings/merchant";

/*
 * The split's sale (src/lib/mtpelerin/split.ts): what a proposal
 * counts of the wallet's receipts, and where the last sale stands.
 */

const SINCE = 1_763_164_800;
const NOW = SINCE + 86_400;
const LEGACY_TXID = "ab".repeat(32);
const KEY = new Uint8Array(32).fill(1);
/** The cards' wallets read up to NOW: they sent "Card-Return" once. */
const exclusions: SplitExclusions = {
  legacyTransfers: new Set([LEGACY_TXID]),
  origin: { key: KEY, cardSends: { ids: new Set(["card-return"]), through: NOW + 10 } }
};

let next = 0;
function payment(patch: Partial<WalletPayment> = {}): WalletPayment {
  next += 1;
  return {
    id: `payment-${next}`,
    direction: "receive",
    status: "completed",
    amountSats: 10_000n,
    feeSats: 0n,
    timestamp: SINCE + 100 + next,
    network: "lightning",
    ...patch
  };
}

const splits = (patch: Partial<AccountSplits> = {}): AccountSplits => ({
  bitcoinPercent: 80,
  splitSince: SINCE,
  formerSplits: [],
  splitReleases: [],
  ...patch
});

const due = (
  payments: WalletPayment[],
  fiatPercent = 20,
  since = SINCE,
  nowSeconds = NOW,
  excluded = exclusions
) =>
  splitDue(
    splitReceipts({
      payments,
      since,
      nowSeconds,
      splits: splits({ bitcoinPercent: 100 - fiatPercent }),
      exclusions: excluded
    })
  );

describe("the split's sale", () => {
  it("writes the receipts a sale counted as its order's oid, and reads no other oid as one", () => {
    // IRREVERSIBLE: the orders made carry it; read back on every device of the owner's.
    expect(splitOid(1_763_164_800, 1_763_168_400)).toBe("sattle-split-2:1763164800:1763168400");
    expect(splitOid(0, 1_763_168_400)).toBe("sattle-split-2:0:1763168400");
    expect(splitWindowOf("sattle-split-2:1763164800:1763168400")).toEqual({
      since: 1_763_164_800,
      checkpoint: 1_763_168_400
    });
    expect(splitCheckpointOf("sattle-split-2:0:1763168400")).toBe(1_763_168_400);
    // The first version, still read: its checkpoint alone.
    expect(splitWindowOf("sattle-split-1:1763164800")).toEqual({
      since: null,
      checkpoint: 1_763_164_800
    });
    // A sale of "Sell" (a UUID), no oid, another prefix, times out of shape.
    for (const other of [
      "6f1d2c3b-4a59-4e68-9d7c-8b6a5f4e3d2c",
      null,
      "",
      "sattle-split-3:1763164800:1763168400",
      "sattle-split-2:1763164800",
      "sattle-split-2:1763168400:1763168400",
      "sattle-split-2:1763168401:1763168400",
      "sattle-split-2:00:1763168400",
      "sattle-split-2:-1:1763168400",
      "sattle-split-1:176316480",
      "sattle-split-1:17631648000",
      "sattle-split-1:0763164800",
      "sattle-split-1:1763164800 ",
      "x sattle-split-1:1763164800"
    ]) {
      expect(splitWindowOf(other)).toBeNull();
      expect(splitCheckpointOf(other)).toBeNull();
    }
    for (const bad of [0, -1, 1.5, 999_999_999, 10_000_000_000, Number.NaN]) {
      expect(() => splitOid(0, bad)).toThrow(RangeError);
    }
    for (const bad of [-1, 1.5, 1_763_168_400, 1_763_168_401, Number.NaN]) {
      expect(() => splitOid(bad, 1_763_168_400)).toThrow(RangeError);
    }
  });

  it("counts the fiat share of what the wallet received since the last sale, rounded down", () => {
    const first = payment({ amountSats: 60_000n, timestamp: SINCE + 10 });
    const second = payment({
      amountSats: 40_001n,
      timestamp: SINCE + 500,
      network: "bitcoin",
      txId: "ef".repeat(32)
    });
    expect(due([second, first])).toEqual({
      receivedSats: 100_001n,
      receipts: 2,
      // 20 % of 100 001 sats: 20 000.2.
      dueSats: 20_000n,
      fiatPercent: 20,
      checkpoint: SINCE + 500
    });
    // The owner's deposit counts as any receipt.
    expect(due([payment({ amountSats: 1n })], 100)).toMatchObject({ dueSats: 1n });
    // A share of nothing to sell: nothing waits.
    expect(due([payment({ amountSats: 4n })], 20)).toBeNull();
    expect(due([first], 0)).toBeNull();
  });

  it("counts nothing of before the last sale, and tells when nothing counts", () => {
    const old = payment({ timestamp: SINCE - 1 });
    const edge = payment({ timestamp: SINCE });
    const fresh = payment({ timestamp: SINCE + 1, amountSats: 500n });
    expect(due([old, edge])).toBeNull();
    expect(due([])).toBeNull();
    expect(due([old, edge, fresh])).toEqual({
      receivedSats: 500n,
      receipts: 1,
      dueSats: 100n,
      fiatPercent: 20,
      checkpoint: SINCE + 1
    });
  });

  it("never counts what the wallet sent, a failed receipt, nor a payment twice", () => {
    const sale = payment({ amountSats: 1_000n });
    expect(
      due([
        sale,
        { ...sale },
        payment({ direction: "send" }),
        payment({ status: "failed" }),
        payment({ amountSats: 0n })
      ])
    ).toMatchObject({ receivedSats: 1_000n, receipts: 1 });
  });

  it("leaves out a card's return and the funds migrated from the v2 app", () => {
    const sale = payment({ amountSats: 1_000n });
    // A card's return: told by its id, or found among what the cards' wallets sent.
    const cardReturn = payment({
      id: internalTransferId(KEY),
      network: "spark",
      amountSats: 50_000n
    });
    const oldReturn = payment({ id: "Card-Return", network: "spark", amountSats: 50_000n });
    // A transfer the SDK cannot tell may be one.
    const untold = payment({ network: "unknown", amountSats: 50_000n });
    // The v2 wallet's coins, moved on-chain by the migration.
    const migrated = payment({ network: "bitcoin", txId: LEGACY_TXID, amountSats: 900_000n });
    const deposit = payment({ network: "bitcoin", txId: "cd".repeat(32), amountSats: 2_000n });
    expect(due([sale, cardReturn, oldReturn, untold, migrated, deposit])).toMatchObject({
      receivedSats: 3_000n,
      receipts: 2
    });
    expect(due([cardReturn, oldReturn, untold, migrated])).toBeNull();
    // The transaction as the SDK may spell it: the same one.
    expect(due([{ ...migrated, txId: LEGACY_TXID.toUpperCase() }])).toBeNull();
    // What the v2 server pays to the account's Lightning address, marked by it (LUD-12).
    const payout = payment({ amountSats: 300_000n, senderComment: "sbp-v2-migration" });
    expect(due([sale, payout])).toMatchObject({ receivedSats: 1_000n, receipts: 1 });
    // Any other comment is a payer's: counted.
    const tipped = payment({ amountSats: 2_000n, senderComment: "Thank you!" });
    expect(due([sale, tipped])).toMatchObject({ receivedSats: 3_000n, receipts: 2 });
    // The mark exactly, never a look-alike.
    const near = payment({ amountSats: 4_000n, senderComment: "SBP-V2-MIGRATION" });
    expect(due([sale, near])).toMatchObject({ receivedSats: 5_000n });
  });

  it("stops before a receipt that cannot be told yet, so that no checkpoint passes it", () => {
    const early = payment({ timestamp: SINCE + 10, amountSats: 1_000n });
    const pending = payment({ timestamp: SINCE + 20, status: "pending", amountSats: 7_000n });
    const late = payment({ timestamp: SINCE + 30, amountSats: 2_000n });
    expect(due([late, pending, early])).toEqual({
      receivedSats: 1_000n,
      receipts: 1,
      dueSats: 200n,
      fiatPercent: 20,
      checkpoint: SINCE + 10
    });
    // Completed: counted from the checkpoint the sale carried, with what came after it.
    expect(due([late, { ...pending, status: "completed" }, early], 20, SINCE + 10)).toMatchObject({
      receivedSats: 9_000n,
      checkpoint: SINCE + 30
    });
    // An on-chain receipt without its transaction yet may be the v2 wallet's coins.
    const untold = payment({ timestamp: SINCE + 20, network: "bitcoin", amountSats: 7_000n });
    expect(due([late, untold, early])).toMatchObject({ receivedSats: 1_000n, receipts: 1 });
    expect(due([late, { ...untold, txId: LEGACY_TXID }, early])).toMatchObject({
      receivedSats: 3_000n,
      checkpoint: SINCE + 30
    });
    // A pending payment the split would not count stops nothing.
    const sending = payment({ timestamp: SINCE + 5, status: "pending", direction: "send" });
    const returning = payment({ timestamp: SINCE + 5, status: "pending", network: "unknown" });
    expect(due([sending, returning, early, late])).toMatchObject({ receipts: 2 });
    // The only receipt still pending: nothing to propose yet.
    expect(due([pending])).toBeNull();
  });

  it("counts a Spark transfer from outside, and stops before one whose origin is not read", () => {
    const early = payment({ timestamp: SINCE + 10, amountSats: 1_000n });
    const spark = payment({ timestamp: SINCE + 20, network: "spark", amountSats: 4_000n });
    const late = payment({ timestamp: SINCE + 30, amountSats: 2_000n });
    const all = [early, spark, late];
    expect(due(all)).toMatchObject({ receivedSats: 7_000n, receipts: 3 });
    const unread = { ...exclusions, origin: { key: KEY, cardSends: null } };
    expect(due(all, 20, SINCE, NOW, unread)).toMatchObject({ receipts: 1 });
    // Never read for a week: left out for good, the others counted.
    const week = SINCE + 20 + 7 * 86_400;
    expect(due(all, 20, SINCE, week, unread)).toMatchObject({ receipts: 1 });
    expect(due(all, 20, SINCE, week + 1, unread)).toMatchObject({
      receivedSats: 3_000n,
      receipts: 2
    });
  });

  it("takes each receipt at the split of its time, those of 100 % in bitcoin left out", () => {
    const of = splits({
      bitcoinPercent: 40,
      splitSince: SINCE + 200,
      formerSplits: [
        { since: SINCE, bitcoinPercent: 80 },
        { since: SINCE + 100, bitcoinPercent: 100 }
      ]
    });
    const receipts = splitReceipts({
      payments: [
        payment({ timestamp: SINCE + 300, amountSats: 999n }),
        payment({ timestamp: SINCE + 100, amountSats: 1_000n }),
        // At 100 % in bitcoin: nothing to sell, pending or not.
        payment({ timestamp: SINCE + 101 }),
        payment({ timestamp: SINCE + 150, status: "pending" })
      ],
      since: SINCE,
      nowSeconds: NOW,
      splits: of,
      exclusions
    });
    expect(receipts).toEqual([
      { timestamp: SINCE + 100, amountSats: 1_000n, shareSats: 200n, fiatPercent: 20 },
      { timestamp: SINCE + 300, amountSats: 999n, shareSats: 599n, fiatPercent: 60 }
    ]);
    // 799 of 1 999 sats: 40 %, to the nearest percent.
    expect(splitDue(receipts)).toMatchObject({ dueSats: 799n, fiatPercent: 40 });
  });

  it("takes the oldest receipts a sale can hold, each whole, never one second in part", () => {
    const at = (seconds: number, amountSats: bigint) =>
      payment({ timestamp: SINCE + seconds, amountSats });
    const receipts = splitReceipts({
      payments: [at(10, 500n), at(20, 500n), at(20, 1_000n), at(30, 5n)],
      since: SINCE,
      nowSeconds: NOW,
      splits: splits(),
      exclusions
    });
    const within = (maxSats: bigint) => splitWithin(receipts, maxSats);
    expect(within(99n)).toBeNull();
    expect(within(100n)).toMatchObject({ receipts: 1, dueSats: 100n, checkpoint: SINCE + 10 });
    // The two receipts of that second do not both fit: neither is taken.
    expect(within(399n)).toMatchObject({ receipts: 1, checkpoint: SINCE + 10 });
    expect(within(400n)).toMatchObject({ receipts: 3, checkpoint: SINCE + 20 });
    expect(within(401n)).toEqual(splitDue(receipts));
  });

  it("waits for its sale since the last one settled, or the last release", () => {
    const old = payment({ timestamp: SINCE + 10, amountSats: 1_000n });
    const fresh = payment({ timestamp: SINCE + 20, amountSats: 2_000n });
    const waiting = (sales: SaleWindow[] | null, patch: Partial<AccountSplits> = {}) =>
      pendingSplit({
        payments: [old, fresh],
        splits: splits(patch),
        sales,
        exclusions,
        nowSeconds: NOW
      });
    expect(waiting([])).toMatchObject({ since: SINCE, due: { dueSats: 600n, receipts: 2 } });
    const sold = [{ since: SINCE, checkpoint: SINCE + 10 }];
    expect(waiting(sold)).toMatchObject({ since: SINCE + 10, due: { dueSats: 400n } });
    const through = SINCE + 20;
    const splitReleases = [{ since: SINCE, through, at: through }];
    expect(waiting(sold, { splitReleases })).toEqual({ since: through, receipts: [], due: null });
    // The sales not read: what waits is not known.
    expect(waiting(null)).toBeNull();
    // Now at 100 % in bitcoin: what came before still waits.
    const changed = {
      bitcoinPercent: 100,
      splitSince: SINCE + 15,
      formerSplits: [{ since: SINCE, bitcoinPercent: 80 }]
    };
    expect(waiting([], changed)).toMatchObject({ due: { dueSats: 200n, receipts: 1 } });
    expect(pendingFloor(splits(changed))).toBe(SINCE);
    expect(everConverts(splits(changed))).toBe(true);
    expect(everConverts(splits({ bitcoinPercent: 100 }))).toBe(false);
  });

  it("waits for the current second to end: another receipt may still come in it", () => {
    const now = payment({ timestamp: NOW, amountSats: 1_000n });
    const before = payment({ timestamp: NOW - 1, amountSats: 300n });
    expect(due([now])).toBeNull();
    expect(due([now, before])).toMatchObject({ receivedSats: 300n, checkpoint: NOW - 1 });
    expect(due([now, before], 20, SINCE, NOW + 1)).toMatchObject({
      receivedSats: 1_300n,
      checkpoint: NOW
    });
  });

  it("finds the last sale: the latest checkpoint of an order that was paid", () => {
    const hash = (digit: string) => digit.repeat(64);
    const order = (patch: Partial<SplitOrder>): SplitOrder => ({
      oid: null,
      paymentHash: null,
      funded: false,
      ...patch
    });
    const orders = [
      // Paid, as the wallet tells.
      order({ oid: splitOid(SINCE, SINCE + 100), paymentHash: hash("a") }),
      // Paid, as Mt Pelerin tells (a device that does not hold the payment yet).
      order({ oid: splitOid(SINCE, SINCE + 200), funded: true }),
      // Quoted, never paid: it sold nothing.
      order({ oid: splitOid(SINCE, SINCE + 900), paymentHash: hash("b") }),
      order({ oid: splitOid(SINCE, SINCE + 950) }),
      // A sale of "Sell", paid: not the split's.
      order({ oid: "6f1d2c3b-4a59-4e68-9d7c-8b6a5f4e3d2c", paymentHash: hash("c"), funded: true })
    ];
    const paid = paidHashes([
      payment({ direction: "send", paymentHash: hash("A") }),
      payment({ direction: "send", paymentHash: hash("c") }),
      // A payment that failed paid nothing; a receipt of that hash is no payment.
      payment({ direction: "send", status: "failed", paymentHash: hash("b") }),
      payment({ direction: "receive", paymentHash: hash("b") })
    ]);
    expect(paid).toEqual(new Set([hash("a"), hash("c")]));
    expect(lastSplitCheckpoint(orders, paid)).toBe(SINCE + 200);
    expect(lastSplitCheckpoint(orders.slice(0, 1), paid)).toBe(SINCE + 100);
    expect(lastSplitCheckpoint(orders.slice(2), paid)).toBeNull();
    expect(lastSplitCheckpoint([], paid)).toBeNull();
    // Still being paid: its receipts are not proposed again meanwhile.
    const paying = paidHashes([
      payment({ direction: "send", status: "pending", paymentHash: hash("b") })
    ]);
    expect(lastSplitCheckpoint(orders, paying)).toBe(SINCE + 900);
  });
});
