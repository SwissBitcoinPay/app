import { useSyncExternalStore } from "react";

import { logFailure } from "@/lib/log/log";
import type { DeviceRefusal } from "@/lib/tap-to-pay/store-format";
import {
  clearBankCardRefusal,
  loadBankCardRefusal,
  saveBankCardRefusal
} from "@/lib/tap-to-pay/store";

/*
 * Stripe's refusal of this phone for good (isDeviceRefusal), remembered on the device from the
 * reader's failure until a reader is ready (TapToPayHost.tsx): Android's charge screen hides its
 * bank card button from its first frame, before Stripe answers again and without a network. The
 * settings show the reader's own state instead (useDeviceRefusal, reader-state.ts).
 */

/** The refusal remembered, null without one; undefined until read. */
let refusal: DeviceRefusal | null | undefined = undefined;
/** Each read, and each reset, counts: a read started before a reset never applies after it. */
let generation = 0;
let reading = false;
/** The writes one after the other: the last one stands. */
let writing: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

function set(next: DeviceRefusal | null | undefined): void {
  refusal = next;
  for (const listener of listeners) listener();
}

function startRead(): void {
  if (reading) return;
  reading = true;
  const started = generation;
  void loadBankCardRefusal().then((saved) => {
    if (started !== generation) return;
    reading = false;
    // What the reader told meanwhile stands over the record read before it.
    if (refusal === undefined) set(saved);
  });
}

function write(change: () => Promise<void>): void {
  writing = writing.then(change).catch((error: unknown) => {
    logFailure("Keeping Stripe's refusal of this phone failed", error);
  });
}

/** Stripe refuses this phone for good. */
export function rememberDeviceRefusal(reason: DeviceRefusal): void {
  if (refusal === reason) return;
  set(reason);
  write(() => saveBankCardRefusal(reason));
}

/** Stripe takes this phone: its reader is ready. */
export function forgetDeviceRefusal(): void {
  if (refusal === null) return;
  set(null);
  write(clearBankCardRefusal);
}

function follow(listener: () => void): () => void {
  listeners.add(listener);
  if (refusal === undefined) startRead();
  return () => {
    listeners.delete(listener);
  };
}

const now = () => refusal;

/** The refusal remembered: undefined while it is read, null without one. */
export function useRememberedRefusal(): DeviceRefusal | null | undefined {
  return useSyncExternalStore(follow, now, now);
}

/** Forgets what was read ("Log out", device-wipe.ts, once its key is removed): read again then. */
export function resetDeviceRefusal(): void {
  generation += 1;
  reading = false;
  set(undefined);
  if (listeners.size > 0) startRead();
}
