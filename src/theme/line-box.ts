import type { TextStyle } from "react-native";

import type { FontName } from "./fonts";

/**
 * A font's line as iOS lays it out, in ems: above the baseline and below it (`hhea`; no font of
 * the app has a line gap). font-metrics.test.ts checks them against the files.
 */
export type FontLine = { ascent: number; descent: number };

const PLUS_JAKARTA_SANS: FontLine = { ascent: 1.122, descent: 0.378 };
const JETBRAINS_MONO: FontLine = { ascent: 1.02, descent: 0.3 };

export const FONT_LINES: Record<FontName, FontLine> = {
  "PlusJakartaSans-Medium": PLUS_JAKARTA_SANS,
  "PlusJakartaSans-SemiBold": PLUS_JAKARTA_SANS,
  "PlusJakartaSans-Bold": PLUS_JAKARTA_SANS,
  "PlusJakartaSans-ExtraBold": PLUS_JAKARTA_SANS,
  "JetBrainsMono-Regular": JETBRAINS_MONO,
  "JetBrainsMono-Medium": JETBRAINS_MONO,
  "JetBrainsMono-Bold": JETBRAINS_MONO,
  "FontAwesome6Free-Solid": { ascent: 459 / 512, descent: 75 / 512 },
  "FontAwesome6Free-Regular": { ascent: 456 / 512, descent: 72 / 512 },
  "FontAwesome6Brands-Regular": { ascent: 460 / 512, descent: 75 / 512 }
};

/** React Native's size of a text without `fontSize`. */
const DEFAULT_FONT_SIZE = 14;

type LineBoxOptions = {
  /**
   * The system's text size multiplier as React Native applies it to this text: to `fontSize` and
   * `lineHeight`, never to margins nor paddings.
   */
  scale: number;
  /** The text stays on one line: its baseline is then the one Yoga aligns (baseline rows). */
  singleLine: boolean;
};

/**
 * What iOS needs to draw a text whose `lineHeight` is shorter than its font's line as the web and
 * Android draw it: whole, its lines centred on theirs (CSS half-leading). Undefined when nothing
 * is needed, or when the style cannot be adjusted (no `lineHeight`, a font of no known line, a
 * margin, padding or height that is no number).
 *
 * iOS sets such a line from its bottom: the whole descent below the baseline, and only what is
 * left above it (React Native centres a line only when it is taller than the font's,
 * RCTAttributedTextUtils.mm). Each line then sits higher than on the web by half the difference,
 * `d`, and what rises above the first line is cut off by the text's view: the top of digits, of
 * capitals, of accents (an "É" rises to 1 em, a line of 1.15 em leaves 0.77 above the baseline).
 *
 * The text's view therefore reaches `d` above and below the box laid out, by negative margins, so
 * that the box stays where and as tall as on the web and nothing drawn leaves the view:
 * - on one line, the view holds the font's whole line, its baseline where the web puts it;
 * - on several lines, the `lineHeight` asked for, and a top padding of `2d` brings every line down
 *   by `d`. Yoga reads a text's baseline without its padding: such a text is not for baseline rows.
 *
 * A fixed height grows by `2d` with the view. A text painted (background, border) shows `d` more
 * colour above and below.
 */
export function lineBox(
  style: TextStyle,
  { scale, singleLine }: LineBoxOptions
): TextStyle | undefined {
  const { fontFamily, lineHeight } = style;
  if (typeof lineHeight !== "number" || fontFamily === undefined) return undefined;
  const line = (FONT_LINES as Partial<Record<string, FontLine>>)[fontFamily];
  if (line === undefined) return undefined;
  const fontSize = style.fontSize ?? DEFAULT_FONT_SIZE;
  const fontLine = fontSize * (line.ascent + line.descent);
  // The difference, in points as drawn (margins and paddings are not scaled).
  const d = ((fontLine - lineHeight) * scale) / 2;
  if (d <= 0) return undefined;

  // The logical edges (marginBlock…) would compete with the physical ones set here.
  if (LOGICAL_EDGES.some((key) => style[key] !== undefined)) return undefined;
  const marginTop = edge(style, "marginTop", "marginVertical", "margin");
  const marginBottom = edge(style, "marginBottom", "marginVertical", "margin");
  const paddingTop = edge(style, "paddingTop", "paddingVertical", "padding");
  if (marginTop === null || marginBottom === null || paddingTop === null) return undefined;
  const heights: Partial<Record<(typeof HEIGHTS)[number], number>> = {};
  for (const key of HEIGHTS) {
    const value = style[key];
    if (value === undefined) continue;
    if (typeof value !== "number") return undefined;
    heights[key] = value + 2 * d;
  }

  return {
    ...heights,
    marginTop: marginTop - d,
    marginBottom: marginBottom - d,
    // The font's line in the style's points: React Native scales it as it scales the font.
    ...(singleLine ? { lineHeight: fontLine } : { paddingTop: paddingTop + 2 * d })
  };
}

const HEIGHTS = ["height", "minHeight", "maxHeight"] as const;

const LOGICAL_EDGES = [
  "marginBlock",
  "marginBlockStart",
  "marginBlockEnd",
  "paddingBlock",
  "paddingBlockStart",
  "paddingBlockEnd"
] as const;

type EdgeKey =
  | "marginTop"
  | "marginBottom"
  | "marginVertical"
  | "margin"
  | "paddingTop"
  | "paddingVertical"
  | "padding";

/** An edge's value as Yoga resolves it (the most specific key set), 0 unset, null if no number. */
function edge(style: TextStyle, ...keys: EdgeKey[]): number | null {
  for (const key of keys) {
    const value = style[key];
    if (value === undefined) continue;
    return typeof value === "number" ? value : null;
  }
  return 0;
}
