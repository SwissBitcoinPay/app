import { gutter, qr } from "@/theme";

import { RING_EDGE } from "./CodeRing";

/** How close the rows of the charge screen are, on a phone. */
export type WaitingDensity = "regular" | "medium" | "compact";

/**
 * The space between the screen's rows, over its code's ring and at its ends; its amount's size, and
 * the space over its sats.
 */
export const WAITING_ROWS = {
  regular: { gap: 14, ring: 8, top: 6, bottom: 4, amount: "large", sats: 11 },
  medium: { gap: 11, ring: 8, top: 6, bottom: 4, amount: "medium", sats: 11 },
  compact: { gap: 6, ring: 4, top: 0, bottom: 0, amount: "medium", sats: 4 }
} as const satisfies Record<WaitingDensity, object>;

/** The row of the verified domain and the note, under the amount: their pills' `compact` height. */
const SALE_ROW = 30;

/** The code's side: the roomier rows are kept as long as they leave it `comfortable`. */
const CODE = { comfortable: 232, max: 340 };

/**
 * What a phone's charge screen takes around its code, every way to pay shown: its header, its rows
 * (but the domain and note's) and their gaps, the space the shell keeps under it (ShellMain), and
 * some room to spare. `round`: Android's round buttons; `pair`: the iPhone's and the web's.
 */
const AROUND = {
  round: { regular: 516, medium: 500, compact: 438 },
  pair: { regular: 492, medium: 480, compact: 405 }
};

const DENSITIES = ["regular", "medium", "compact"] as const;

/**
 * The charge screen's rows and code in a window of `width` by `height` (between its safe areas):
 * the largest code all fits with, without scrolling, never under `qr.size` (a smaller phone then
 * scrolls). `column`: the most its content is wide (a tablet). `saleRow`: the domain or the note
 * shows. `extra`: what else shows, in points.
 */
export function waitingLayout({
  width,
  height,
  column,
  buttons,
  saleRow = false,
  extra = 0
}: {
  width: number;
  height: number;
  column: number;
  buttons: keyof typeof AROUND;
  saleRow?: boolean;
  extra?: number;
}): { density: WaitingDensity; code: number } {
  const widest = Math.min(CODE.max, Math.min(width - 2 * gutter, column) - 2 * RING_EDGE);
  const room = (density: WaitingDensity) =>
    height -
    extra -
    AROUND[buttons][density] -
    (saleRow ? SALE_ROW + WAITING_ROWS[density].gap : 0);
  const density = DENSITIES.find((rows) => room(rows) >= CODE.comfortable) ?? "compact";
  return { density, code: Math.max(qr.size, Math.min(widest, Math.floor(room(density)))) };
}
