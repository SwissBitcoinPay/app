import type { BucketUnit } from "./period";

/** How many steps the chart's axis has above 0. */
export const AXIS_STEPS = 3;

/** The first digits an axis' step may have, over 10. */
const STEP_DIGITS = [10n, 20n, 25n, 50n, 100n] as const;

/**
 * The axis' step for cells of `max` at most, in the summary's unit: the smallest of 1, 2, 2.5 and 5
 * times a power of ten, whole, AXIS_STEPS of which reach `max`. 1 when there is nothing to draw.
 */
export function axisStep(max: bigint): bigint {
  const steps = BigInt(AXIS_STEPS);
  for (let power = 1n; ; power *= 10n) {
    for (const digits of STEP_DIGITS) {
      if ((digits * power) % 10n !== 0n) continue;
      const step = (digits * power) / 10n;
      if (step * steps >= max) return step;
    }
  }
}

/** The cells between two labels under the chart may be any of these. */
const LABEL_STEPS = [1, 2, 3, 4, 5, 6, 10];

/** The most labels the chart's width holds, on a phone and on a computer. */
const MAX_LABELS: Record<BucketUnit, { phone: number; desktop: number }> = {
  hour: { phone: 4, desktop: 8 },
  day: { phone: 4, desktop: 7 },
  week: { phone: 3, desktop: 6 },
  month: { phone: 5, desktop: 8 },
  year: { phone: 5, desktop: 8 }
};

/** One cell in how many writes its label, from the first. */
export function labelStep(unit: BucketUnit, cells: number, desktop: boolean): number {
  const most = MAX_LABELS[unit][desktop ? "desktop" : "phone"];
  return LABEL_STEPS.find((step) => cells <= step * most) ?? Math.ceil(cells / most);
}
