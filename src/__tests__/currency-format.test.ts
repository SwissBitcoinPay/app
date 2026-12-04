import {
  currencyParts,
  currencyPattern,
  currencySymbol,
  withCurrency,
  type CurrencyPattern
} from "@/lib/locale/currency";

const NBSP = " ";

/** A fresh copy of the module: its cache empty, so that a stub of Intl applies. */
function freshModule(): typeof import("@/lib/locale/currency") {
  let module: typeof import("@/lib/locale/currency") | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- a fresh copy, after a stub
    module = require("@/lib/locale/currency");
  });
  return module!;
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe("currencyPattern", () => {
  // The symbol, its side and its space as each locale writes them (Node's ICU; Hermes and the
  // browsers may differ slightly by version: currency.ts).
  it.each<[string, string, CurrencyPattern]>([
    ["fr-FR", "EUR", { symbol: "€", position: "after", separator: NBSP }],
    ["fr-FR", "USD", { symbol: "$US", position: "after", separator: NBSP }],
    ["fr-FR", "CHF", { symbol: "CHF", position: "after", separator: NBSP }],
    ["en-US", "USD", { symbol: "$", position: "before", separator: "" }],
    ["en-US", "CAD", { symbol: "CA$", position: "before", separator: "" }],
    ["en-US", "CHF", { symbol: "CHF", position: "before", separator: NBSP }],
    ["en-CH", "CHF", { symbol: "CHF", position: "before", separator: NBSP }],
    ["en-CH", "EUR", { symbol: "€", position: "before", separator: "" }],
    ["de-CH", "CHF", { symbol: "CHF", position: "before", separator: NBSP }],
    ["de-CH", "EUR", { symbol: "EUR", position: "before", separator: NBSP }],
    ["de-DE", "EUR", { symbol: "€", position: "after", separator: NBSP }],
    ["ja-JP", "JPY", { symbol: "￥", position: "before", separator: "" }]
  ])("writes %s's %s as the locale does", (languageTag, currency, pattern) => {
    expect(currencyPattern(currency, languageTag)).toEqual(pattern);
  });

  it("writes the bitcoin units after the figure, whatever the locale", () => {
    for (const languageTag of ["en-US", "fr-FR", "de-CH", "ja-JP"]) {
      // A sale typed in sats or BTC is recorded in "SAT" (checkout-spec): it shows as sats.
      expect(currencyPattern("SAT", languageTag)).toEqual({
        symbol: "sats",
        position: "after",
        separator: " "
      });
      expect(currencyPattern("sats", languageTag)).toEqual({
        symbol: "sats",
        position: "after",
        separator: " "
      });
      expect(currencyPattern("BTC", languageTag)).toEqual({
        symbol: "BTC",
        position: "after",
        separator: " "
      });
    }
  });

  it("writes a unit that is no ISO code as it is, after the figure", () => {
    expect(currencyPattern("points", "en-US")).toEqual({
      symbol: "points",
      position: "after",
      separator: " "
    });
    expect(currencyPattern("chf", "en-US")).toEqual({
      symbol: "chf",
      position: "after",
      separator: " "
    });
  });

  it("writes in the default locale with a tag the engine refuses, as the figures are", () => {
    const fallback = new Intl.NumberFormat().resolvedOptions().locale;
    expect(currencyPattern("USD", "en-US@posix")).toEqual(currencyPattern("USD", fallback));
  });

  it("keeps each pattern: Intl is asked once per locale and currency", () => {
    const { currencyPattern: pattern } = freshModule();
    const constructed = jest.spyOn(Intl, "NumberFormat");
    const first = pattern("GBP", "en-GB");
    expect(first).toEqual({ symbol: "£", position: "before", separator: "" });
    expect(pattern("GBP", "en-GB")).toBe(first);
    expect(constructed).toHaveBeenCalledTimes(1);
    // Another locale or another currency: a pattern of its own.
    expect(pattern("GBP", "fr-FR")).toEqual({ symbol: "£GB", position: "after", separator: NBSP });
    expect(pattern("EUR", "en-GB")).toEqual({ symbol: "€", position: "before", separator: "" });
    expect(constructed).toHaveBeenCalledTimes(3);
  });

  describe("without formatToParts", () => {
    const original = Object.getOwnPropertyDescriptor(Intl.NumberFormat.prototype, "formatToParts")!;

    beforeEach(() => {
      // An engine without it.
      Object.defineProperty(Intl.NumberFormat.prototype, "formatToParts", {
        ...original,
        value: undefined
      });
    });

    afterEach(() => {
      Object.defineProperty(Intl.NumberFormat.prototype, "formatToParts", original);
    });

    it.each<[string, string, CurrencyPattern]>([
      ["fr-FR", "EUR", { symbol: "€", position: "after", separator: NBSP }],
      ["en-US", "USD", { symbol: "$", position: "before", separator: "" }],
      ["en-CH", "CHF", { symbol: "CHF", position: "before", separator: NBSP }],
      // Arabic-Indic digits, a right-to-left mark before the figure: the mark is no symbol.
      ["ar-EG", "USD", { symbol: "US$", position: "after", separator: NBSP }]
    ])("reads %s's %s from the formatted text", (languageTag, currency, pattern) => {
      const fresh = freshModule();
      expect(typeof Intl.NumberFormat.prototype.formatToParts).toBe("undefined");
      expect(fresh.currencyPattern(currency, languageTag)).toEqual(pattern);
    });
  });

  it("writes the code after the figure when Intl throws", () => {
    const fresh = freshModule();
    jest.spyOn(Intl, "NumberFormat").mockImplementation(() => {
      throw new RangeError("No currency support");
    });
    expect(fresh.currencyPattern("EUR", "fr-FR")).toEqual({
      symbol: "EUR",
      position: "after",
      separator: " "
    });
    expect(fresh.withCurrency("24,50", "EUR", "fr-FR")).toBe("24,50 EUR");
  });

  it("writes the code after the figure when the parts hold no currency or no number", () => {
    const fresh = freshModule();
    const parts = jest.spyOn(Intl.NumberFormat.prototype, "formatToParts");
    parts.mockReturnValueOnce([{ type: "integer", value: "1" }]);
    expect(fresh.currencyPattern("EUR", "de-DE")).toEqual({
      symbol: "EUR",
      position: "after",
      separator: " "
    });
    parts.mockReturnValueOnce([{ type: "currency", value: "€" }]);
    expect(fresh.currencyPattern("EUR", "it-IT")).toEqual({
      symbol: "EUR",
      position: "after",
      separator: " "
    });
    parts.mockReturnValueOnce([
      { type: "currency", value: " " },
      { type: "integer", value: "1" }
    ]);
    expect(fresh.currencyPattern("EUR", "es-ES")).toEqual({
      symbol: "EUR",
      position: "after",
      separator: " "
    });
  });
});

describe("withCurrency", () => {
  it("puts the symbol on the locale's side, never formatting the figure itself", () => {
    expect(withCurrency("24,50", "EUR", "fr-FR")).toBe(`24,50${NBSP}€`);
    expect(withCurrency("24,50", "USD", "fr-FR")).toBe(`24,50${NBSP}$US`);
    expect(withCurrency("24.50", "USD", "en-US")).toBe("$24.50");
    expect(withCurrency("24.50", "CAD", "en-US")).toBe("CA$24.50");
    expect(withCurrency("24.50", "CHF", "en-US")).toBe(`CHF${NBSP}24.50`);
    expect(withCurrency("18.42", "CHF", "en-CH")).toBe(`CHF${NBSP}18.42`);
    // The figure as given, whatever the locale would have written.
    expect(withCurrency("1 234,5", "EUR", "en-US")).toBe("€1 234,5");
  });

  it("puts the sign first, before the symbol or the figure", () => {
    expect(withCurrency("24.50", "USD", "en-US", "−")).toBe("−$24.50");
    expect(withCurrency("24,50", "EUR", "fr-FR", "−")).toBe(`−24,50${NBSP}€`);
    expect(withCurrency("17.46", "CHF", "en-CH", "+")).toBe(`+CHF${NBSP}17.46`);
    expect(withCurrency("84'230", "sats", "en-CH", "+")).toBe("+84'230 sats");
  });

  it("writes sats and BTC as they are, after the figure", () => {
    expect(withCurrency("84'230", "SAT", "en-CH")).toBe("84'230 sats");
    expect(withCurrency("84 230", "sats", "fr-FR")).toBe("84 230 sats");
    expect(withCurrency("0.00084230", "BTC", "en-US")).toBe("0.00084230 BTC");
  });
});

describe("currencyParts", () => {
  it("splits an amount into pieces that join into withCurrency's text", () => {
    const cases: [string, string, string, string][] = [
      ["24.50", "USD", "en-US", "−"],
      ["24,50", "EUR", "fr-FR", "−"],
      ["2.89", "CHF", "en-CH", ""],
      ["911", "sats", "en-US", "+"]
    ];
    for (const [figure, currency, languageTag, sign] of cases) {
      const parts = currencyParts(figure, currency, languageTag, sign);
      expect(parts.sign + parts.before + parts.figure + parts.after).toBe(
        withCurrency(figure, currency, languageTag, sign)
      );
    }
    expect(currencyParts("24.50", "USD", "en-US", "−")).toEqual({
      sign: "−",
      before: "$",
      figure: "24.50",
      after: ""
    });
    expect(currencyParts("24,50", "EUR", "fr-FR")).toEqual({
      sign: "",
      before: "",
      figure: "24,50",
      after: `${NBSP}€`
    });
  });
});

describe("currencySymbol", () => {
  it("gives the symbol alone, for a field's unit", () => {
    expect(currencySymbol("EUR", "fr-FR")).toBe("€");
    expect(currencySymbol("USD", "en-US")).toBe("$");
    expect(currencySymbol("CHF", "en-CH")).toBe("CHF");
    expect(currencySymbol("sats", "en-CH")).toBe("sats");
    expect(currencySymbol("SAT", "en-CH")).toBe("sats");
  });
});
