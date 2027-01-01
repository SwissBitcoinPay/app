import type { TFunction } from "i18next";

import { LOGO_DATA_URI, escapeHtml, qrSvg, text } from "@/features/invoices/invoice-html";
import type { PageMargins } from "@/features/invoices/pdf-page";
import type { Language } from "@/i18n/languages";
import { palette } from "@/theme";

import { logoSvg } from "../export/report-html";
import { fileNamePart } from "../export/run";

/*
 * The poster of "Receive" ("Poster to print"): one A4 sheet with the business's full logo and name,
 * an invitation, the code of its Lightning address (the address alone, as "Receive" shows it) and
 * the address in full. One poster on the page, or two alike on its halves, to cut out. One HTML
 * document, which expo-print turns into a PDF on the device, the browser prints on the web
 * (src/features/invoices/pdf.ts), and the panel shows as its preview (PosterPreview.tsx).
 *
 * Every length is a number of `--m`, a millimetre of the sheet: a real one printed, 1/210 of the
 * view's width in the preview. The code is pure black on white, its quiet zone kept, error
 * correction Q: paper gets worn. Everything typed is escaped.
 */

/** "a4": one poster on the page; "a5": two, on its halves. */
export type PosterFormat = "a4" | "a5";

/** The sheet takes the whole page: its own paddings are wider than what printers leave blank. */
export const POSTER_MARGINS: PageMargins = { top: 0, right: 0, bottom: 0, left: 0 };

/** The longest invitation the merchant writes: it fits both formats. */
export const PHRASE_MAX_LENGTH = 80;

export type PosterOptions = {
  businessName: string;
  /** The owner's Lightning address. */
  address: string;
  /** The business's full logo, a data URI of its PNG or JPEG; anything else is left out. */
  logo: string | null;
  /** The invitation as printed; "": none. */
  phrase: string;
  format: PosterFormat;
  language: Language;
  /** The words of `language`. */
  t: TFunction;
  /** The `@font-face` rules of Plus Jakarta Sans (report-fonts.ts); "": the system's font. */
  fontFaces: string;
  /** Drawn for the screen: the sheet as wide as its view. */
  preview?: boolean;
};

/** The size of a phrase, from the largest (`p1`) to the smallest (`p5`): a capital takes more room. */
function phraseSize(phrase: string): string {
  const room = phrase.length + (phrase.match(/\p{Lu}/gu)?.length ?? 0) / 2;
  return room <= 18 ? "p1" : room <= 34 ? "p2" : room <= 50 ? "p3" : room <= 90 ? "p4" : "p5";
}

/** A character's width in Plus Jakarta Sans ExtraBold, in em, a little over an address's average. */
const ADDRESS_CHARACTER = 0.62;

/** The size of `address` that holds it on one line of `width`, `largest` at most. */
function addressSize(address: string, width: number, largest: number): string {
  return Math.min(largest, width / (ADDRESS_CHARACTER * address.length)).toFixed(2);
}

/** Font Awesome 6's "bolt" (Icon.tsx), as a path: the document has no icon font. */
const BOLT = `<svg class="bolt" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 448 512" aria-hidden="true"><path d="M349.4 44.6c5.9-13.7 1.5-29.7-10.6-38.5s-28.6-8-39.9 1.8l-256 224c-10 8.8-13.6 22.9-8.9 35.3S50.7 288 64 288H175.5L98.6 467.4c-5.9 13.7-1.5 29.7 10.6 38.5s28.6 8 39.9-1.8l256-224c10-8.8 13.6-22.9 8.9-35.3s-16.6-20.7-30-20.7H272.5L349.4 44.6z"/></svg>`;

export function posterHtml({
  businessName,
  address,
  logo,
  phrase,
  format,
  language,
  t,
  fontFaces,
  preview = false
}: PosterOptions): string {
  const half = format === "a5";
  const mark =
    logo !== null && LOGO_DATA_URI.test(logo) ? `<img class="mark" src="${logo}" alt="">` : "";
  const identity = `${mark}<div class="name${businessName.length > 24 ? " long" : ""}">${text(businessName)}</div>`;
  const invitation =
    phrase === "" ? "" : `<p class="phrase ${phraseSize(phrase)}">${text(phrase)}</p>`;
  const code = `<div class="qr">${qrSvg(address, 140, "Q")}</div>
<div class="network">${BOLT}${text(t("wallet.receive.lightning"))}</div>
<div class="address" style="--s:${half ? addressSize(address, 94, 7) : addressSize(address, 186, 10.5)}">${text(address)}</div>`;
  const how = `<p class="how">${text(t("wallet.poster.printed.how"))}</p>`;
  const foot = `<footer>${text(t("common.poweredBy"))}${logoSvg()}</footer>`;
  const classes = `${format}${phrase === "" ? " bare" : ""}`;
  const side = `<section class="half">
<div class="start">${identity}${invitation}${how}${foot}</div>
<div class="end">${code}</div>
</section>`;
  const body = half
    ? `${side}\n${side}`
    : `${identity}${invitation}
<div class="middle">${code}${how}</div>
${foot}`;
  return `<!doctype html>
<html lang="${escapeHtml(language)}">
<head>
<meta charset="utf-8">${preview ? `\n<meta name="viewport" content="width=device-width, initial-scale=1">` : ""}
<title>${text(`${t("wallet.poster.title")} ${businessName}`)}</title>
<style>
  ${fontFaces}
  :root { --m: ${preview ? "calc(100vw / 210)" : "1mm"}; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  body { background: #fff; font-family: "Plus Jakarta Sans", -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; font-weight: 500; color: #000; }
  /* A little shorter than the page: rounded up by a printer's driver, it would take a second one. */
  .poster { width: calc(210 * var(--m)); height: calc(296 * var(--m)); overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
  .poster svg { display: block; flex: none; }
  .mark { display: block; flex: 0 1 auto; min-height: 0; max-width: 100%; object-fit: contain; }
  .name, .phrase, .how, .middle, footer { flex: none; }
  .name { max-width: 100%; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
  .phrase { max-width: 100%; font-weight: 800; letter-spacing: -0.02em; line-height: 1.12; overflow-wrap: anywhere; text-wrap: balance; }
  .qr svg { width: 100%; height: 100%; }
  .network { display: flex; align-items: center; justify-content: center; gap: calc(2 * var(--m)); font-weight: 800; line-height: 1.3; }
  .bolt { width: 0.875em; height: 1em; }
  .address { font-weight: 800; font-size: calc(var(--s) * var(--m)); line-height: 1.3; text-align: center; overflow-wrap: anywhere; }
  footer { display: flex; align-items: center; gap: calc(1.6 * var(--m)); color: ${palette.stone}; }
  footer .logo { width: auto; height: 1.05em; }

  .a4 { display: flex; flex-direction: column; align-items: center; padding: calc(13 * var(--m)) calc(12 * var(--m)) calc(11 * var(--m)); text-align: center; }
  .a4 .mark { height: calc(28 * var(--m)); }
  .a4 .name { margin-top: calc(2.5 * var(--m)); font-size: calc(9 * var(--m)); }
  .a4 .name.long { font-size: calc(7 * var(--m)); }
  .a4 .phrase { margin-top: calc(5 * var(--m)); }
  .a4 .p1 { font-size: calc(19 * var(--m)); }
  .a4 .p2 { font-size: calc(15 * var(--m)); }
  .a4 .p3 { font-size: calc(13 * var(--m)); }
  .a4 .p4 { font-size: calc(11 * var(--m)); }
  .a4 .p5 { font-size: calc(9 * var(--m)); }
  .a4 .middle { display: flex; flex-direction: column; align-items: center; width: 100%; margin: auto 0; }
  /* The quiet zone runs under the texts' own room: blank either way. */
  .a4 .qr { width: calc(140 * var(--m)); height: calc(140 * var(--m)); margin: calc(-8 * var(--m)) 0 calc(-9 * var(--m)); }
  .a4 .network { font-size: calc(6.5 * var(--m)); }
  .a4 .address { width: 100%; margin-top: calc(1 * var(--m)); }
  .a4 .how { margin-top: calc(2.5 * var(--m)); font-size: calc(5 * var(--m)); line-height: 1.4; }
  .a4 footer { font-size: calc(4 * var(--m)); }
  .a4.bare .mark { height: calc(36 * var(--m)); }
  .a4.bare .name { font-size: calc(13 * var(--m)); font-weight: 800; }
  .a4.bare .name.long { font-size: calc(10 * var(--m)); }

  .half { display: flex; align-items: center; gap: calc(6 * var(--m)); height: 50%; padding: calc(11 * var(--m)) calc(12 * var(--m)); overflow: hidden; }
  .half + .half { border-top: calc(0.4 * var(--m)) dashed rgba(0, 0, 0, 0.45); }
  .start { display: flex; flex: 1; flex-direction: column; align-items: flex-start; min-width: 0; height: 100%; }
  .start .mark { height: calc(24 * var(--m)); margin-bottom: calc(2.5 * var(--m)); object-position: left center; }
  .start .name { margin-bottom: auto; font-size: calc(7.5 * var(--m)); }
  .start .name.long { font-size: calc(6 * var(--m)); }
  .start .phrase, .start .how { margin: calc(3 * var(--m)) 0 auto; }
  .start .p1, .start .p2 { font-size: calc(13 * var(--m)); }
  .start .p3 { font-size: calc(11 * var(--m)); }
  .start .p4 { font-size: calc(9.5 * var(--m)); }
  .start .p5 { font-size: calc(7.5 * var(--m)); }
  .start .how { font-size: calc(4.2 * var(--m)); line-height: 1.4; }
  .start footer { margin-top: calc(3 * var(--m)); font-size: calc(3.4 * var(--m)); }
  .end { flex: none; width: calc(94 * var(--m)); }
  .end .qr { width: calc(102 * var(--m)); height: calc(102 * var(--m)); margin: calc(-9 * var(--m)) calc(-4 * var(--m)) calc(-7 * var(--m)); }
  .end .network { font-size: calc(5.6 * var(--m)); }
  .end .address { margin-top: calc(1 * var(--m)); }
  .bare .start .mark { height: calc(38 * var(--m)); }
  .bare .start .name { font-size: calc(11 * var(--m)); font-weight: 800; }
  .bare .start .name.long { font-size: calc(8 * var(--m)); }
</style>
</head>
<body>
<main class="poster ${classes}">
${body}
</main>
</body>
</html>`;
}

/** The PDF's file name: "Poster-My-Shop.pdf", in characters every file system takes. */
export function posterFileName(businessName: string, t: TFunction): string {
  return `${fileNamePart(`${t("wallet.poster.title")} ${businessName}`)}.pdf`;
}
