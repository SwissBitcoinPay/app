import createQrCode from "qrcode-generator";

/** Dark modules side by side on one row of a QR code: `length` of them from column `start`. */
export type QrRun = { start: number; length: number };

type QrRuns = { count: number; rows: readonly (readonly QrRun[])[] };

/**
 * The network of a code that carries one only, drawn on a disc in its middle (QrMarkDisc). The
 * modules under it are lost: such a code is made at a level that restores them (`qrLevel`).
 */
export type QrMark = "lightning" | "bitcoin";

/** Error correction: M restores 15 % of the code, Q 25 %. */
type QrLevel = "M" | "Q";

export function qrLevel(mark: QrMark | null | undefined): QrLevel {
  return mark ? "Q" : "M";
}

/**
 * The last codes made: QrPlate and BlurredQr draw the same value at once (the blurred copy over the
 * plate), CodePlate the code left over the new one, and making a long BIP-21 code tries all eight
 * masks.
 */
const KEPT = 2;
let made: { value: string; level: QrLevel; runs: QrRuns }[] = [];

/**
 * The dark modules of `value`'s QR code (error correction M by default), row by row as horizontal
 * runs, and the number of modules on a side: QrPlate draws each run as a View, BlurredQr as part of
 * a path.
 */
export function qrRuns(value: string, level: QrLevel = "M"): QrRuns {
  const known = made.find((code) => code.value === value && code.level === level);
  if (known) return known.runs;
  const code = createQrCode(0, level);
  code.addData(value);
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
  const runs = { count, rows };
  made = [{ value, level, runs }, ...made].slice(0, KEPT);
  return runs;
}
