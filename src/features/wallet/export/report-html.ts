import type { TFunction } from "i18next";

import { LOGO_HEIGHT, LOGO_PATHS, LOGO_WIDTH } from "@/components/layout/logo-paths";
import { escapeHtml } from "@/features/invoices/invoice-html";
import type { PageMargins } from "@/features/invoices/pdf-page";
import { dateOf } from "@/features/invoices/invoices";
import type { ActivitySource } from "@/features/activity/model";
import { formatDate } from "@/lib/locale/date";
import { formatDecimal, formatInteger } from "@/lib/locale/format";
import { BRIDGED_CURRENCIES, bridgePeriodAt, type BridgePeriod } from "@/lib/rates/sources";
import { sumMinor } from "@/lib/terminal/amount";
import { palette } from "@/theme";

import { btcText, fiatText, rateText, rowLabel, rowRemark, rowSource } from "./describe";
import type { DayRange } from "./period";
import { merchantRate, mtpSaleAmount, type ExportRow, type RowValue, type ShownRate } from "./rows";

/*
 * "Simple (PDF)" of "Export" (as v2's, of the dashboard's activity: its summary, then the list of
 * the lines): a statement of the business, as one HTML document of A4 that expo-print turns into a
 * PDF on the device and the browser prints on the web (src/features/invoices/pdf.ts). v2's was
 * Swiss Bitcoin Pay's, with its commissions and its bank transfers: v3 has neither, the sats are in
 * the merchant's own wallet. Each line tells its amount in BTC, its value in a currency (rowValue:
 * a sale's own amount in the currency it was typed in, a sale to Mt Pelerin's order's amount in the
 * currency it wires, else its sats at the rate recorded at its payment) and, under it, the price of
 * bitcoin it was valued at (ShownRate: BTC times it makes the value again, to the minor unit), then
 * for a value in another currency than the merchant's, the price in the merchant's recorded at its
 * payment (merchantRate); a line without a rate recorded tells BTC only. A sale to Mt Pelerin's
 * fees in the currency hold its transfer fee: the note says so. Its label, then
 * its source under it ("Point of sale", "Received"...): a sale and a mere transfer told apart. The
 * summary counts the lines by source and adds up what came in, what went out and what sending cost,
 * in BTC (every line) and in the currency (the values, one total per currency), so that each column
 * adds up to the last sat and to the last cent. A note says what the values are. Everything typed
 * is escaped. Laid out as v2's statement (the logo, the business on the right, the title, the
 * period on a band, the summary's blocks), in Plus Jakarta Sans, the brand's font, with the
 * sattle.me logo alone at its head and foot (no company named as its issuer, the business's own
 * statement), then its lines. Each text in its own element and class: the MCP server's tests read
 * them back (sattleme/mcp-server, test/export-format.test.ts).
 */

/** The statement's page margins: A4 (src/features/invoices/pdf-page.ts). */
export const REPORT_MARGINS: PageMargins = { top: 16, right: 18, bottom: 16, left: 18 };

export type ReportOptions = {
  businessName: string;
  days: DayRange;
  currency: string;
  digits: number;
  /** The app's language, for the document's `lang`. */
  language: string;
  /** The device's locale: numbers and dates. */
  languageTag: string;
  t: TFunction;
  /** When the statement is made. */
  madeAt: Date;
  /**
   * The `@font-face` rules of Plus Jakarta Sans (report-fonts.ts); without them, the system's font.
   * CSS made by the app, never anything typed.
   */
  fontFaces?: string;
};

/** The sources in the summary's order: the sales first, then the transfers. */
const SOURCES: readonly Exclude<ActivitySource, "recovered">[] = [
  "pos",
  "link",
  "page",
  "integration",
  "receive",
  "fees",
  "send"
];

/** An amount of a currency, in its minor units. */
type Money = { minor: bigint; currency: string; digits: number };

/** A total of the summary: of the sats of its lines, and of their values, one sum per currency. */
class Total {
  sats = 0n;
  private lines = 0;
  private readonly sums = new Map<string, Money>();

  /** A line's sats, and its value (null without one: in the BTC total only). */
  add(sats: bigint, value: Money | null): void {
    this.sats += sats;
    this.lines += 1;
    if (!value) return;
    const known = this.sums.get(value.currency);
    // With the most digits of the two (rescaled up: exact).
    this.sums.set(value.currency, known ? { ...known, ...sumMinor([known, value]) } : value);
  }

  /**
   * The sums of the values, the currency of `none` first, then the others by code; `none` (a
   * zero) without any line; none for lines none of which has a value (the total is not known).
   */
  values(none: Money): Money[] {
    if (this.lines === 0) return [none];
    return [...this.sums.values()].sort(
      (a, b) =>
        Number(b.currency === none.currency) - Number(a.currency === none.currency) ||
        (a.currency < b.currency ? -1 : 1)
    );
  }
}

export function reportHtml(
  rows: readonly ExportRow[],
  /** rowValue of each of `rows`, in their order (null: a line without a value). */
  values: readonly (RowValue | null)[],
  options: ReportOptions
): string {
  const { businessName, days, currency, digits, language, languageTag, t, madeAt } = options;
  const fontFaces = options.fontFaces ?? "";
  const valueOf = (index: number): RowValue | null => values[index] ?? null;
  // A line's fees in its value's currency, when its value tells them.
  const feeOf = (index: number): Money | null => {
    const value = valueOf(index);
    return value && value.feeMinor !== null ? { ...value, minor: value.feeMinor } : null;
  };
  const fiat = ({ minor, currency: code, digits: decimals }: Money, signed: boolean): string =>
    fiatText(minor, decimals, code, languageTag, signed);
  const zero: Money = { minor: 0n, currency, digits };

  const received = new Total();
  const sent = new Total();
  const fees = new Total();
  const sattleFees = new Total();
  // sattle.me's own account: the fees it received, and in how many transfers.
  const feesReceived = new Total();
  let feeTransfers = 0;
  const counts = new Map<ActivitySource, number>();
  // A sending whose fees are not told (a payout copied from the v2 account): no total of the fees
  // then, which would tell less than was paid (never "0").
  const feesKnown = rows.every((row) => row.kind !== "sent" || row.feeSats !== null);
  rows.forEach((row, index) => {
    counts.set(row.item.source, (counts.get(row.item.source) ?? 0) + 1);
    if (row.kind === "sent") {
      sent.add(row.sats, valueOf(index));
      if (row.feeSats !== null) fees.add(row.feeSats, feeOf(index));
    } else {
      received.add(row.sats, valueOf(index));
      if (row.feeSats !== null) sattleFees.add(row.feeSats, feeOf(index));
      if (row.item.source === "fees") {
        feesReceived.add(row.sats, valueOf(index));
        feeTransfers += row.item.payments.length;
      }
    }
  });

  const day = (value: string) =>
    formatDate(dateOf(value), languageTag, { day: "numeric", month: "long", year: "numeric" });
  const period = t("walletExport.pdf.period", { first: day(days.first), last: day(days.last) });
  const made = formatDate(madeAt, languageTag, { day: "numeric", month: "long", year: "numeric" });

  // v2's blocks: what was counted, what came in (with sattle.me's fees on it), what went out (with
  // what sending cost). Each line of three cells: its label, in BTC, in the currency. A total of
  // several currencies: one line each, the label and the BTC on the first.
  const line = (kind: "lead" | "sub", label: string, btc: string, value: string) =>
    `<tr class="${kind}"><td>${escapeHtml(label)}</td><td class="num">${escapeHtml(btc)}</td><td class="num">${escapeHtml(value)}</td></tr>`;
  const count = (kind: "lead" | "sub", label: string, n: number) =>
    line(kind, label, "", formatInteger(n, languageTag));
  const amounts = (kind: "lead" | "sub", label: string, total: Total, negate: boolean) => {
    const sign = (minor: bigint) => (negate ? -minor : minor);
    const btc = btcText(sign(total.sats), languageTag, true);
    const sums = total.values(zero);
    // Lines none of which has a value: no total in the currency, never "0".
    if (sums.length === 0) return [line(kind, label, btc, "—")];
    return sums.map((sum, index) =>
      line(
        kind,
        index === 0 ? label : "",
        index === 0 ? btc : "",
        fiat({ ...sum, minor: sign(sum.minor) }, true)
      )
    );
  };
  const blocks = [
    [
      count("lead", t("walletExport.pdf.count"), rows.length),
      ...SOURCES.flatMap((source) => {
        const n = counts.get(source) ?? 0;
        return n === 0 ? [] : [count("sub", t(`walletExport.pdf.countOf.${source}`), n)];
      })
    ],
    [
      ...amounts("lead", t("walletExport.pdf.received"), received, false),
      // None told without a line that pays them.
      ...(rows.some((row) => row.kind !== "sent" && row.feeSats !== null)
        ? amounts("sub", t("walletExport.pdf.sattleFees"), sattleFees, true)
        : []),
      ...(feeTransfers > 0
        ? amounts(
            "sub",
            t("walletExport.pdf.feesReceived", {
              count: feeTransfers,
              formatted: formatInteger(feeTransfers, languageTag)
            }),
            feesReceived,
            false
          )
        : [])
    ],
    ...(counts.has("send")
      ? [
          [
            ...amounts("lead", t("walletExport.pdf.sent"), sent, false),
            ...(feesKnown ? amounts("sub", t("walletExport.pdf.fees"), fees, true) : [])
          ]
        ]
      : [])
  ];
  const summary = blocks
    .map((block) => `<tbody class="block">\n${block.join("\n")}\n</tbody>`)
    .join("\n");

  // "Remark": a column only when a line has one, the width of A4 kept for the labels otherwise.
  const remarks = rows.some((row) => rowRemark(row, t, languageTag) !== "");
  const list = rows
    .map((row, index) => {
      const date = formatDate(new Date(row.item.timestamp * 1000), languageTag, {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
      // The label, then its source under it; the source alone without a label.
      const label = rowLabel(row, t, languageTag);
      const described = `${label === "" ? "" : `<div class="label">${escapeHtml(label)}</div>`}<div class="source">${escapeHtml(rowSource(row, t))}</div>`;
      const remark = remarks
        ? `\n  <td class="remark">${escapeHtml(rowRemark(row, t, languageTag))}</td>`
        : "";
      // The value, then the price of bitcoin it was made with under it, and for a value in another
      // currency than the merchant's, the price in the merchant's recorded at its payment; "—"
      // without a value.
      const value = valueOf(index);
      const prices = [value?.shown ?? null, merchantRate(row, value, currency)].flatMap(
        (price: ShownRate | null) =>
          price
            ? [
                `<div class="rate">${escapeHtml(
                  t("walletExport.pdf.rate", {
                    rate: rateText(price, languageTag),
                    currency: price.currency
                  })
                )}</div>`
              ]
            : []
      );
      const worth = value
        ? `<div class="fiat">${escapeHtml(fiat(value, true))}</div>${prices.join("")}`
        : '<div class="fiat">—</div>';
      return `<tr>
  <td class="date">${escapeHtml(date)}</td>
  <td>${described}</td>${remark}
  <td class="num">${escapeHtml(btcText(row.sats, languageTag, true))}</td>
  <td class="num">${worth}</td>
</tr>`;
    })
    .join("\n");

  // The values' currency in their header when they all share it (the merchant's when no line has
  // a value); else each says its own.
  const currencies = new Set(values.flatMap((value) => (value ? [value.currency] : [])));
  const valueHeader =
    currencies.size > 1
      ? t("walletExport.pdf.amountMixed")
      : t("walletExport.pdf.amount", { unit: [...currencies][0] ?? currency });
  // A currency CoinGecko does not quote: its rates are another currency's times a fixed factor,
  // one per period (BRIDGED_CURRENCIES), and the statement says each factor its lines used. A line
  // copied from the v2 account has the v2 server's price, not a bridged one.
  const periodsUsed = new Map<string, Set<BridgePeriod>>();
  for (const [index, value] of values.entries()) {
    const row = rows[index];
    // The rates the statement shows: a transfer's value's, a sale's in the merchant's currency.
    const shown = value && row && (!value.own || merchantRate(row, value, currency) !== null);
    if (!shown || row.item.imported) continue;
    for (const rate of value.rates ?? (value.rate ? [value.rate] : [])) {
      const bridge = BRIDGED_CURRENCIES[rate.currency];
      const period = bridge ? bridgePeriodAt(bridge, rate.hour) : null;
      if (!period) continue;
      periodsUsed.set(rate.currency, (periodsUsed.get(rate.currency) ?? new Set()).add(period));
    }
  }
  const bridged = [...periodsUsed].map(([code, used]) => {
    const { via, until, inverse } = BRIDGED_CURRENCIES[code]!;
    // A parity fixed by law: its one factor, said as such.
    if (until === null) {
      const [{ factor }] = [...used] as [BridgePeriod];
      return t("walletExport.pdf.bridgedPegNote", {
        currency: code,
        via,
        factor: formatDecimal(factor, 5, languageTag)
      });
    }
    const factors = [...used]
      .sort((a, b) => a.from - b.from)
      .map(({ from, factor }, index) =>
        t(index === 0 ? "walletExport.pdf.bridgedFactor" : "walletExport.pdf.bridgedFactorSince", {
          // Said the way the parity is defined: 2.6008 USD to 1 OMR, not 0.3845 OMR to 1 USD.
          factor: formatDecimal(inverse ? 1 / factor : factor, 5, languageTag),
          currency: inverse ? via : code,
          via: inverse ? code : via,
          date: formatDate(new Date(from * 1000), languageTag, {
            day: "numeric",
            month: "long",
            year: "numeric",
            timeZone: "UTC"
          })
        })
      );
    return t("walletExport.pdf.bridgedNote", { currency: code, via, factors: factors.join("; ") });
  });
  const notes = `<p class="notes">${escapeHtml(
    [
      // The history copied from a v2 account: its prices are the v2 server's, not CoinGecko's.
      t(
        rows.some(({ item }) => item.imported)
          ? "walletExport.pdf.valuesNoteImported"
          : "walletExport.pdf.valuesNote"
      ),
      // A sale to Mt Pelerin at its order's amount (rowValue): its fees in the currency are not its
      // BTC's any more.
      ...(rows.some((row) => mtpSaleAmount(row) !== null)
        ? [t("walletExport.pdf.mtpSaleNote")]
        : []),
      ...bridged
    ].join(" ")
  )}</p>`;
  return `<!doctype html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">
<title>${escapeHtml(t("walletExport.pdf.title"))}</title>
<style>
  ${fontFaces}
  /* Printers leave backgrounds out unless told: the period's band keeps its sand. */
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Plus Jakarta Sans", -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-weight: 500; font-size: 10pt; color: ${INK}; }
  .logo { display: block; height: 8mm; width: auto; }
  .business { margin-top: 14mm; text-align: right; font-size: 12pt; font-weight: 700; }
  h1 { margin: 22mm 0 0; font-size: 24pt; font-weight: 800; letter-spacing: -0.01em; }
  .made { margin: 4mm 0 0; font-size: 11pt; }
  .band { margin-top: 8mm; padding: 3mm 4mm; background: ${SAND}; text-align: right; font-size: 11pt; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  .summary { margin-top: 4mm; }
  .summary td { padding: 1mm 5mm; }
  .summary tbody.block::before { content: ""; display: table-row; height: 5mm; }
  .summary tr.lead td { font-size: 10.5pt; font-weight: 700; }
  .summary tr.sub td { font-size: 9.5pt; color: ${STONE}; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; padding-left: 4mm; }
  .rule { margin: 8mm 0 0; border: 0; border-top: 0.25mm solid ${RULE}; }
  h2 { margin: 7mm 0 0; font-size: 12pt; font-weight: 800; }
  .list { margin-top: 3mm; }
  .list th { text-align: left; font-size: 8.5pt; font-weight: 700; color: ${STONE}; padding: 0 3mm 2mm 0; border-bottom: 0.25mm solid ${RULE}; }
  .list td { font-size: 9pt; padding: 2mm 3mm 2mm 0; border-bottom: 0.25mm solid ${HAIRLINE}; vertical-align: top; }
  .list .num { padding-right: 0; }
  /* The amounts' header on their right edge, as they are (.list th aligns the others left). */
  .list th.num { text-align: right; }
  .list tr { page-break-inside: avoid; }
  .date { white-space: nowrap; }
  .remark { font-size: 8pt; color: ${STONE}; }
  /* A line's source under its label, the price of bitcoin under its value: as small as a remark. */
  .source, .rate { font-size: 8pt; color: ${STONE}; }
  .label + .source, .fiat + .rate, .rate + .rate { margin-top: 0.5mm; }
  .empty { margin-top: 3mm; color: ${STONE}; }
  .notes { margin: 6mm 0 0; font-size: 8pt; line-height: 1.5; color: ${STONE}; }
  .foot { margin-top: 12mm; text-align: center; page-break-inside: avoid; }
  .foot .logo { display: inline-block; height: 5mm; }
</style>
</head>
<body>
<header>
  ${logoSvg()}
  <div class="business">${escapeHtml(businessName)}</div>
</header>
<h1>${escapeHtml(t("walletExport.pdf.title"))}</h1>
<p class="made">${escapeHtml(t("walletExport.pdf.made", { date: made }))}</p>
<div class="band">${escapeHtml(period)}</div>
<table class="summary">
${summary}
</table>
<hr class="rule">
<h2>${escapeHtml(t("walletExport.pdf.lines"))}</h2>
${
  rows.length === 0
    ? `<p class="empty">${escapeHtml(t("walletExport.pdf.none"))}</p>`
    : `<table class="list">
  <thead><tr>
    <th>${escapeHtml(t("walletExport.columns.dateAndTime"))}</th>
    <th>${escapeHtml(t("walletExport.columns.label"))}</th>${
      remarks ? `\n    <th>${escapeHtml(t("walletExport.columns.remark"))}</th>` : ""
    }
    <th class="num">${escapeHtml(t("walletExport.pdf.amount", { unit: "BTC" }))}</th>
    <th class="num">${escapeHtml(valueHeader)}</th>
  </tr></thead>
  <tbody>
${list}
  </tbody>
</table>`
}
${notes}
<footer class="foot">${logoSvg()}</footer>
</body>
</html>`;
}

// The brand's colours (src/theme/tokens.ts) and its two lines' inks: the palette's, a printed
// report is light whatever the app's theme.
const INK = palette.ink;
const STONE = palette.stone;
const SAND = palette.sand;
const RULE = palette.ink35;
const HAIRLINE = palette.ink14;

/** The sattle.me logo, a vector (the app's own paths, Logo.tsx), named as Logo.tsx names it. */
export function logoSvg(): string {
  const paths = LOGO_PATHS.map(
    ({ fill, d }) => `<path fill="${escapeHtml(fill)}" d="${escapeHtml(d)}"/>`
  ).join("");
  return `<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}" role="img" aria-label="sattle.me">${paths}</svg>`;
}
