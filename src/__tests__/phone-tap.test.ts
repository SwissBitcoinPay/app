import { Platform } from "react-native";

import { clearLog, readLog } from "@/lib/log/log";
import { readCard } from "@/lib/nfc/boltcard";
import { offerInvoice, onInvoiceRead, phoneTapSupported, stopOffer } from "@/lib/nfc/phone-tap";

import {
  InvoiceTag,
  failOffers,
  installInvoiceTag,
  invoiceTagCalls,
  readInvoiceTag,
  refusePreference,
  supportInvoiceTag
} from "../../jest/invoice-tag";
import type * as NfcFake from "../../jest/nfc-manager";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));
const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");

const os = Platform.OS;
const events = () => readLog().entries.map(({ event }) => event);

beforeEach(async () => {
  Platform.OS = "android";
  supportInvoiceTag();
  nfc.resetNfcManager();
  clearLog();
});

afterEach(async () => {
  Platform.OS = "android";
  installInvoiceTag();
  failOffers(null);
  await stopOffer();
  Platform.OS = os;
  jest.restoreAllMocks();
});

describe("whether the phone can be a tag", () => {
  it("is what the module says, on Android alone", () => {
    expect(phoneTapSupported()).toBe(true);
    for (const other of ["ios", "web"] as const) {
      Platform.OS = other;
      expect(phoneTapSupported()).toBe(false);
    }
  });

  it("is no in a build without the module, which offers nothing", async () => {
    delete (globalThis.expo.modules as Record<string, unknown>).InvoiceTag;
    expect(phoneTapSupported()).toBe(false);
    await expect(offerInvoice("lightning:a")).rejects.toThrow("not in this build");
    await stopOffer();
    onInvoiceRead(() => undefined)();
  });
});

describe("an invoice offered", () => {
  it("waits for the end of the card reading under way", async () => {
    nfc.waitForCard();
    const reading = readCard({ alertMessage: "" }).lnurl.catch(() => "cancelled");
    await new Promise(process.nextTick);
    expect(nfc.awaitingCard()).toBe(true);
    const offered = jest.fn(InvoiceTag.offer);
    installWith({ offer: async (...files) => (expectFree(), offered(...files)) });
    expect(await offerInvoice("lightning:a")).toBe(true);
    expect(await reading).toBe("cancelled");
    expect(invoiceTagCalls()).toEqual(["offer lightning:a"]);
  });

  it("gives way to the last call, the native calls one after the other", async () => {
    const outcomes = [offerInvoice("lightning:a"), stopOffer(), offerInvoice("lightning:b")];
    expect(await Promise.all(outcomes)).toEqual([false, undefined, true]);
    // The first was never offered: nothing to stop.
    expect(invoiceTagCalls()).toEqual(["offer lightning:b"]);
    await offerInvoice("lightning:c");
    await Promise.all([stopOffer(), stopOffer()]);
    expect(invoiceTagCalls()).toEqual(["offer lightning:b", "offer lightning:c", "stop"]);
  });

  it("rejects when it cannot be offered, and the next one may be", async () => {
    failOffers(new Error("NFC is off"));
    await expect(offerInvoice("lightning:a")).rejects.toThrow("NFC is off");
    await expect(offerInvoice("not a URI")).rejects.toThrow("printable ASCII");
    failOffers(null);
    expect(await offerInvoice("lightning:b")).toBe(true);
  });

  it("is offered though Android puts another app first, said in the journal", async () => {
    refusePreference();
    expect(await offerInvoice("lightning:a")).toBe(true);
    expect(events()).toEqual(["Android did not put the invoice's tag first"]);
  });

  it("tells each reading until no longer listened to", () => {
    const listener = jest.fn();
    const stop = onInvoiceRead(listener);
    readInvoiceTag();
    readInvoiceTag();
    stop();
    readInvoiceTag();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});

it("never rejects when it stops, says so in the journal without the invoice, and stops again", async () => {
  await offerInvoice("lightning:lnbc1secret");
  const stop = jest.fn().mockRejectedValueOnce(new Error("No activity")).mockResolvedValue(null);
  installWith({ stop });
  await stopOffer();
  expect(events()).toEqual(["Stopping the invoice's tag failed"]);
  expect(JSON.stringify(readLog())).not.toContain("lnbc1secret");
  await stopOffer();
  await stopOffer();
  expect(stop).toHaveBeenCalledTimes(2);
});

function installWith(functions: Partial<typeof InvoiceTag>): void {
  globalThis.expo.modules.InvoiceTag = { ...InvoiceTag, ...functions };
}

/** This phone reads no card any more. */
function expectFree(): void {
  expect([nfc.awaitingCard(), nfc.requestActive()]).toEqual([false, false]);
}
