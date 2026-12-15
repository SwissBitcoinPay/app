import { useSyncExternalStore } from "react";

import { readerState, watchReader, type ReaderState } from "@/lib/tap-to-pay/terminal";

/** The Tap to Pay reader's state (src/lib/tap-to-pay/terminal.ts), followed. */
export function useReaderState(): ReaderState {
  return useSyncExternalStore(watchReader, readerState, readerState);
}
