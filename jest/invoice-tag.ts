/**
 * Fake of the app's InvoiceTag module for Jest (modules/invoice-tag, Android 15 and later): what it
 * was asked, in order (`invoiceTagCalls`: "offer <the URI of its NDEF file>", "stop"), a phone that
 * has it only once a test says so (`supportInvoiceTag`), an offer that fails (`failOffers`) or that
 * Android does not put first (`refusePreference`), and a phone reading it (`readInvoiceTag`).
 */
let supported = false;
let failure: Error | null = null;
let preferred = true;
let calls: string[] = [];
let listeners = new Set<() => void>();

/** The URI of an NDEF file of one URI record without prefix (src/lib/nfc/invoice-tag.ts). */
function uriOf(ndef: Uint8Array): string {
  return String.fromCharCode(...ndef.subarray(2 + (ndef[2] & 0x10 ? 5 : 8)));
}

export const InvoiceTag = {
  isSupported: (): boolean => supported,
  offer: async (cc: Uint8Array, ndef: Uint8Array): Promise<{ preferred: boolean }> => {
    if (!(cc instanceof Uint8Array) || cc.length !== 15) throw new Error("Not a tag's files");
    calls.push(`offer ${uriOf(ndef)}`);
    if (failure) throw failure;
    return { preferred };
  },
  stop: async (): Promise<void> => {
    calls.push("stop");
  },
  addListener: (_event: "onRead", listener: () => void) => {
    listeners.add(listener);
    return { remove: () => void listeners.delete(listener) };
  }
};

export function supportInvoiceTag(): void {
  supported = true;
}

export function failOffers(error: Error | null): void {
  failure = error;
}

export function refusePreference(): void {
  preferred = false;
}

/** What the module was asked since the test started, in order. */
export function invoiceTagCalls(): string[] {
  return [...calls];
}

/** A phone held to this one reads the tag to its end. */
export function readInvoiceTag(): void {
  for (const listener of [...listeners]) listener();
}

export function resetInvoiceTag(): void {
  supported = false;
  failure = null;
  preferred = true;
  calls = [];
  listeners = new Set();
}

/** Registers the module, as `requireOptionalNativeModule` finds a native one. */
export function installInvoiceTag(): void {
  globalThis.expo.modules.InvoiceTag = InvoiceTag;
}
