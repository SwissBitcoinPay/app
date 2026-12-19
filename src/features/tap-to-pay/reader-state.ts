import { useState, useSyncExternalStore } from "react";

import {
  isDeviceRefusal,
  readerState,
  watchReader,
  type BankCardFailure,
  type ReaderState
} from "@/lib/tap-to-pay/terminal";

/** The Tap to Pay reader's state (src/lib/tap-to-pay/terminal.ts), followed. */
export function useReaderState(): ReaderState {
  return useSyncExternalStore(watchReader, readerState, readerState);
}

/**
 * Why Stripe refuses this phone for good (isDeviceRefusal), or null. Kept while the reader is
 * prepared again (at each return to the foreground, TapToPayHost) until Stripe answers: the refusal
 * does not leave and come back each time.
 */
export function useDeviceRefusal(): BankCardFailure | null {
  const reader = useReaderState();
  const [refusal, setRefusal] = useState<BankCardFailure | null>(null);
  const next =
    reader.status === "preparing"
      ? refusal
      : reader.status === "failed" && isDeviceRefusal(reader.reason)
        ? reader.reason
        : null;
  if (next !== refusal) setRefusal(next);
  return next;
}
