import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { logFailure } from "@/lib/log/log";

import { stopCardReading } from "./boltcard";
import { invoiceTag } from "./invoice-tag";

/*
 * The invoice offered to the payer's phone held to this one (modules/invoice-tag, Android 15 and
 * later): this phone answers as an NFC tag that holds the invoice, and reads no card meanwhile.
 */

type InvoiceTagModule = {
  isSupported(): boolean;
  /** `preferred`: whether Android sends readers to this app before another one that is a tag. */
  offer(cc: Uint8Array, ndef: Uint8Array): Promise<{ preferred: boolean }>;
  stop(): Promise<void>;
  addListener(event: "onRead", listener: () => void): { remove(): void };
};

// Absent from iOS, the web, and a binary built before the module.
function native(): InvoiceTagModule | null {
  return Platform.OS === "android"
    ? requireOptionalNativeModule<InvoiceTagModule>("InvoiceTag")
    : null;
}

/** Whether this phone can offer an invoice as a tag (NFC may still be off: getCardReading). */
export function phoneTapSupported(): boolean {
  try {
    return native()?.isSupported() ?? false;
  } catch (error) {
    logFailure("Asking whether the phone can be a tag failed", error);
    return false;
  }
}

/** The calls, one after the other; the last one asked is the state wanted. */
let queue: Promise<void> = Promise.resolve();
let lastCall = 0;
/** Whether the module may be offering an invoice: nothing to stop otherwise. */
let offering = false;

function inTurn<T>(run: (current: () => boolean) => Promise<T>): Promise<T> {
  const call = ++lastCall;
  const done = queue.then(() => run(() => call === lastCall));
  queue = done.then(
    () => undefined,
    () => undefined
  );
  return done;
}

/**
 * Offers `uri` to the phone held to this one, in place of any before, once the point of sale's own
 * reading ended (stopCardReading). Resolves true once it is offered, false when another call came
 * since; rejects when it cannot be offered.
 */
export function offerInvoice(uri: string): Promise<boolean> {
  return inTurn(async (current) => {
    const module = native();
    if (!module) throw new Error("The invoice's tag is not in this build");
    const { cc, ndef } = invoiceTag(uri);
    if (current()) await stopCardReading();
    if (!current()) return false;
    offering = true;
    const { preferred } = await module.offer(cc, ndef);
    if (!preferred) logFailure("Android did not put the invoice's tag first");
    return current();
  });
}

/** Offers nothing any more: this phone reads cards again. Never rejects. */
export function stopOffer(): Promise<void> {
  return inTurn(async () => {
    if (!offering) return;
    try {
      await native()?.stop();
      offering = false;
    } catch (error) {
      logFailure("Stopping the invoice's tag failed", error);
    }
  });
}

/** Tells each time a phone has read the invoice offered; returns how to stop listening. */
export function onInvoiceRead(listener: () => void): () => void {
  const subscription = native()?.addListener("onRead", listener);
  return () => subscription?.remove();
}
