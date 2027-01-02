import { LOGO_DATA_URI, escapeHtml } from "@/features/invoices/invoice-html";
import { mmToPoints } from "@/features/invoices/pdf-page";
import {
  CODE_SPACE,
  codeDots,
  PAPER_DOTS,
  type Paper,
  type ReceiptRow
} from "@/lib/receipt/layout";

/*
 * A receipt as a page of its paper's width, for the system's print dialog: the same rows as the
 * printers' (layout.ts), black on white, in the system's own font. Its measures, in dots, are put
 * in millimetres (8 dots each).
 */

/** Room left around the rows, in millimetres, for the printers that cannot print to the edge. */
const MARGIN_Y = 4;

const mm = (dots: number) => `${dots / 8}mm`;

function rowHtml(row: ReceiptRow, logo: string | null, paper: Paper): string {
  switch (row.kind) {
    case "code": {
      const side = mm(row.count * codeDots(row.count, PAPER_DOTS[paper]));
      return `<svg style="width:${side};height:${side}" viewBox="0 0 ${row.count} ${row.count}" shape-rendering="crispEdges"><path d="${row.path}"/></svg>`;
    }
    case "rule":
      return "<hr>";
    case "logo":
      return logo !== null && LOGO_DATA_URI.test(logo)
        ? `<img src="${logo}" alt="">`
        : `<div class="center bold" style="${font(row)}">${escapeHtml(row.text)}</div>`;
    case "pair":
      return `<div class="pair" style="${font(row)}"><span>${escapeHtml(row.text)}</span><span>${escapeHtml(row.right)}</span></div>`;
    case "text": {
      const classes = [row.align, row.bold ? "bold" : ""].filter(Boolean).join(" ");
      const text = escapeHtml(row.text);
      return `<div class="${classes}" style="${font(row)}">${row.boxed ? `<span class="box">${text}</span>` : text}</div>`;
    }
  }
}

function font({ size, line }: { size: number; line: number }): string {
  return `font-size:${mm(size)};line-height:${mm(line)}`;
}

/** The document of `rows` on `paper`; `logo`, a data URI, in place of the business's name. */
export function receiptHtml(
  rows: readonly ReceiptRow[],
  logo: string | null,
  paper: Paper
): string {
  const side = (paper - PAPER_DOTS[paper] / 8) / 2;
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body { width: ${paper}mm; padding: ${MARGIN_Y}mm ${side}mm; background: #fff; color: #000; font-family: system-ui, Roboto, Helvetica, Arial, sans-serif; overflow-wrap: anywhere; -webkit-text-size-adjust: none; }
.center { text-align: center; }
.bold { font-weight: 700; }
.box { display: inline-block; margin-top: ${mm(12)}; padding: ${mm(4)} ${mm(16)}; border: ${mm(3)} solid #000; }
.pair { display: flex; justify-content: space-between; gap: ${mm(PAIR_GAP)}; }
.pair span:last-child { flex-shrink: 0; white-space: nowrap; }
hr { border: 0; border-top: ${mm(3)} dashed #000; margin: ${mm(18)} 0; }
svg { display: block; margin: ${mm(CODE_SPACE.top)} auto ${mm(CODE_SPACE.bottom)}; }
img { display: block; max-width: 66%; max-height: ${mm(120)}; margin: 0 auto; filter: grayscale(1); }
</style>
</head>
<body>
${rows.map((row) => rowHtml(row, logo, paper)).join("\n")}
</body>
</html>`;
}

/** Room between a pair's two texts, in dots. */
const PAIR_GAP = 16;

/** The widest characters are in the fonts of the systems, as a share of their size. */
const CHARACTER_WIDTHS: readonly [RegExp, number][] = [
  [/[\sfijlrt.,:;'’!|()·-]/, 0.45],
  [/[MWmw@%]/, 1.1],
  [/\p{Lu}/u, 0.85],
  // Ideograms, kana, hangul, emoji: a whole square.
  [/[\u{1100}-\u{11ff}\u{2e80}-\u{1ffff}]/u, 1]
];
const CHARACTER_WIDTH = 0.65;

/** The most `text` measures at `size`, in dots: the font the system draws it with is not known. */
function widthOf(text: string, size: number): number {
  let width = 0;
  for (const character of text) {
    width += CHARACTER_WIDTHS.find(([kind]) => kind.test(character))?.[1] ?? CHARACTER_WIDTH;
  }
  return width * size;
}

/** The most lines `text` takes in `width` dots, cut between its words, and in one too long. */
function linesOf(text: string, size: number, width: number): number {
  const space = widthOf(" ", size);
  let lines = 1;
  let used = 0;
  for (const word of text.split(/\s+/)) {
    const wide = widthOf(word, size);
    if (used > 0 && used + space + wide <= width) {
      used += space + wide;
      continue;
    }
    if (used > 0) lines += 1;
    // Cut where a character no longer fits: up to one short of the width on each line.
    if (wide > width) lines += Math.ceil(wide / Math.max(width - size, size)) - 1;
    used = Math.min(wide, width);
  }
  return lines;
}

/**
 * The size of the receipt's page, in points: its paper's width, and a height that holds its rows,
 * the most their texts may take (linesOf): past it, its last lines would print on a second page.
 */
export function receiptPage(
  rows: readonly ReceiptRow[],
  paper: Paper
): { width: number; height: number } {
  const width = PAPER_DOTS[paper];
  let dots = 0;
  for (const row of rows) {
    if (row.kind === "rule") dots += 39;
    else if (row.kind === "code") {
      dots += CODE_SPACE.top + row.count * codeDots(row.count, width) + CODE_SPACE.bottom;
    } else {
      const room = row.kind === "pair" ? width - PAIR_GAP - widthOf(row.right, row.size) : width;
      const height = row.line * linesOf(row.text, row.size, Math.max(room, row.size));
      dots += row.kind === "logo" ? Math.max(120, height) : height;
      if (row.kind === "text" && row.boxed) dots += 26;
    }
  }
  return {
    width: Math.ceil(mmToPoints(paper)),
    height: Math.ceil(mmToPoints(dots / 8 + 2 * MARGIN_Y))
  };
}
