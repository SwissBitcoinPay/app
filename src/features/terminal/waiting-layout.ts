import { gutter, qr } from "@/theme";

import { RING_EDGE } from "./CodeRing";

/** How close the rows of the charge screen are, on a phone. */
export type WaitingDensity = "regular" | "medium" | "compact";

/** The code's side: the roomier rows are kept as long as they leave it `comfortable`. */
const CODE = { comfortable: 232, max: 340 };

/**
 * What a phone's charge screen takes around its code, every way to pay shown: its header, its rows
 * and their gaps, and some room for a text on one more line. `round`: Android's round buttons;
 * `pair`: the iPhone's and the web's.
 */
const AROUND = {
  round: { regular: 516, medium: 500, compact: 450 },
  pair: { regular: 492, medium: 480, compact: 415 }
};

const DENSITIES = ["regular", "medium", "compact"] as const;

/**
 * The charge screen's rows and code in a window of `width` by `height` (between its safe areas):
 * the largest code all fits with, without scrolling, never under `qr.size` (a smaller phone then
 * scrolls). `column`: the most its content is wide (a tablet). `extra`: what else shows, in points.
 */
export function waitingLayout({
  width,
  height,
  column,
  buttons,
  extra = 0
}: {
  width: number;
  height: number;
  column: number;
  buttons: keyof typeof AROUND;
  extra?: number;
}): { density: WaitingDensity; code: number } {
  const widest = Math.min(CODE.max, Math.min(width - 2 * gutter, column) - 2 * RING_EDGE);
  const room = (density: WaitingDensity) => height - extra - AROUND[buttons][density];
  const density = DENSITIES.find((rows) => room(rows) >= CODE.comfortable) ?? "compact";
  return { density, code: Math.max(qr.size, Math.min(widest, Math.floor(room(density)))) };
}
