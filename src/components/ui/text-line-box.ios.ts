import { useSyncExternalStore } from "react";
import { Dimensions, StyleSheet, type TextStyle } from "react-native";

import { lineBox } from "@/theme";

import type { LineBoxProps } from "./text-line-box";

const listeners = new Set<() => void>();
let subscription: { remove(): void } | null = null;

/**
 * The window's text size, shared by every text: one Dimensions listener for all of them, and a
 * text renders again when the text size changes, not when the window turns or is resized.
 */
const fontScaleStore = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    subscription ??= Dimensions.addEventListener("change", () => {
      for (const notify of listeners) notify();
    });
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) {
        subscription?.remove();
        subscription = null;
      }
    };
  },
  get: () => Dimensions.get("window").fontScale
};

/**
 * iOS: what the text's style needs for a line shorter than its font's (lineBox), at the system's
 * text size. React Native scales a text's font and line by the multiplier the window's `fontScale`
 * reports, capped by `maxFontSizeMultiplier` from 1 up, and not at all without `allowFontScaling`
 * (RCTEffectiveFontSizeMultiplierFromTextAttributes). A text within another is part of its
 * paragraph: its box is its outer text's.
 */
export function useLineBox(
  { style, allowFontScaling, maxFontSizeMultiplier, numberOfLines, singleLine }: LineBoxProps,
  nested: boolean
): TextStyle | undefined {
  const fontScale = useSyncExternalStore(fontScaleStore.subscribe, fontScaleStore.get);
  if (nested) return undefined;
  let scale = 1;
  if (allowFontScaling !== false) {
    scale =
      typeof maxFontSizeMultiplier === "number" && maxFontSizeMultiplier >= 1
        ? Math.min(maxFontSizeMultiplier, fontScale)
        : fontScale;
  }
  return lineBox(StyleSheet.flatten(style) ?? {}, {
    scale,
    singleLine: singleLine === true || numberOfLines === 1
  });
}
