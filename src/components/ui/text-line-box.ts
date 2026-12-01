import type { StyleProp, TextStyle } from "react-native";

export type LineBoxProps = {
  style?: StyleProp<TextStyle>;
  allowFontScaling?: boolean;
  maxFontSizeMultiplier?: number | null;
  numberOfLines?: number;
  /** See Text's `singleLine`. */
  singleLine?: boolean;
};

/**
 * The web and Android centre a line shorter than its font's (CSS half-leading; Android's
 * CustomLineHeightSpan): the style as it is. iOS: text-line-box.ios.ts.
 */
export function useLineBox(_props: LineBoxProps, _nested: boolean): TextStyle | undefined {
  return undefined;
}
