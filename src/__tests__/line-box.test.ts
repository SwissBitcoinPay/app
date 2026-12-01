import type { TextStyle } from "react-native";

import { FONT_LINES, lineBox, type FontLine } from "@/theme";

/** An edge as Yoga resolves it: the most specific key set, else 0. */
function edge(style: TextStyle, ...keys: (keyof TextStyle)[]): number {
  for (const key of keys) {
    const value = style[key];
    if (value !== undefined) return value as number;
  }
  return 0;
}

type Drawn = {
  /** Each line's baseline, from the top of the box the web lays out (points). */
  baselines: number[];
  /** The text view's top and bottom, from the same top. */
  viewTop: number;
  viewBottom: number;
  /** The room the text takes in its parent, margins included. */
  outer: number;
};

/**
 * How iOS draws `lines` lines of a style at a text size `scale`: a line shorter than the font's
 * keeps its descent and loses the rest at the top, a taller one is centred
 * (RCTAttributedTextUtils.mm). Positions from the top of the web's box (the style without lineBox).
 */
function ios(style: TextStyle, font: FontLine, scale: number, lines: number): Drawn {
  const box = lineBox(style, { scale, singleLine: lines === 1 }) ?? {};
  const final: TextStyle = { ...style, ...box };
  const fontSize = (style.fontSize ?? 14) * scale;
  const fontLine = fontSize * (font.ascent + font.descent);
  const line = (final.lineHeight as number) * scale;
  const inLine =
    line < fontLine
      ? line - fontSize * font.descent
      : (line - fontLine) / 2 + fontSize * font.ascent;
  const viewTop =
    edge(final, "marginTop", "marginVertical", "margin") -
    edge(style, "marginTop", "marginVertical", "margin");
  const contentTop = viewTop + edge(final, "paddingTop", "paddingVertical", "padding");
  const height =
    (final.height as number | undefined) ??
    edge(final, "paddingTop", "paddingVertical", "padding") +
      lines * line +
      edge(final, "paddingBottom", "paddingVertical", "padding");
  return {
    baselines: Array.from({ length: lines }, (_, i) => contentTop + i * line + inLine),
    viewTop,
    viewBottom: viewTop + height,
    outer:
      edge(final, "marginTop", "marginVertical", "margin") +
      height +
      edge(final, "marginBottom", "marginVertical", "margin")
  };
}

/** How the web draws them: each line centred on its line box (half-leading), nothing cut. */
function web(style: TextStyle, font: FontLine, scale: number, lines: number): Drawn {
  const fontSize = (style.fontSize ?? 14) * scale;
  const fontLine = fontSize * (font.ascent + font.descent);
  const line = (style.lineHeight as number) * scale;
  const top = edge(style, "paddingTop", "paddingVertical", "padding");
  const height =
    (style.height as number | undefined) ??
    top + lines * line + edge(style, "paddingBottom", "paddingVertical", "padding");
  return {
    baselines: Array.from(
      { length: lines },
      (_, i) => top + i * line + (line - fontLine) / 2 + fontSize * font.ascent
    ),
    viewTop: 0,
    viewBottom: height,
    outer:
      edge(style, "marginTop", "marginVertical", "margin") +
      height +
      edge(style, "marginBottom", "marginVertical", "margin")
  };
}

const SANS = FONT_LINES["PlusJakartaSans-Bold"];
const MONO = FONT_LINES["JetBrainsMono-Medium"];

const CASES: {
  name: string;
  font: FontLine;
  style: TextStyle;
  maxLines?: number;
  maxScale?: number;
}[] = [
  {
    name: "the keypad's amount",
    font: SANS,
    style: { fontFamily: "PlusJakartaSans-Bold", fontSize: 76, lineHeight: 76 * 1.08 }
  },
  {
    name: "a split's share",
    font: SANS,
    style: { fontFamily: "PlusJakartaSans-ExtraBold", fontSize: 44, lineHeight: 40 }
  },
  {
    name: "a title",
    font: SANS,
    style: {
      fontFamily: "PlusJakartaSans-ExtraBold",
      fontSize: 26,
      lineHeight: 26 * 1.15,
      marginTop: 12
    }
  },
  {
    name: "a caption with vertical margins",
    font: SANS,
    style: {
      fontFamily: "PlusJakartaSans-Medium",
      fontSize: 12.5,
      lineHeight: 15,
      marginVertical: 4,
      paddingVertical: 2
    }
  },
  {
    name: "a badge of fixed height",
    font: SANS,
    style: {
      fontFamily: "PlusJakartaSans-Bold",
      fontSize: 14,
      lineHeight: 17,
      height: 17,
      margin: 3
    },
    maxLines: 1,
    // Its height is fixed in points: at a larger text size, its text overflows it on the web too.
    maxScale: 1
  },
  {
    name: "a mono figure",
    font: MONO,
    style: { fontFamily: "JetBrainsMono-Medium", fontSize: 44, lineHeight: 56 }
  }
];

describe("lineBox", () => {
  const DRAWS = CASES.flatMap(({ name, font, style, maxLines = 3, maxScale = 2 }) =>
    [
      [1, 1],
      [1, 3],
      [1.4, 1],
      [1.4, 3],
      [0.8, 2]
    ]
      .filter(([scale, lines]) => lines <= maxLines && scale <= maxScale)
      .map(([scale, lines]) => ({ name, font, style, scale, lines }))
  );

  it.each(DRAWS)(
    "$name at a text size of $scale, on $lines line(s): as on the web, nothing cut",
    ({ font, style, scale, lines }) => {
      const drawn = ios(style, font, scale, lines);
      const expected = web(style, font, scale, lines);
      drawn.baselines.forEach((baseline, i) =>
        expect(baseline).toBeCloseTo(expected.baselines[i], 6)
      );
      expect(drawn.outer).toBeCloseTo(expected.outer, 6);
      const fontSize = (style.fontSize ?? 14) * scale;
      // The tallest and deepest glyphs of the font's line (an "É", a "g") inside the text's view.
      expect(drawn.baselines[0] - fontSize * font.ascent).toBeGreaterThanOrEqual(
        drawn.viewTop - 1e-6
      );
      expect(drawn.baselines[lines - 1] + fontSize * font.descent).toBeLessThanOrEqual(
        drawn.viewBottom + 1e-6
      );
    }
  );

  it("would be needed: without it, iOS cuts the top of a capital É and sets the line high", () => {
    const style: TextStyle = {
      fontFamily: "PlusJakartaSans-ExtraBold",
      fontSize: 26,
      lineHeight: 26 * 1.15
    };
    const line = style.lineHeight as number;
    const baseline = line - 26 * SANS.descent;
    // "É" rises to 1.019 em in ExtraBold (the font's file).
    expect(baseline - 26 * 1.019).toBeLessThan(0);
    expect(baseline).toBeLessThan(web(style, SANS, 1, 1).baselines[0]);
  });

  it("changes nothing for a line at least as tall as the font's", () => {
    expect(
      lineBox(
        { fontFamily: "PlusJakartaSans-Medium", fontSize: 14, lineHeight: 21 },
        { scale: 1, singleLine: false }
      )
    ).toBeUndefined();
    expect(
      lineBox(
        { fontFamily: "JetBrainsMono-Regular", fontSize: 14, lineHeight: 20 },
        { scale: 2, singleLine: true }
      )
    ).toBeUndefined();
  });

  it("leaves alone what it cannot place", () => {
    const tight = { fontSize: 20, lineHeight: 20 };
    const options = { scale: 1, singleLine: false };
    // No lineHeight, an unknown font (the system's), no font at all.
    expect(lineBox({ fontFamily: "PlusJakartaSans-Bold", fontSize: 20 }, options)).toBeUndefined();
    expect(lineBox({ ...tight, fontFamily: "Menlo" }, options)).toBeUndefined();
    expect(lineBox(tight, options)).toBeUndefined();
    // Edges and heights that are no number, logical edges.
    const sans = { ...tight, fontFamily: "PlusJakartaSans-Bold" };
    expect(lineBox(sans, options)).toBeDefined();
    expect(lineBox({ ...sans, marginTop: "auto" }, options)).toBeUndefined();
    expect(lineBox({ ...sans, margin: "5%" }, options)).toBeUndefined();
    expect(lineBox({ ...sans, paddingVertical: "10%" }, options)).toBeUndefined();
    expect(lineBox({ ...sans, height: "100%" }, options)).toBeUndefined();
    expect(lineBox({ ...sans, marginBlockStart: 4 }, options)).toBeUndefined();
  });

  it("keeps a baseline row aligned on one line: no padding, which Yoga's baseline ignores", () => {
    const box = lineBox(
      { fontFamily: "PlusJakartaSans-Bold", fontSize: 76, lineHeight: 82 },
      { scale: 1, singleLine: true }
    );
    expect(box).toEqual({ marginTop: -16, marginBottom: -16, lineHeight: 114 });
  });
});
