import createQrCode from "qrcode-generator";

import { logFailure } from "@/lib/log/log";

import { qrSegments } from "./qr-segments";

/** Dark modules side by side on one row of a QR code: `length` of them from column `start`. */
export type QrRun = { start: number; length: number };

type QrRuns = {
  count: number;
  rows: readonly (readonly QrRun[])[];
  /** The same runs as one SVG path, a module being one unit. */
  path: string;
};

/**
 * The network of a code that carries one only, drawn on a disc in its middle (QrMarkDisc). The
 * modules under it are lost: such a code is made at a level that restores them (`qrLevel`).
 */
export type QrMark = "lightning" | "bitcoin";

/** Error correction: L restores 7 % of the code, M 15 %, Q 25 %. */
export type QrLevel = "L" | "M" | "Q";

export function qrLevel(mark: QrMark | null | undefined): QrLevel {
  return mark ? "Q" : "M";
}

/**
 * The codes used last, the latest first: making a long BIP-21 code tries all eight masks. Enough for
 * the three codes a sale has to choose from (saleCodes), and those of its previous invoice while
 * they fade out.
 */
export const KEPT = 6;
let made: { value: string; level: QrLevel; runs: QrRuns }[] = [];

/**
 * The dark modules of `value`'s QR code (error correction M by default), row by row as horizontal
 * runs and as one path (QrPlate), and the number of modules on a side. A payment URI's address and
 * invoice are stored in uppercase, for fewer modules (qrSegments): `value` itself stays as it is.
 */
export function qrRuns(value: string, level: QrLevel = "M"): QrRuns {
  const known = made.find((code) => code.value === value && code.level === level);
  if (known) {
    made = [known, ...made.filter((code) => code !== known)];
    return known.runs;
  }
  const code = createQrCode(0, level);
  for (const { data, mode } of qrSegments(value)) code.addData(data, mode);
  code.make();
  const count = code.getModuleCount();
  const rows: QrRun[][] = [];
  for (let row = 0; row < count; row++) {
    const runs: QrRun[] = [];
    let col = 0;
    while (col < count) {
      if (code.isDark(row, col)) {
        const start = col;
        while (col < count && code.isDark(row, col)) col++;
        runs.push({ start, length: col - start });
      } else {
        col++;
      }
    }
    rows.push(runs);
  }
  const path = rows
    .flatMap((runs, row) =>
      runs.map(({ start, length }) => `M${start} ${row}h${length}v1h-${length}z`)
    )
    .join("");
  const runs = { count, rows, path };
  made = [{ value, level, runs }, ...made].slice(0, KEPT);
  return runs;
}

/**
 * Makes `codes` ahead of their drawing, one per task so that none holds the screen for long. Returns
 * what stops it.
 */
export function prepareQrCodes(codes: readonly { value: string; level: QrLevel }[]): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const prepare = ([code, ...rest]: typeof codes) => {
    if (!code) return;
    timer = setTimeout(() => {
      try {
        qrRuns(code.value, code.level);
      } catch (error) {
        logFailure("Preparing a QR code failed", error);
      }
      prepare(rest);
    }, 0);
  };
  prepare(codes);
  return () => clearTimeout(timer);
}
