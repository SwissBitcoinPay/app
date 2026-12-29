import "@/i18n";

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import { BoltCardReader } from "@/features/terminal/BoltCardReader";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import type { Invoice } from "@/lib/lightning/lnurl";
import { readLog, resetLog } from "@/lib/log/log";

import { makeInvoice, preimagePair } from "../../jest/lightning";

// The web's reader, over a fake Web NFC.
jest.mock("../lib/nfc/boltcard", () => jest.requireActual("../lib/nfc/boltcard.web"));

type Reader = {
  onreading: (event: { message: { records: { recordType: string; data: DataView }[] } }) => void;
};
/** What each scan does, in turn. */
let scans: ((reader: Reader) => Promise<void>)[] = [];
const scanned = jest.fn();

const CARD = "lnurlw://relay.sattle.me/w?p=00112233445566778899AABBCCDDEEFF&c=0011223344556677";
const pr = makeInvoice({ amountMsat: 12_000_000n, paymentHash: preimagePair(9).paymentHash });
const INVOICE: Invoice = { pr, decoded: decodeBolt11(pr)!, verifyUrl: "https://breez.tips/v" };

const refusedWith = (name: string) => () => Promise.reject(new DOMException("", name));
/** A card presented, whose only record is `url`; no record without one. */
const presents = (url?: string) => async (reader: Reader) => {
  const data = new DataView(new TextEncoder().encode(url ?? "").buffer);
  reader.onreading({ message: { records: url ? [{ recordType: "url", data }] : [] } });
};

beforeEach(() => {
  resetLog();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  (globalThis as { NDEFReader?: unknown }).NDEFReader = class {
    scan() {
      scanned();
      return scans.shift()!(this as unknown as Reader);
    }
  };
});
afterEach(() => {
  delete (globalThis as { NDEFReader?: unknown }).NDEFReader;
  jest.restoreAllMocks();
});

const events = () => readLog().entries.map(({ level, event }) => [level, event]);

async function renderReader() {
  const onRefusal = jest.fn();
  const onStartFailure = jest.fn();
  await render(
    <BoltCardReader invoice={INVOICE} onRefusal={onRefusal} onStartFailure={onStartFailure} />
  );
  return { onRefusal, onStartFailure, press: async () => fireEvent.press(await button()) };
}
const button = () => screen.findByTestId("boltcard");

describe("a BoltCard reading that does not start on the web", () => {
  it.each([
    ["refused", "NotAllowedError", "info", "NFC access refused by the browser"],
    ["off", "NotReadableError", "info", "NFC turned off on the device"],
    ["unavailable", "NotSupportedError", "warning", "BoltCard reading did not start"]
  ])("says why (%s), never as a card's refusal nor a failed payment", async (why, name, ...log) => {
    scans = [refusedWith(name)];
    const { onRefusal, onStartFailure, press } = await renderReader();
    await press();
    await waitFor(() => expect(onStartFailure).toHaveBeenLastCalledWith(why));
    expect(onRefusal.mock.calls).toEqual([[null]]);
    expect(events()).toEqual([log]);
    // The button stays, to try again.
    expect(await button()).toBeEnabled();
  });

  it("scans again on another press, and a card read then pays", async () => {
    const callbacks: string[] = [];
    jest.mocked(globalThis.fetch).mockImplementation(async (input) => {
      const url = new URL(String(input));
      if (url.pathname !== "/w") callbacks.push(url.pathname);
      const body =
        url.pathname === "/w"
          ? {
              tag: "withdrawRequest",
              callback: "https://relay.sattle.me/cb/0123456789abcdef0123456789abcdef",
              k1: "a".repeat(64),
              minWithdrawable: 1000,
              maxWithdrawable: 100_000_000
            }
          : { status: "OK" };
      return { ok: true, status: 200, json: async () => body } as Response;
    });
    scans = [refusedWith("NotAllowedError"), presents(CARD)];
    const { onStartFailure, press } = await renderReader();
    await press();
    await waitFor(() => expect(onStartFailure).toHaveBeenLastCalledWith("refused"));
    await press();
    expect(onStartFailure).toHaveBeenLastCalledWith(null);
    expect(await screen.findByText(/Card payment sent/)).toBeTruthy();
    expect(scanned).toHaveBeenCalledTimes(2);
    expect(callbacks).toHaveLength(1);
  });

  it("still says a card presented was not read", async () => {
    scans = [presents()];
    const { onRefusal, onStartFailure, press } = await renderReader();
    await press();
    await waitFor(() =>
      expect(onRefusal).toHaveBeenLastCalledWith(
        expect.objectContaining({ title: "Card not read" })
      )
    );
    expect(onStartFailure.mock.calls).toEqual([[null]]);
    expect(events()).toEqual([["warning", "BoltCard payment failed"]]);
  });
});
