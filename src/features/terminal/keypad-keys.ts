import { Platform } from "react-native";

import type { KeypadKey } from "@/lib/terminal/amount";

const KEYBOARD_KEYS: Record<string, KeypadKey> = {
  "0": "0",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
  "6": "6",
  "7": "7",
  "8": "8",
  "9": "9",
  Backspace: "del",
  Delete: "del"
};

/**
 * Desktop and web keyboards on a keypad: digits, delete, Enter. Returns what stops listening, for
 * the effect of the screen that shows the keypad; does nothing in the apps.
 */
export function listenToKeypadKeys({
  onKey,
  onEnter
}: {
  onKey: (key: KeypadKey) => void;
  onEnter: () => void;
}): (() => void) | undefined {
  if (Platform.OS !== "web" || typeof document === "undefined") return undefined;
  const onKeyDown = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement | null;
    if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === "Enter") {
      // A focused button (a key, "Charge", the note) acts on Enter itself: charging as well
      // would push a second invoice, or charge instead of the key.
      if (target?.closest?.('button, a, [role="button"], [role="link"]')) return;
      event.preventDefault();
      onEnter();
      return;
    }
    const key = KEYBOARD_KEYS[event.key];
    if (key) {
      event.preventDefault();
      onKey(key);
    }
  };
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}
