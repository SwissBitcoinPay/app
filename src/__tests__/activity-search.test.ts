import { EMPTY_CELL } from "@/features/activity/format";
import type { ActivityItem } from "@/features/activity/model";
import { matchesSearch, parseSearch, searchEntryOf } from "@/features/activity/search";
import type { WalletPayment } from "@/lib/breez/types";

const HASH = "7f2c04b117aa".padEnd(64, "0");

function item(over: Partial<ActivityItem> = {}): ActivityItem {
  return {
    id: "row",
    source: "pos",
    timestamp: 1_780_000_000,
    note: "",
    fiat: null,
    sats: null,
    state: null,
    rest: null,
    by: null,
    payments: [],
    link: null,
    ...over
  };
}

function payment(over: Partial<WalletPayment>): WalletPayment {
  return {
    id: "p1",
    direction: "receive",
    status: "completed",
    amountSats: 1000n,
    feeSats: 0n,
    timestamp: 1_780_000_000,
    network: "lightning",
    ...over
  };
}

/** As the screen writes a row: its note, who took it, its amount in the display currency. */
const format = {
  title: (row: ActivityItem) => row.note || EMPTY_CELL,
  by: (row: ActivityItem) =>
    row.by?.kind === "member" || row.by?.kind === "page" ? row.by.name : null,
  value: (row: ActivityItem) =>
    row.fiat && {
      minor: BigInt(row.fiat.minor),
      digits: row.fiat.digits,
      currency: row.fiat.currency
    }
};

function finds(query: string, row: ActivityItem): boolean {
  const parsed = parseSearch(query);
  if (parsed === null) throw new Error("Nothing is looked for");
  return matchesSearch(searchEntryOf(row, format), parsed);
}

const CHF = (minor: number) => ({ minor, digits: 2, currency: "CHF" });

describe("what is typed", () => {
  it("looks for nothing while it is empty", () => {
    expect(parseSearch("")).toBeNull();
    expect(parseSearch("  \u00a0 ")).toBeNull();
  });

  it("is read word by word, case and accents apart", () => {
    expect(parseSearch(" Hélène  CAFÉ ")).toEqual({
      typed: "Hélène  CAFÉ",
      words: [
        { text: "helene", amounts: [] },
        { text: "cafe", amounts: [] }
      ]
    });
  });

  it.each([
    ["17", ["17"]],
    ["17,4", ["17.4"]],
    ["17.46", ["17.46"]],
    ["17,", ["17."]],
    ["-17.46", ["17.46"]],
    ["−17.46", ["17.46"]],
    ["1 250,50", ["1250.50"]],
    ["1\u202f250,50", ["1250.50"]],
    ["1\u00a0250.50", ["1250.50"]],
    ["1'250.50", ["1250.50"]],
    ["1’250.50", ["1250.50"]],
    ["1.250,50", ["1250.50"]],
    ["1,250.50", ["1250.50"]],
    // Decimals, or thousands (a dinar has three decimals, a German amount in sats this dot).
    ["18.420", ["18.420", "18420"]],
    ["1.284.530", ["1284.530", "1284530"]]
  ])("reads %s as one amount", (typed, amounts) => {
    expect(parseSearch(typed)?.words.map((word) => word.amounts)).toEqual([amounts]);
  });

  it("reads no amount in a word, a date nor separators alone", () => {
    for (const typed of ["table12", "12a", "...", "2026-10-21"]) {
      expect([typed, parseSearch(typed)?.words.map((word) => word.amounts)]).toEqual([typed, [[]]]);
    }
  });
});

describe("a movement is found", () => {
  it("by its note, case and accents apart, in any place", () => {
    const row = item({ note: "Déjeuner d'Hélène" });
    for (const query of ["helene", "HÉLÈNE", "jeun", "d'h"]) expect(finds(query, row)).toBe(true);
    expect(finds("marc", row)).toBe(false);
  });

  it("by a payment page's name and its customer's message", () => {
    const row = item({
      source: "page",
      note: "For Anna",
      by: { kind: "page", id: "a1", name: "Workshop" }
    });
    for (const query of ["workshop", "anna"]) expect(finds(query, row)).toBe(true);
  });

  it("by an invoice's customer and number", () => {
    const row = item({
      invoice: { id: "i1", number: "2026-0042", recipient: "Hôtel du Lac" } as never
    });
    expect(finds("hotel", row)).toBe(true);
    expect(finds("2026-0042", row)).toBe(true);
    expect(finds("0042", row)).toBe(true);
  });

  it("by the contact and the address paid", () => {
    const row = item({
      source: "send",
      contact: { label: "Boulangerie Rochat" } as never,
      payments: [
        payment({
          direction: "send",
          lightningAddress: "rochat@wallet.example",
          destinationAddress: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"
        })
      ]
    });
    for (const query of ["boulangerie", "wallet.example", "BC1QW508", "8f3t4"]) {
      expect([query, finds(query, row)]).toEqual([query, true]);
    }
  });

  it("by who took it", () => {
    const row = item({ by: { kind: "member", id: "m1", name: "Erin Grant" } });
    expect(finds("erin", row)).toBe(true);
  });

  it("by its payment's references, from four characters", () => {
    const row = item({ payments: [payment({ paymentHash: HASH, txId: "9c".repeat(32) })] });
    expect(finds("7f2c04b1", row)).toBe(true);
    expect(finds(HASH.toUpperCase(), row)).toBe(true);
    expect(finds("9c9c", row)).toBe(true);
    // An amount's digits in a hash.
    expect(finds("17", row)).toBe(false);
  });

  it("by its bank card and Stripe's reference", () => {
    const row = item({
      fiat: CHF(2450),
      bankCard: { paymentIntent: "pi_3QxyzAbc", brand: "visa", last4: "4242" }
    });
    for (const query of ["visa", "4242", "pi_3qxyz"]) {
      expect([query, finds(query, row)]).toEqual([query, true]);
    }
  });

  it("by its amount in money, by its start, with a dot or a comma", () => {
    for (const query of ["17", "17.4", "17,46", "17.46 chf", "CHF 17"]) {
      expect([query, finds(query, item({ fiat: CHF(1746) }))]).toEqual([query, true]);
    }
    expect(finds("17", item({ fiat: CHF(17000) }))).toBe(true);
    expect(finds("17", item({ fiat: CHF(11700) }))).toBe(false);
    expect(finds("17.46 eur", item({ fiat: CHF(1746) }))).toBe(false);
    expect(finds("0,05", item({ fiat: CHF(5) }))).toBe(true);
    expect(finds("1 250,5", item({ fiat: CHF(125050) }))).toBe(true);
  });

  it("by its sats, as each language groups them", () => {
    const row = item({ sats: 18420n });
    for (const query of ["18420", "184", "18 420", "18'420", "18.420", "18,420", "18420 sats"]) {
      expect([query, finds(query, row)]).toEqual([query, true]);
    }
    expect(finds("8420", row)).toBe(false);
    expect(finds("sats", item({ fiat: CHF(100) }))).toBe(false);
  });

  it("exactly, past what a float holds", () => {
    const row = item({ sats: 9_007_199_254_740_993n });
    expect(finds("9007199254740993", row)).toBe(true);
    expect(finds("9007199254740992", row)).toBe(false);
  });

  it("only when every word is, in any order", () => {
    const row = item({ note: "Table 12", fiat: CHF(1746) });
    expect(finds("17 table", row)).toBe(true);
    expect(finds("table 12", row)).toBe(true);
    expect(finds("table 99", row)).toBe(false);
  });

  it("never by its state, its source, its date nor the dash of an empty name", () => {
    const row = item({ fiat: CHF(1746), state: "underpaid", source: "pos" });
    for (const query of ["underpaid", "pos", "2026", EMPTY_CELL]) {
      expect([query, finds(query, row)]).toEqual([query, false]);
    }
  });
});
