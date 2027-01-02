import { memberActivity, ownerActivity, type ActivityItem } from "@/features/activity/model";
import {
  activityReceipt,
  bitcoinReceipt,
  cardReceipt,
  underpaidPayment
} from "@/features/receipt/receipts";
import type { Sale } from "@/features/terminal/pos";
import type { WalletPayment } from "@/lib/breez/types";
import { SATS_CURRENCY } from "@/lib/sats";
import type { TerminalProfile } from "@/lib/terminal/model";

/*
 * The receipt of a sale just paid, and of a row of the history (src/features/receipt/receipts.ts).
 */

const HASH = "7f3a19c2".padEnd(60, "0") + "c91e";
const SHORT = "7f3a19c2…c91e";
const PAID_AT = new Date(2026, 11, 3, 14, 32);

const OWNER: TerminalProfile = {
  version: 2,
  walletId: "02".padEnd(66, "a"),
  backupKey: "ab".repeat(32),
  lightningAddress: "lake@breez.tips",
  businessName: "Café du Lac",
  currency: "CHF"
};
const MEMBER = {
  version: 3,
  businessName: "Café du Lac",
  currency: "CHF",
  memberName: "Alice"
} as unknown as TerminalProfile;

const SALE: Sale = {
  minor: 2450,
  currency: "CHF",
  digits: 2,
  unit: "CHF",
  sats: 49_000n,
  note: "Table 4",
  tappedAt: 1,
  key: new Uint8Array(32),
  relays: [],
  basket: null,
  lines: [{ name: "Espresso", quantity: 2, minor: 760 }]
};

const PAID = {
  paidAt: PAID_AT,
  received: 49_000n,
  rate: 50_000,
  method: "lightning",
  reference: HASH
} as const;

const payment = (over: Partial<WalletPayment> = {}): WalletPayment => ({
  id: "p1",
  direction: "receive",
  status: "completed",
  amountSats: 49_000n,
  feeSats: 0n,
  timestamp: PAID_AT.getTime() / 1000,
  network: "lightning",
  paymentHash: HASH,
  ...over
});

const ITEM: ActivityItem = {
  id: "sale:x",
  source: "pos",
  timestamp: PAID_AT.getTime() / 1000,
  note: "Table 4",
  fiat: { minor: 2450, digits: 2, currency: "CHF" },
  sats: 49_000n,
  state: null,
  rest: null,
  by: { kind: "you" },
  payments: [payment()],
  link: null
};
const reprint = (over: Partial<ActivityItem> = {}, profile: TerminalProfile = OWNER) =>
  activityReceipt({ ...ITEM, ...over }, profile);

describe("the receipt of a sale just paid", () => {
  it("holds the sale as it was charged, and its payment", () => {
    expect(bitcoinReceipt(SALE, OWNER, PAID)).toEqual({
      businessName: "Café du Lac",
      takenBy: null,
      paidAt: PAID_AT,
      lines: SALE.lines,
      note: "Table 4",
      amount: { minor: 2450, digits: 2, unit: "CHF" },
      sats: 49_000n,
      rate: 50_000,
      method: "lightning",
      cardLines: [],
      reference: SHORT,
      kind: "sale"
    });
  });

  it("names the employee who took it", () => {
    expect(bitcoinReceipt(SALE, MEMBER, PAID).takenBy).toBe("Alice");
  });

  it.each([
    [SATS_CURRENCY, 0],
    ["BTC", 8]
  ])("writes a sale typed in %s once, in that unit, without a rate", (unit, digits) => {
    const sale = { ...SALE, minor: 49_000, currency: SATS_CURRENCY, digits: 0, unit, lines: null };
    expect(bitcoinReceipt(sale, OWNER, PAID)).toMatchObject({
      amount: { minor: 49_000, digits, unit },
      sats: null,
      rate: null
    });
  });

  it("tells a bank card's payment, without sats", () => {
    const receipt = {
      brand: "visa",
      last4: "4242",
      applicationName: null,
      aid: "A0000000031010",
      authorizationCode: null,
      authorizationResponseCode: null,
      accountType: null,
      cvm: null,
      receiptUrl: null
    };
    const printed = cardReceipt(SALE, OWNER, {
      paidAt: PAID_AT,
      receipt,
      reference: "pi_3QhTestPaymentIntent01"
    });
    expect(printed).toMatchObject({
      method: "card",
      sats: null,
      rate: null,
      reference: "pi_3QhTe…nt01"
    });
    // What Stripe did not tell is left out.
    expect(printed.cardLines).toEqual([
      { label: "cardNumber", value: "Visa •••• 4242" },
      { label: "aid", value: "A0000000031010" }
    ]);
  });
});

describe("how a sale paid short was paid", () => {
  const txid = "aa".repeat(32);
  const open = { address: null, received: 1n, rest: null, topUp: null };

  it("is read from its receipts while it is open", () => {
    const onchain = { kind: "onchain", txid, sats: 1n, receivedAt: null } as const;
    const lightning = { kind: "lightning", paymentHash: HASH, sats: 1n } as const;
    expect(
      underpaidPayment({ phase: "underpaid", ...open, txids: [txid], receipts: [onchain] })
    ).toEqual({ method: "onchain", reference: txid });
    expect(
      underpaidPayment({ phase: "underpaid", ...open, txids: [], receipts: [lightning] })
    ).toEqual({ method: "lightning", reference: HASH });
    expect(
      underpaidPayment({
        phase: "underpaid",
        ...open,
        txids: [txid],
        receipts: [onchain, lightning]
      })
    ).toEqual({ method: "mixed", reference: HASH });
  });

  it("is read from its sats once it ended", () => {
    const ended = { phase: "underpaidEnded", received: 1n, due: 2n } as const;
    expect(underpaidPayment({ ...ended, lightning: 1n, transactions: [] })).toEqual({
      method: "lightning",
      reference: null
    });
  });
});

describe("the receipt of a row of the history", () => {
  it("is a duplicate, without the basket nor the rate, which are not kept", () => {
    expect(reprint()).toEqual({
      businessName: "Café du Lac",
      takenBy: null,
      paidAt: PAID_AT,
      lines: null,
      note: "Table 4",
      amount: { minor: 2450, digits: 2, unit: "CHF" },
      sats: 49_000n,
      rate: null,
      method: "lightning",
      cardLines: [],
      reference: SHORT,
      kind: "duplicate"
    });
  });

  it.each(["link", "page"] as const)("is there for a payment %s's too", (source) => {
    expect(reprint({ source })?.kind).toBe("duplicate");
  });

  it.each([
    "open",
    "underpaid",
    "unconfirmed",
    "validating",
    "expired",
    "canceled",
    "failed"
  ] as const)("is none while the sale is not proven paid: %s", (state) =>
    expect(reprint({ state })).toBeNull()
  );

  it("is none for what is no sale of a till or a link", () => {
    expect(reprint({ source: "receive" })).toBeNull();
    expect(reprint({ source: "integration" })).toBeNull();
    // A deposit to a payment page's address, whose sale is not told.
    expect(reprint({ source: "page", saleUntold: true })).toBeNull();
    expect(reprint({ invoice: {} as ActivityItem["invoice"] })).toBeNull();
  });

  describe("asked in sats or BTC, which the history shows without a fiat amount", () => {
    const now = ITEM.timestamp + 100;
    const fiat = { minor: 49_000, digits: 0, currency: SATS_CURRENCY };
    const inSats = {
      amount: { minor: 49_000, digits: 0, unit: SATS_CURRENCY },
      sats: null,
      rate: null
    };
    const sale = { author: "s1", fiat, note: "Table 4", taker: { kind: "you" } } as const;

    it("is in sats for a sale of the point of sale", () => {
      const [item] = ownerActivity({
        payments: [payment()],
        declarations: new Map([[HASH, [sale]]]),
        links: [],
        sales: [],
        now
      });
      expect(item).toMatchObject({ source: "pos", fiat: null, state: null });
      expect(activityReceipt(item!, OWNER)).toMatchObject({
        ...inSats,
        note: "Table 4",
        method: "lightning",
        reference: SHORT
      });
    });

    it("is in sats for a payment link's", () => {
      const link = {
        id: "l1",
        saleAuthor: "s1",
        key: new Uint8Array(32),
        relays: [],
        createdAt: ITEM.timestamp - 60,
        fiat,
        note: "Table 4",
        endsAt: now,
        final: {
          status: "paid" as const,
          received: 49_000n,
          due: 49_000n,
          lightning: [HASH],
          transactions: []
        },
        by: null
      };
      const [item] = ownerActivity({
        payments: [payment()],
        declarations: new Map([[HASH, [sale]]]),
        links: [link],
        sales: [],
        now
      });
      expect(item).toMatchObject({ source: "link", fiat: null, state: null });
      expect(activityReceipt(item!, OWNER)).toMatchObject(inSats);
    });

    it("is in sats on an employee's device", () => {
      const [item] = memberActivity({
        sales: [
          {
            paymentHash: HASH,
            fiat,
            note: "Table 4",
            sats: 49_000n,
            createdAt: ITEM.timestamp - 60,
            expiresAt: now,
            paidAt: ITEM.timestamp,
            sale: "s1",
            underpaid: null,
            by: null
          }
        ],
        links: [],
        now
      });
      expect(item).toMatchObject({ source: "pos", fiat: null, state: null });
      expect(activityReceipt(item!, MEMBER)).toMatchObject({ ...inSats, takenBy: "Alice" });
    });
  });

  it("names who took it: the employee of the row, or the one whose device it is", () => {
    const by = { kind: "member", name: "Bob" } as ActivityItem["by"];
    expect(reprint({ by })?.takenBy).toBe("Bob");
    expect(reprint({ by: null, payments: [] }, MEMBER)).toMatchObject({
      takenBy: "Alice",
      method: null,
      reference: null
    });
  });

  it("tells the networks that paid it", () => {
    const onchain = payment({ network: "bitcoin", paymentHash: undefined, txId: "aa".repeat(32) });
    expect(reprint({ payments: [onchain] })).toMatchObject({
      method: "onchain",
      reference: "aaaaaaaa…aaaa"
    });
    expect(reprint({ payments: [onchain, payment()] })?.method).toBe("mixed");
    expect(reprint({ payments: [payment({ network: "spark" })] })?.method).toBeNull();
  });

  it("tells the bank card that paid it, without sats", () => {
    const bankCard = { paymentIntent: "pi_3QhTestPaymentIntent01", brand: "visa", last4: "4242" };
    const receipt = reprint({ bankCard, payments: [], sats: null });
    expect(receipt).toMatchObject({ method: "card", sats: null, reference: "pi_3QhTe…nt01" });
    expect(receipt?.cardLines).toEqual([{ label: "cardNumber", value: "Visa •••• 4242" }]);
    expect(
      reprint({ bankCard: { paymentLink: "plink_1QhTestLink0001" }, payments: [], sats: null })
    ).toMatchObject({ method: "card", cardLines: [] });
  });
});
