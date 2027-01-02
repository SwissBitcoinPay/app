import type { TFunction } from "i18next";

import { formatDate } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import { SATS_CURRENCY } from "@/lib/sats";
import { formatFiat } from "@/lib/terminal/amount";

import type { Receipt } from "./model";

/*
 * A receipt laid out: its rows from top to bottom, drawn by the native module
 * (modules/receipt-printer/, ReceiptBitmap.kt) and by the page the system prints (receipt-html.ts),
 * the same on both. Measures are the printer's dots, 8 per millimetre.
 */

/** The paper's width, in millimetres. */
export type Paper = 58 | 80;

/** The dots a line prints on each paper (48 mm of 58, 72 mm of 80). */
export const PAPER_DOTS: Readonly<Record<Paper, number>> = { 58: 384, 80: 576 };

/** A text's height and its line's, in dots. */
type TextSize = { size: number; line: number };

export type ReceiptRow =
  /** The business's logo; its name, `text`, when there is none. */
  | ({ kind: "logo"; text: string } & TextSize)
  | ({
      kind: "text";
      text: string;
      bold: boolean;
      align: "left" | "center";
      /** In a frame of its own, 12 dots under the row before. */
      boxed: boolean;
    } & TextSize)
  /** Two texts on a line, one at each side: the right one is never cut. */
  | ({ kind: "pair"; text: string; right: string } & TextSize)
  /** A dashed line, with its room above and below. */
  | { kind: "rule" }
  /** A QR code in the middle, as large as the paper lets it be (codeDots). */
  | ({ kind: "code" } & ReceiptCode);

/** A QR code's dark modules, row by row, and as an SVG path (qrRuns). */
export type ReceiptCode = {
  /** Its modules on a side. */
  count: number;
  rows: readonly (readonly { start: number; length: number }[])[];
  path: string;
};

/** The room over and under a code, in dots, and the light modules a reader needs at its sides. */
export const CODE_SPACE = { top: 4, bottom: 10 };
const CODE_QUIET = 4;
/** A module's dots: the most, and the least a phone reads on paper (0.5 mm). */
const CODE_DOTS = { most: 6, least: 4 };

/** The dots of a module of a code of `count` modules on a side, in `width` dots: whole ones. */
export function codeDots(count: number, width: number): number {
  return Math.min(CODE_DOTS.most, Math.floor(width / (count + 2 * CODE_QUIET)));
}

const NAME: TextSize = { size: 38, line: 46 };
const BODY: TextSize = { size: 24, line: 31 };
const SMALL: TextSize = { size: 20, line: 27 };
const AMOUNT: TextSize = { size: 58, line: 68 };

/** The widest a bold character is on average in an amount, as a share of its height. */
const AMOUNT_CHAR = 0.62;

/** The amount's size: smaller for a long one, on one line of the narrowest paper. */
function amountSize(text: string): TextSize {
  const size = Math.min(AMOUNT.size, Math.floor(PAPER_DOTS[58] / (text.length * AMOUNT_CHAR)));
  return { size, line: Math.round((size * AMOUNT.line) / AMOUNT.size) };
}

const METHODS = {
  lightning: "receipts.ticket.lightning",
  onchain: "receipts.ticket.bitcoin",
  mixed: "receipts.ticket.mixed",
  card: "receipts.ticket.card"
} as const;

/**
 * The rows of `receipt`, in the app's language and the device's number and date formats. `code`:
 * its sale's page's, left out when it is too dense for the narrowest paper.
 */
export function receiptRows(
  receipt: Receipt,
  t: TFunction,
  languageTag: string,
  code: ReceiptCode | null = null
): ReceiptRow[] {
  const { amount } = receipt;
  const figure = (minor: number) => formatFiat(minor, amount.digits, languageTag);
  const centred = (text: string, size: TextSize = BODY, bold = false): ReceiptRow => ({
    kind: "text",
    text,
    ...size,
    bold,
    align: "center",
    boxed: false
  });
  const pair = (text: string, right: string): ReceiptRow => ({
    kind: "pair",
    text,
    right,
    ...BODY
  });
  const rule: ReceiptRow = { kind: "rule" };

  const rows: ReceiptRow[] = [{ kind: "logo", text: receipt.businessName, ...NAME }];
  if (receipt.takenBy !== null) {
    rows.push(centred(t("receipts.ticket.takenBy", { name: receipt.takenBy })));
  }
  if (receipt.kind !== "sale") {
    rows.push({
      kind: "text",
      text: t(`receipts.ticket.${receipt.kind}`),
      ...BODY,
      bold: true,
      align: "center",
      boxed: true
    });
  }
  rows.push(rule);
  if (receipt.lines !== null && receipt.lines.length > 0) {
    for (const { name, quantity, minor } of receipt.lines) {
      rows.push(pair(`${formatInteger(quantity, languageTag)} × ${name}`, figure(minor)));
    }
    rows.push(rule);
  }
  if (receipt.note !== "") {
    rows.push(
      { kind: "text", text: receipt.note, ...BODY, bold: true, align: "left", boxed: false },
      rule
    );
  }

  const total =
    amount.unit === SATS_CURRENCY
      ? t("pos.satsLabel", { sats: figure(amount.minor) })
      : `${figure(amount.minor)} ${amount.unit}`;
  rows.push(centred(total, amountSize(total), true));
  if (receipt.sats !== null) {
    rows.push(centred(t("pos.satsLabel", { sats: formatInteger(receipt.sats, languageTag) })));
  }
  if (receipt.rate !== null) {
    // A price to read, not an amount to count: a rate is a float.
    const price = figure(Math.round(receipt.rate * 10 ** amount.digits));
    rows.push(centred(t("receipts.ticket.rate", { price: `${price} ${amount.unit}` }), SMALL));
  }
  rows.push(
    rule,
    pair(
      t(receipt.method === null ? "receipts.ticket.bitcoin" : METHODS[receipt.method]),
      formatDate(receipt.paidAt, languageTag, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      })
    )
  );
  for (const { label, value } of receipt.cardLines) {
    rows.push(pair(t(`receipts.ticket.${label}`), value));
  }
  if (receipt.reference !== null) {
    rows.push(pair(t("receipts.ticket.reference"), receipt.reference));
  }
  if (code !== null && codeDots(code.count, PAPER_DOTS[58]) >= CODE_DOTS.least) {
    rows.push(rule, { kind: "code", ...code }, centred(t("receipts.ticket.page"), SMALL));
  }
  rows.push(rule, centred(t("receipts.ticket.thanks")), centred("sattle.me", SMALL));
  return rows;
}
