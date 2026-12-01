import { StyleSheet, type TextStyle } from "react-native";

import { FONT_LINES } from "@/theme";

type Node = { props: { style?: unknown } };

function styleOf(node: Node): TextStyle {
  return (StyleSheet.flatten(node.props.style as TextStyle) ?? {}) as TextStyle;
}

function fontLine(style: TextStyle): number {
  const line = FONT_LINES[style.fontFamily as keyof typeof FONT_LINES];
  return (style.fontSize ?? 14) * (line.ascent + line.descent);
}

/**
 * A text drawn on iOS (Jest's platform) on its font's whole line, by Text's one-line box (lineBox):
 * no padding, which Yoga's baseline would ignore. For the tight texts of baseline rows.
 */
export function expectOneLineBox(node: Node) {
  const style = styleOf(node);
  expect(style.lineHeight).toBeCloseTo(fontLine(style), 6);
  expect(style.paddingTop).toBeUndefined();
  expect(style.marginTop).toBeLessThan(0);
  expect(style.marginBottom).toBeLessThan(0);
}

/** A tight text that may wrap, drawn on iOS by Text's padded box (lineBox). */
export function expectWrappingLineBox(node: Node) {
  const style = styleOf(node);
  expect(style.lineHeight).toBeLessThan(fontLine(style));
  expect(style.paddingTop).toBeGreaterThan(0);
  expect(style.marginBottom).toBeLessThan(0);
}
