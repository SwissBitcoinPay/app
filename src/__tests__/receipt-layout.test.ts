import { qrRuns } from "@/components/ui/qr-modules";
import { receiptHtml, receiptPage } from "@/features/receipt/receipt-html";
import i18n from "@/i18n";
import { codeDots, PAPER_DOTS, receiptRows, type ReceiptRow } from "@/lib/receipt/layout";
import { testReceipt, type Receipt } from "@/lib/receipt/model";
import { SATS_CURRENCY } from "@/lib/sats";

import { textsOf } from "../../jest/receipt-printer";

/*
 * A receipt laid out (src/lib/receipt/layout.ts), and the page the system prints of it
 * (src/features/receipt/receipt-html.ts).
 */

const LOGO = "data:image/png;base64,iVBORw0KGgo=";

const SALE: Receipt = {
  businessName: "Café du Lac",
  takenBy: null,
  paidAt: new Date(2026, 11, 3, 14, 32),
  lines: [
    { name: "Espresso", quantity: 2, minor: 760 },
    { name: "Tarte aux pommes", quantity: 1, minor: 1690 }
  ],
  note: "Table 4",
  amount: { minor: 2450, digits: 2, unit: "CHF" },
  sats: 31_231n,
  rate: 78_450,
  method: "lightning",
  cardLines: [],
  reference: "7f3a19c2…c91e",
  kind: "sale"
};

const rowsOf = (over: Partial<Receipt> = {}) =>
  receiptRows({ ...SALE, ...over }, i18n.getFixedT("en"), "en-GB");
const printed = (over: Partial<Receipt> = {}) => textsOf(rowsOf(over));
const totalOf = (over: Partial<Receipt>) =>
  rowsOf(over).find(
    (row): row is Extract<ReceiptRow, { kind: "text" }> =>
      row.kind === "text" && row.bold && !row.boxed && row.size > 24
  );

describe("a receipt's rows", () => {
  it("tell the business, the articles, the note, the amount, its bitcoin, and the payment", () => {
    expect(printed()).toEqual([
      "Café du Lac",
      "2 × Espresso | 7.60",
      "1 × Tarte aux pommes | 16.90",
      "Table 4",
      "24.50 CHF",
      "31,231 sats",
      "1 BTC = 78,450.00 CHF",
      "Lightning | 03/12/2026, 14:32",
      "Reference | 7f3a19c2…c91e",
      "Thank you",
      "sattle.me"
    ]);
  });

  it("leave out what the sale has not", () => {
    expect(
      printed({ lines: null, note: "", sats: null, rate: null, method: null, reference: null })
    ).toEqual([
      "Café du Lac",
      "24.50 CHF",
      "Bitcoin | 03/12/2026, 14:32",
      "Thank you",
      "sattle.me"
    ]);
    expect(printed({ lines: [], note: "" })).not.toContain("");
  });

  it("name the employee who took it", () => {
    expect(printed({ takenBy: "Alice" })[1]).toBe("Taken by Alice");
  });

  it.each([
    ["duplicate", "Duplicate"],
    ["test", "Test receipt"]
  ] as const)("say, in a frame, that it is a %s", (kind, text) => {
    expect(rowsOf({ kind })).toContainEqual(expect.objectContaining({ text, boxed: true }));
    expect(rowsOf().some((row) => row.kind === "text" && row.boxed)).toBe(false);
  });

  it.each([
    ["lightning", "Lightning"],
    ["onchain", "Bitcoin"],
    ["mixed", "Lightning and Bitcoin"],
    ["card", "Bank card"]
  ] as const)("name the payment method: %s", (method, text) => {
    expect(printed({ method })).toContain(`${text} | 03/12/2026, 14:32`);
  });

  it("carry the card's receipt between its payment and its reference, as they are written", () => {
    const rows = rowsOf({
      method: "card",
      cardLines: [
        { label: "cardNumber", value: "Visa •••• 4242" },
        { label: "application", value: "Visa Credit" },
        { label: "aid", value: "A0000000031010" },
        { label: "authorization", value: "482913" },
        { label: "response", value: "00" }
      ]
    });
    const texts = textsOf(rows);
    const at = texts.indexOf("Card | Visa •••• 4242");
    expect(texts[at - 1]).toMatch(/^Bank card \|/);
    expect(texts.slice(at, at + 6)).toEqual([
      "Card | Visa •••• 4242",
      "Application | Visa Credit",
      "AID | A0000000031010",
      "Authorization code | 482913",
      "Response | 00",
      "Reference | 7f3a19c2…c91e"
    ]);
    const sizes = rows.flatMap((row) => (row.kind === "pair" ? [row.size] : []));
    expect(new Set(sizes).size).toBe(1);
  });

  describe("with the code of the sale's page", () => {
    const codeRows = (url: string) =>
      receiptRows(SALE, i18n.getFixedT("en"), "en-GB", qrRuns(url, "L"));
    /** As long as a link on the 9 relays of the app's own list. */
    const LINK = `https://app.example/pay#${"aB3-".repeat(68)}`;

    it("show it over the thanks, its caption under it", () => {
      const rows = codeRows(LINK);
      const at = rows.findIndex(({ kind }) => kind === "code");
      expect(rows[at]).toMatchObject({ count: 61 });
      expect(rows[at - 1]).toEqual({ kind: "rule" });
      expect(rows[at + 1]).toMatchObject({ text: "See this payment online", size: 20 });
      expect(rows[at + 2]).toEqual({ kind: "rule" });
      expect(textsOf(rows).slice(-2)).toEqual(["Thank you", "sattle.me"]);
    });

    it("draw it in whole dots, its light sides kept, 6 at most", () => {
      expect(codeDots(61, PAPER_DOTS[58])).toBe(5);
      expect(codeDots(61, PAPER_DOTS[80])).toBe(6);
      expect(codeDots(21, PAPER_DOTS[58])).toBe(6);
    });

    it("leave it out, with its caption, when it would be too dense to be read", () => {
      // 85 modules on a side fit at 4 dots on the narrow paper, 89 no longer do.
      expect(codeRows("x".repeat(640)).some(({ kind }) => kind === "code")).toBe(true);
      expect(codeRows("x".repeat(650))).toEqual(rowsOf());
    });

    it.each([
      [58, 5],
      [80, 6]
    ] as const)("count it in the height of a page %s mm wide, %s dots a module", (paper, dots) => {
      const rows = codeRows(LINK);
      const side = `${(61 * dots) / 8}mm`;
      expect(receiptHtml(rows, null, paper)).toContain(
        `<svg style="width:${side};height:${side}" viewBox="0 0 61 61"`
      );
      const added = receiptPage(rows, paper).height - receiptPage(rowsOf(), paper).height;
      // The code and its room, its rule and its caption's line, in points.
      const millimetres = (4 + 61 * dots + 10 + 39 + 27) / 8;
      expect(Math.abs(added - (millimetres * 72) / 25.4)).toBeLessThanOrEqual(1);
    });
  });

  it("write an amount typed in bitcoin in its own unit", () => {
    const sats = { lines: null, sats: null, rate: null };
    expect(
      printed({ ...sats, amount: { minor: 12_000, digits: 0, unit: SATS_CURRENCY } })
    ).toContain("12,000 sats");
    expect(printed({ ...sats, amount: { minor: 12_000, digits: 8, unit: "BTC" } })).toContain(
      "0.00012000 BTC"
    );
  });

  it("keep a long amount on one line of the narrowest paper", () => {
    const long = totalOf({ amount: { minor: 123_456_789_012, digits: 2, unit: "CHF" } })!;
    expect(long.text).toBe("1,234,567,890.12 CHF");
    expect(long.text.length * long.size * 0.62).toBeLessThanOrEqual(PAPER_DOTS[58]);
    expect(totalOf({})!.size).toBeGreaterThan(long.size);
  });

  it("are the test's with example values, never the account's but its name", () => {
    const receipt = testReceipt("Café du Lac", "Alice", new Date(2026, 11, 3, 14, 32));
    expect(textsOf(receiptRows(receipt, i18n.getFixedT("en"), "en-GB"))).toEqual(
      expect.arrayContaining(["Café du Lac", "Taken by Alice", "Test receipt", "24.50 CHF"])
    );
  });
});

describe("a receipt's page", () => {
  it("holds every text, escaped", () => {
    const html = receiptHtml(rowsOf({ note: '<script>alert("1")</script>' }), null, 80);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    for (const text of ["Café du Lac", "Espresso", "24.50 CHF", "31,231 sats", "Thank you"]) {
      expect(html).toContain(text);
    }
  });

  it("shows the logo in place of the name, from a data URI only", () => {
    const withLogo = receiptHtml(rowsOf(), LOGO, 80);
    expect(withLogo).toContain(`<img src="${LOGO}"`);
    expect(withLogo).not.toContain("Café du Lac");
    const remote = receiptHtml(rowsOf(), "https://tracker.example/logo.png", 80);
    expect(remote).not.toContain("tracker.example");
    expect(remote).toContain("Café du Lac");
  });

  it("is as wide as its paper, and higher for more rows", () => {
    expect(receiptPage(rowsOf(), 58).width).toBe(165);
    expect(receiptPage(rowsOf(), 80).width).toBe(227);
    expect(receiptHtml(rowsOf(), null, 58)).toContain("width: 58mm");
    expect(receiptPage(rowsOf(), 80).height).toBeGreaterThan(
      receiptPage(rowsOf({ lines: null }), 80).height
    );
    // A long note takes more lines on the narrow paper.
    const note = "x".repeat(200);
    expect(receiptPage(rowsOf({ note }), 58).height).toBeGreaterThan(
      receiptPage(rowsOf({ note }), 80).height
    );
  });

  // Too short by a line, "sattle.me" printed alone on a second page.
  it.each([
    ["a long name", { businessName: "Boulangerie Pâtisserie Traditionnelle Artisanale" }, 261],
    [
      "long articles",
      {
        lines: Array.from({ length: 10 }, () => ({
          name: "Tarte aux pommes caramélisées et noisettes du Piémont",
          quantity: 12,
          minor: 1_234_567
        }))
      },
      664
    ]
  ])(
    "holds the narrow paper's receipt with %s: its last line ends where Chrome draws it",
    (_, over, end) => {
      const receipt: Receipt = {
        ...testReceipt("Café du Lac", null, new Date(2026, 11, 3, 14, 32)),
        kind: "sale",
        note: "Livraison demain matin avant neuf heures, sonner chez la gardienne puis laisser les paquets au fond",
        ...over
      };
      const rows = receiptRows(receipt, i18n.getFixedT("fr"), "fr-CH");
      expect(receiptPage(rows, 58).height).toBeGreaterThan(end);
    }
  );
});
