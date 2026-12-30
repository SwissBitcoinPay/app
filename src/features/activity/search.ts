import { decimalString } from "@/lib/mtpelerin/decimal";
import { foldText } from "@/lib/text/fold";

import { bankCardText, EMPTY_CELL, type ActivityFormat } from "./format";
import type { ActivityItem } from "./model";

/*
 * The search of "Wallet": a filter of its rows by what is typed, words in any order, case and
 * accents ignored. A row is found by its name (the note, an invoice's customer, a contact, the
 * address paid), who took it, its amount in money or in sats, its invoice's number and its
 * payments' references; never by its state, its source nor its date, which the table's columns
 * filter. What is typed is never saved nor logged.
 */

/**
 * The shortest word looked for in the references (hashes, transactions, addresses): under it, the
 * digits of an amount ("17") would be found in about one hash out of three.
 */
const REFERENCE_MIN_LENGTH = 4;

/** Digits, spaces, separators, a sign in front: an amount alone, its spaces its thousands'. */
const AMOUNT_ONLY = /^[+\-−]?[\d\s.,'’]+$/;

type SearchWord = {
  /** Folded (foldText). */
  text: string;
  /** What it reads as an amount, plain ("1250.50"): none, or two ("1.250": 1.250 and 1250). */
  amounts: readonly string[];
};

export type SearchQuery = {
  /** As typed, trimmed. */
  typed: string;
  words: readonly SearchWord[];
};

/** What a row is found by. */
export type SearchEntry = {
  /** Folded. */
  texts: readonly string[];
  /** Folded, for a word of REFERENCE_MIN_LENGTH at least. */
  references: readonly string[];
  /** Plain ("1250.50", "18420"), unsigned. */
  amounts: readonly string[];
};

/**
 * `word` as an amount, whatever its separators: the last one is the decimals', or, when each is
 * followed by 3 digits, they may all be thousands' ("18.420 sats" in German).
 */
function amountsOf(word: string): string[] {
  const bare = word.replace(/^[+\-−]/, "").replace(/[\s'’]/g, "");
  if (!/^\d[\d.,]*$/.test(bare)) return [];
  const last = Math.max(bare.lastIndexOf("."), bare.lastIndexOf(","));
  if (last < 0) return [bare];
  const whole = bare.slice(0, last).replace(/[.,]/g, "");
  const amounts = [`${whole}.${bare.slice(last + 1)}`];
  if (/^\d{1,3}([.,]\d{3})+$/.test(bare)) amounts.push(bare.replace(/[.,]/g, ""));
  return amounts;
}

/** What is typed, read once for every row; null when nothing is. */
export function parseSearch(query: string): SearchQuery | null {
  const typed = query.trim();
  if (typed === "") return null;
  const words = AMOUNT_ONLY.test(typed) ? [typed] : typed.split(/\s+/);
  return {
    typed,
    words: words.map((word) => ({ text: foldText(word), amounts: amountsOf(word) }))
  };
}

/** What `item` is found by, as `format` writes it. */
export function searchEntryOf(
  item: ActivityItem,
  format: Pick<ActivityFormat, "title" | "by" | "value">
): SearchEntry {
  const title = format.title(item);
  const value = format.value(item);
  const card = item.bankCard;
  const folded = (texts: readonly (string | null | undefined)[]) =>
    texts.flatMap((text) => (text ? [foldText(text)] : []));
  return {
    texts: folded([
      title === EMPTY_CELL ? null : title,
      item.note,
      item.invoice?.recipient,
      item.invoice?.number,
      format.by(item),
      item.contact?.label,
      ...item.payments.flatMap((payment) => [payment.lightningAddress, payment.description]),
      card && "paymentIntent" in card ? bankCardText(card) : null,
      // "17 chf", "500 sats".
      value?.currency,
      item.sats === null ? null : "sats"
    ]),
    references: folded([
      ...item.payments.flatMap((payment) => [
        payment.destinationAddress,
        payment.paymentHash,
        payment.txId,
        payment.id
      ]),
      card && ("paymentIntent" in card ? card.paymentIntent : card.paymentLink)
    ]),
    amounts: [
      ...(value ? [decimalString({ units: value.minor, scale: value.digits })] : []),
      ...(item.sats === null ? [] : [String(item.sats)])
    ]
  };
}

/** Whether every word of `query` is found in `entry`: an amount by its start ("17": 17.46, 170). */
export function matchesSearch(entry: SearchEntry, query: SearchQuery): boolean {
  return query.words.every(
    ({ text, amounts }) =>
      entry.texts.some((found) => found.includes(text)) ||
      (text.length >= REFERENCE_MIN_LENGTH &&
        entry.references.some((found) => found.includes(text))) ||
      amounts.some((amount) => entry.amounts.some((found) => found.startsWith(amount)))
  );
}
