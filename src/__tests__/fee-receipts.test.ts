import {
  feeMonths,
  feeReceiptsValue,
  isFeeReceipt,
  splitFeeReceipts
} from "@/features/fees/fee-receipts";
import type { WalletPayment } from "@/lib/breez/types";
import { encodeWalletSecret } from "@/lib/breez/secret";
import { feeDayOf } from "@/lib/fees/fee-day";
import { feeTransferId, internalTransferId } from "@/lib/fees/fee-id";
import type { PaymentRate } from "@/lib/rates/payment-rates";
import { deriveFeeKey, deriveTeamKeys } from "@/lib/team/keys";

/* The fees sattle.me's own wallet receives, told from its other receipts, by month. */

const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const key = deriveFeeKey(deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC })));
const MERCHANT = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const at = (...date: [number, number, number, number?, number?]) =>
  new Date(...date).getTime() / 1000;
const MARCH = at(2027, 2, 1, 9, 12);

let next = 0;
const receipt = (patch: Partial<WalletPayment> = {}): WalletPayment => ({
  id: `payment-${(next += 1)}`,
  direction: "receive",
  status: "completed",
  amountSats: 1_000n,
  feeSats: 0n,
  timestamp: MARCH,
  network: "spark",
  description: "Frais sattle.me",
  ...patch
});

describe("a receipt of fees", () => {
  it("is a Spark transfer done with the fees' note", () => {
    expect(isFeeReceipt(receipt())).toBe(true);
    for (const patch of [
      { description: "Frais sattle.me 2" },
      { description: undefined },
      { direction: "send" },
      { status: "pending" },
      { status: "failed" },
      { network: "lightning" },
      { amountSats: 0n }
    ] as const) {
      expect(isFeeReceipt(receipt(patch))).toBe(false);
    }
  });

  it("is one without a note whose id names a day and a number", () => {
    const day = feeDayOf(MARCH);
    const without = (id: string, description?: string) =>
      isFeeReceipt(receipt({ id, description }));
    expect(without(feeTransferId(key, MERCHANT, day - 1, 0))).toBe(true);
    expect(without(feeTransferId(key, MERCHANT, day, 15).toUpperCase())).toBe(true);
    // A day to come, a number never reached; another note.
    expect(without(feeTransferId(key, MERCHANT, day + 2, 0))).toBe(false);
    expect(without(feeTransferId(key, MERCHANT, day, 16))).toBe(false);
    expect(without(feeTransferId(key, MERCHANT, day, 0), "Refund")).toBe(false);
    // Any other transfer's.
    expect(without("0190a1b2-0000-7000-8000-000000000000")).toBe(false);
    expect(without(internalTransferId(key, new Uint8Array(6).fill(255)))).toBe(false);
  });

  it("is split from the others, their order kept", () => {
    const [a, b, c, d] = [receipt(), receipt({ description: "Tip" }), receipt(), receipt()];
    const pending = { ...d!, status: "pending" as const };
    expect(splitFeeReceipts([a!, b!, c!, pending])).toEqual({ fees: [a, c], others: [b, pending] });
  });
});

describe("the months of fees", () => {
  it("are the device's calendar months, the newest first, as their transfers", () => {
    const december = receipt({ timestamp: at(2026, 11, 31, 23, 59), amountSats: 5n });
    const january = receipt({ timestamp: at(2027, 0, 1), amountSats: 7n });
    const later = receipt({ timestamp: at(2027, 0, 31, 23, 59), amountSats: 8n });
    const nextYear = receipt({ timestamp: at(2028, 0, 15) });
    expect(feeMonths([january, december, nextYear, later])).toEqual([
      { key: "2028-1", payments: [nextYear], sats: 1_000n },
      { key: "2027-1", payments: [later, january], sats: 15n },
      { key: "2026-12", payments: [december], sats: 5n }
    ]);
    expect(feeMonths([])).toEqual([]);
  });

  it("are worth their transfers' values, each rounded at its own rate, or nothing told", () => {
    const [a, b] = [receipt({ amountSats: 1_005n }), receipt({ amountSats: 1_005n })];
    const rate = (of: WalletPayment, currency: string, price: number): [string, PaymentRate] => [
      of.id,
      { payment: of.id, at: of.timestamp, currency, hour: 0, rate: price }
    ];
    // 1.005 CHF and 0.5025 CHF: 1.01 and 0.50.
    const rates = new Map([rate(a!, "CHF", 100_000), rate(b!, "CHF", 50_000)]);
    expect(feeReceiptsValue([a!, b!], rates)).toEqual({ minor: 151n, digits: 2, currency: "CHF" });
    expect(feeReceiptsValue([a!, b!], new Map([rate(a!, "CHF", 100_000)]))).toBeNull();
    expect(feeReceiptsValue([b!, a!], new Map([rate(a!, "CHF", 100_000)]))).toBeNull();
    const mixed = new Map([rate(a!, "CHF", 100_000), rate(b!, "EUR", 50_000)]);
    expect(feeReceiptsValue([a!, b!], mixed)).toBeNull();
    expect(feeReceiptsValue([], rates)).toBeNull();
  });
});
