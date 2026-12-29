/**
 * The invoice offered to the payer's phone held to this one (src/lib/nfc/phone-tap.ts) in the store
 * screenshots' web build only (./metro.config.js swaps it in): the app's own module, but on a page
 * that sets PHONE_TAP to true before the app loads. A browser is never an NFC tag; such a page shows
 * "Contactless Lightning" as an Android phone that can be one (its BoltCard reading: ./boltcard.ts),
 * and any invoice is offered at once. No phone is ever held to the page: none reads it.
 * Without that ask, the app's own answer: not on the web.
 */
import { stopCardReading } from "../../src/lib/nfc/boltcard";
import * as App from "../../src/lib/nfc/phone-tap";

/** Where a page asks for a phone that can offer an invoice. */
export const PHONE_TAP = "__sattleStoreScreenshotsPhoneTap";

const asked = () => (globalThis as Record<string, unknown>)[PHONE_TAP] === true;

export const phoneTapSupported: typeof App.phoneTapSupported = () =>
  asked() || App.phoneTapSupported();

export const offerInvoice: typeof App.offerInvoice = async (uri) => {
  if (!asked()) return App.offerInvoice(uri);
  await stopCardReading();
  return true;
};

export const stopOffer: typeof App.stopOffer = async () => {
  if (!asked()) await App.stopOffer();
};

export const onInvoiceRead: typeof App.onInvoiceRead = (listener) =>
  asked() ? () => undefined : App.onInvoiceRead(listener);
