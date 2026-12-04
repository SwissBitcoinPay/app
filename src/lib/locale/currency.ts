/**
 * A currency next to an amount, as the device locale writes it: its symbol, on which side of the
 * figure and with what space ("24,50 €" in fr-FR, "$24.50" in en-US, "CHF 24.50" in en-CH). Only
 * the symbol and its place come from `Intl`: the figure itself is always the app's (formatFiat,
 * src/lib/terminal/amount.ts), whose decimals follow checkout-spec's table, never the platform's.
 *
 * The bitcoin units are not currencies of `Intl`: "sats" and "BTC" are written after the figure,
 * as the app always writes them. A sale in sats is recorded in the currency "SAT" (checkout-spec):
 * it shows as "sats". Hermes formats with the OS's locale data and the web with the browser's: the
 * symbol can vary with their versions (format.ts).
 */

import { SATS_CURRENCY } from "@/lib/sats";

import { localeFormat } from "./format";

export type CurrencyPattern = {
  /** "€", "$US", "CHF"; the code itself when the locale has no symbol for it. */
  symbol: string;
  /** The symbol's side of the figure. */
  position: "before" | "after";
  /** Between the symbol and the figure: "" ("$24.50"), a no-break space ("24,50 €")… */
  separator: string;
};

/**
 * The bitcoin units, written after the figure whatever the locale. The currency recorded for a
 * sale typed in sats or BTC (SATS_CURRENCY, checkout-spec) shows as "sats".
 */
const UNITS: Readonly<Record<string, string>> = {
  [SATS_CURRENCY]: "sats",
  sats: "sats",
  BTC: "BTC"
};

/** An ISO 4217 code: three capital letters. Anything else is a unit of the app's ("sats"). */
const ISO_CODE = /^[A-Z]{3}$/;

/** The parts of a formatted number that are its figure. */
const NUMBER_PARTS = new Set<string>(["integer", "group", "decimal", "fraction"]);

/** A digit of any numbering system, where the engine supports Unicode properties. */
const DIGIT = (() => {
  try {
    return new RegExp("\\p{Nd}", "u");
  } catch {
    return /[0-9]/;
  }
})();

/** Spaces of any width and the bidirectional marks some locales put around the figure. */
const SPACE = /[\s  ‎‏؜]/;

/** The figure's sign, the only other part around it: never part of the symbol. */
const SIGNS = /[-+−]/g;

/** What a currency without a pattern of the locale shows: its code after the figure. */
function plain(currency: string): CurrencyPattern {
  return { symbol: currency, position: "after", separator: " " };
}

/** The pattern of `formatToParts`' parts, null when no part is a currency or a number. */
function fromParts(parts: Intl.NumberFormatPart[]): CurrencyPattern | null {
  const at = parts.findIndex((part) => part.type === "currency");
  const numbers = parts.flatMap((part, index) => (NUMBER_PARTS.has(part.type) ? [index] : []));
  if (at < 0 || numbers.length === 0 || parts[at].value.trim() === "") return null;
  const first = numbers[0];
  const last = numbers[numbers.length - 1];
  const between = at < first ? parts.slice(at + 1, first) : parts.slice(last + 1, at);
  return {
    symbol: parts[at].value.trim(),
    position: at < first ? "before" : "after",
    separator: between
      .filter((part) => part.type === "literal")
      .map((part) => part.value)
      .join("")
  };
}

/**
 * The pattern of a formatted text, without `formatToParts` (an engine without it): the figure runs
 * from its first digit to its last, the symbol is what is left on one side but spaces and marks.
 */
function fromText(text: string): CurrencyPattern | null {
  const chars = Array.from(text);
  const first = chars.findIndex((char) => DIGIT.test(char));
  if (first < 0) return null;
  let last = chars.length - 1;
  while (!DIGIT.test(chars[last])) last--;
  const sides = [
    { position: "before" as const, chars: chars.slice(0, first) },
    { position: "after" as const, chars: chars.slice(last + 1) }
  ];
  for (const side of sides) {
    const symbol = side.chars.join("").replace(SIGNS, "");
    if (Array.from(symbol).every((char) => SPACE.test(char))) continue;
    // The spaces next to the figure, up to the symbol.
    const near = side.position === "before" ? [...side.chars].reverse() : side.chars;
    const end = near.findIndex((char) => !SPACE.test(char));
    const spaces = near.slice(0, end);
    return {
      symbol: symbol.replace(new RegExp(SPACE.source, "g"), ""),
      position: side.position,
      separator: (side.position === "before" ? spaces.reverse() : spaces).join("")
    };
  }
  return null;
}

function patternOf(currency: string, languageTag: string): CurrencyPattern {
  const unit = UNITS[currency];
  if (unit !== undefined) return { symbol: unit, position: "after", separator: " " };
  if (!ISO_CODE.test(currency)) return plain(currency);
  try {
    // An invalid tag ("en-US@posix") formats in the default locale, as the figure does (format.ts).
    const format = localeFormat(languageTag, {
      style: "currency",
      currency,
      currencyDisplay: "symbol"
    });
    const pattern =
      typeof format.formatToParts === "function"
        ? fromParts(format.formatToParts(1))
        : fromText(format.format(1));
    return pattern ?? plain(currency);
  } catch {
    // A code the engine refuses, or no Intl currency support at all.
    return plain(currency);
  }
}

// One per locale and currency: an amount is written at each render, a list at each of its rows.
const patterns = new Map<string, CurrencyPattern>();

/**
 * How the device locale writes `currency` next to an amount: currencyPattern("EUR", "fr-FR") ->
 * { symbol: "€", position: "after", separator: " " (no-break) }. Never throws: a code without
 * a pattern (no Intl support, an unknown code) gives the code after the figure, "24.50 XYZ".
 */
export function currencyPattern(currency: string, languageTag: string): CurrencyPattern {
  const key = `${languageTag}|${currency}`;
  let pattern = patterns.get(key);
  if (!pattern) {
    pattern = patternOf(currency, languageTag);
    patterns.set(key, pattern);
  }
  return pattern;
}

/**
 * A figure already formatted (formatFiat, formatInteger…) with its currency's symbol, in the
 * locale's order, and its sign before both: withCurrency("24.50", "USD", "en-US", "−") ->
 * "−$24.50", withCurrency("24,50", "EUR", "fr-FR") -> "24,50 €". Never formats the number itself.
 */
export function withCurrency(
  figure: string,
  currency: string,
  languageTag: string,
  sign = ""
): string {
  const { symbol, position, separator } = currencyPattern(currency, languageTag);
  return position === "before"
    ? `${sign}${symbol}${separator}${figure}`
    : `${sign}${figure}${separator}${symbol}`;
}

/** The symbol alone, for a field's unit or a label beside a figure: "€", "CHF", "sats". */
export function currencySymbol(currency: string, languageTag: string): string {
  return currencyPattern(currency, languageTag).symbol;
}

/** An amount in the pieces a screen styles apart: its sign, the symbol's side, the figure. */
export type CurrencyParts = {
  sign: string;
  /** The symbol and its separator before the figure ("$", "CHF "), else "". */
  before: string;
  figure: string;
  /** The separator and the symbol after the figure (" €"), else "". */
  after: string;
};

/**
 * withCurrency in pieces, for a figure drawn in another style than its symbol: their texts join
 * into withCurrency's, in this order (sign, before, figure, after).
 */
export function currencyParts(
  figure: string,
  currency: string,
  languageTag: string,
  sign = ""
): CurrencyParts {
  const { symbol, position, separator } = currencyPattern(currency, languageTag);
  return position === "before"
    ? { sign, before: `${symbol}${separator}`, figure, after: "" }
    : { sign, before: "", figure, after: `${separator}${symbol}` };
}
