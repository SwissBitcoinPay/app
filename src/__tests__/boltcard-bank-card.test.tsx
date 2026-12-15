import "@/i18n";

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Platform, Pressable } from "react-native";

import { BoltCardReader } from "@/features/terminal/BoltCardReader";
import { requestInvoice, type Invoice, type PayRequest } from "@/lib/lightning/lnurl";
import { clearLog, readLog } from "@/lib/log/log";
import { isBankCardDetected } from "@/lib/nfc/bank-card";
import { isReadCancelled, readCard, stopCardReading } from "@/lib/nfc/boltcard";

import { makeInvoice, metadataHash, preimagePair } from "../../jest/lightning";
import type * as NfcFake from "../../jest/nfc-manager";
import { FakeBankCard, FakeBoltCardTag, SELECT_PPSE } from "../../jest/nfc-tags";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));

const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");

const LNURL = "lnurlw://relay.sattle.me/w?p=00112233445566778899AABBCCDDEEFF&c=0011223344556677";
const METADATA = JSON.stringify([
  ["text/plain", "Lakeside Bakery + Coffee"],
  ["text/identifier", "sattleme02c6047f94@breez.tips"]
]);
const RETRY_DELAY_MS = 2500;
const REFUSED = "BoltCard payment failed";

/** The point of sale's invoice, as requestInvoice gives it. */
async function posInvoice(): Promise<Invoice> {
  const { paymentHash } = preimagePair(9);
  const pay: PayRequest = {
    callback: new URL("https://breez.tips/lnurlp/sattleme02c6047f94/invoice"),
    minSendableMsat: 1000n,
    maxSendableMsat: 100_000_000_000n,
    metadata: METADATA,
    commentAllowed: 255
  };
  const pr = makeInvoice({
    amountMsat: 12_000_000n,
    paymentHash,
    descriptionHash: metadataHash(METADATA)
  });
  const fetchImpl = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ pr, verify: `https://breez.tips/lnurlp/verify/${paymentHash}` })
  })) as unknown as typeof fetch;
  return requestInvoice(pay, { amountSats: 12_000n, network: "bc" }, { fetchImpl });
}

/** The card relay of the BoltCard's LNURL: the callbacks it got. */
function cardRelay(): URL[] {
  const callbacks: URL[] = [];
  jest.mocked(globalThis.fetch).mockImplementation(async (input) => {
    const url = new URL(String(input));
    const body =
      url.pathname === "/w"
        ? {
            tag: "withdrawRequest",
            callback: "https://relay.sattle.me/cb/0123456789abcdef0123456789abcdef",
            k1: "a".repeat(64),
            minWithdrawable: 1000,
            maxWithdrawable: 100_000_000_000,
            payeeProof: true
          }
        : (callbacks.push(url), { status: "OK" });
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  return callbacks;
}

/** The requests the library got, in order. */
function requests(): string[] {
  return nfc.calls.filter((call) => call.startsWith("requestTechnology"));
}

function refusals(): number {
  return readLog().entries.filter(({ event }) => event === REFUSED).length;
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** Lets the promises in flight go on (no timer) until `done` holds. */
async function until(done: () => boolean, never: string): Promise<void> {
  for (let tick = 0; !done(); tick++) {
    if (tick > 1000) throw new Error(never);
    await Promise.resolve();
  }
}

/**
 * The charge screen as it uses the line: a bank card pauses it while its payment goes on (the
 * "bank card paid" button ends it).
 */
function Screen({
  invoice,
  bankCards,
  onBankCard,
  onRefusal
}: {
  invoice: Invoice;
  bankCards: boolean;
  onBankCard: () => void;
  onRefusal: () => void;
}) {
  const [paused, setPaused] = useState(false);
  return (
    <>
      <BoltCardReader
        invoice={invoice}
        bankCards={bankCards}
        paused={paused}
        onRefusal={onRefusal}
        onBankCard={() => {
          onBankCard();
          setPaused(true);
        }}
      />
      <Pressable testID="bank-card-paid" onPress={() => setPaused(false)} />
    </>
  );
}

const os = Platform.OS;

beforeEach(() => {
  nfc.resetNfcManager();
  clearLog();
  Platform.OS = "android";
  jest.useFakeTimers({ now: Date.now(), doNotFake: ["queueMicrotask", "nextTick"] });
});

afterEach(() => {
  jest.useRealTimers();
  Platform.OS = os;
});

describe("the point of sale's reading, with bank cards (Android, a Stripe link ready)", () => {
  it("still pays with a BoltCard, read from its NDEF as before", async () => {
    const callbacks = cardRelay();
    const tag = new FakeBoltCardTag(LNURL);
    nfc.holdCard(tag);
    const onBankCard = jest.fn();
    await render(<BoltCardReader invoice={await posInvoice()} bankCards onBankCard={onBankCard} />);
    await advance(0);

    expect(callbacks).toHaveLength(1);
    expect(screen.getByText(/Card payment sent/)).toBeTruthy();
    expect(requests()).toEqual([
      "requestTechnology Ndef,IsoDep Hold the BoltCard near the top of the phone."
    ]);
    // Its NDEF message, as Android read it finding the card: nothing sent to it.
    expect(tag.received).toEqual([]);
    expect(onBankCard).not.toHaveBeenCalled();
  });

  it("hands a bank card to Stripe, without refusing it, and listens no more until resumed", async () => {
    const card = new FakeBankCard();
    nfc.holdCard(card);
    const onBankCard = jest.fn();
    const onRefusal = jest.fn();
    await render(
      <Screen
        invoice={await posInvoice()}
        bankCards
        onBankCard={onBankCard}
        onRefusal={onRefusal}
      />
    );
    await advance(0);

    expect(onBankCard).toHaveBeenCalledTimes(1);
    // Only the payment directory's SELECT: nothing else of the card read.
    expect(card.received).toEqual([SELECT_PPSE]);
    expect(onRefusal).not.toHaveBeenCalledWith(
      expect.objectContaining({ title: expect.any(String) })
    );
    expect(refusals()).toBe(0);
    expect(nfc.requestActive()).toBe(false);

    // Paused while the bank card's payment goes on: no request, however long.
    await advance(10 * RETRY_DELAY_MS);
    expect(requests()).toHaveLength(1);
    expect(onBankCard).toHaveBeenCalledTimes(1);

    // Resumed: listening again as after a refused card, not at once.
    nfc.holdCard(null);
    nfc.waitForCard();
    await fireEvent.press(screen.getByTestId("bank-card-paid"));
    await advance(RETRY_DELAY_MS - 1);
    expect(requests()).toHaveLength(1);
    await advance(1);
    expect(requests()).toHaveLength(2);
    expect(nfc.awaitingCard()).toBe(true);
  });

  it("refuses another ISO-DEP tag as any tag that is not a BoltCard", async () => {
    const tag = new FakeBankCard({ payment: false });
    nfc.holdCard(tag);
    const onBankCard = jest.fn();
    const onRefusal = jest.fn();
    await render(
      <BoltCardReader
        invoice={await posInvoice()}
        bankCards
        onBankCard={onBankCard}
        onRefusal={onRefusal}
      />
    );
    await advance(0);

    expect(tag.received).toEqual([SELECT_PPSE]);
    expect(onBankCard).not.toHaveBeenCalled();
    expect(onRefusal).toHaveBeenLastCalledWith({
      title: "Card not read",
      message:
        "This is not a payment card that can be read here. Present it again, or have the code scanned."
    });
    expect(refusals()).toBe(1);
  });

  it("asks NDEF only without a Stripe link, a bank card then refused as before", async () => {
    const card = new FakeBankCard();
    nfc.holdCard(card);
    const onBankCard = jest.fn();
    const onRefusal = jest.fn();
    await render(
      <BoltCardReader
        invoice={await posInvoice()}
        bankCards={false}
        onBankCard={onBankCard}
        onRefusal={onRefusal}
      />
    );
    await advance(0);

    expect(requests()).toEqual([
      "requestTechnology Ndef Hold the BoltCard near the top of the phone."
    ]);
    expect(card.received).toEqual([]);
    expect(onBankCard).not.toHaveBeenCalled();
    expect(onRefusal).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Card not read" }));
  });

  it("asks again with bank cards once the Stripe link is ready, refusing nothing", async () => {
    nfc.waitForCard();
    const onRefusal = jest.fn();
    const invoice = await posInvoice();
    const view = await render(
      <BoltCardReader invoice={invoice} bankCards={false} onRefusal={onRefusal} />
    );
    await advance(0);
    expect(requests()).toEqual([
      "requestTechnology Ndef Hold the BoltCard near the top of the phone."
    ]);

    const onBankCard = jest.fn();
    await view.rerender(
      <BoltCardReader invoice={invoice} bankCards onRefusal={onRefusal} onBankCard={onBankCard} />
    );
    await advance(0);
    expect(requests()).toEqual([
      "requestTechnology Ndef Hold the BoltCard near the top of the phone.",
      "requestTechnology Ndef,IsoDep Hold the BoltCard near the top of the phone."
    ]);
    expect(onRefusal).not.toHaveBeenCalled();
    expect(refusals()).toBe(0);

    nfc.holdCard(new FakeBankCard());
    await advance(0);
    expect(onBankCard).toHaveBeenCalledTimes(1);
  });

  it("reads no card while paused, then listens again as after a refused card", async () => {
    nfc.waitForCard();
    const onRefusal = jest.fn();
    const invoice = await posInvoice();
    const view = await render(<BoltCardReader invoice={invoice} bankCards onRefusal={onRefusal} />);
    await advance(0);
    expect(nfc.awaitingCard()).toBe(true);

    await view.rerender(
      <BoltCardReader invoice={invoice} bankCards paused onRefusal={onRefusal} />
    );
    await advance(0);
    expect(nfc.awaitingCard()).toBe(false);
    // A BoltCard held meanwhile is not read.
    nfc.holdCard(new FakeBoltCardTag(LNURL));
    await advance(10 * RETRY_DELAY_MS);
    expect(requests()).toHaveLength(1);
    expect(onRefusal).not.toHaveBeenCalled();
    expect(refusals()).toBe(0);

    nfc.holdCard(null);
    await view.rerender(<BoltCardReader invoice={invoice} bankCards onRefusal={onRefusal} />);
    await advance(RETRY_DELAY_MS - 1);
    expect(requests()).toHaveLength(1);
    await advance(1);
    expect(requests()).toHaveLength(2);
    expect(nfc.awaitingCard()).toBe(true);
  });

  it("is no refusal when the screen frees NFC for Stripe's reader while it listens", async () => {
    nfc.waitForCard();
    const onRefusal = jest.fn();
    await render(<BoltCardReader invoice={await posInvoice()} bankCards onRefusal={onRefusal} />);
    await advance(0);
    expect(nfc.awaitingCard()).toBe(true);

    await act(() => stopCardReading());
    expect(nfc.awaitingCard()).toBe(false);
    expect(nfc.requestActive()).toBe(false);
    expect(onRefusal).not.toHaveBeenCalled();
    expect(refusals()).toBe(0);
    // Not paused by the screen: listening again later, as after a refused card.
    await advance(RETRY_DELAY_MS);
    expect(requests()).toHaveLength(2);
  });
});

describe("stopCardReading", () => {
  beforeEach(() => jest.useRealTimers());

  it("resolves once the reading's request ended, NFC then free", async () => {
    await expect(stopCardReading()).resolves.toBeUndefined();

    nfc.waitForCard();
    // The request's end answers late (on Android, a second after it, `delayMsAndroid`).
    nfc.closeLater();
    const read = readCard({ alertMessage: "", bankCards: true });
    await until(() => nfc.awaitingCard(), "The reading never waited for a card");

    let stopped = false;
    const stopping = stopCardReading().then(() => {
      stopped = true;
    });
    await until(() => nfc.sessionClosing(), "The request was never ended");
    for (let tick = 0; tick < 100; tick++) await Promise.resolve();
    expect(stopped).toBe(false);

    nfc.closeSession();
    await stopping;
    expect(isReadCancelled(await read.lnurl.catch((error: unknown) => error))).toBe(true);
    expect(nfc.awaitingCard()).toBe(false);
    expect(nfc.requestActive()).toBe(false);
  });

  it("ends a bank card's reading with the detection, its request ended", async () => {
    nfc.holdCard(new FakeBankCard());
    const error = await readCard({ alertMessage: "", bankCards: true }).lnurl.catch(
      (e: unknown) => e
    );
    expect(isBankCardDetected(error)).toBe(true);
    expect(isReadCancelled(error)).toBe(false);
    await stopCardReading();
    expect(nfc.requestActive()).toBe(false);
    expect(nfc.calls.at(-1)).toBe("cancelTechnologyRequest");
  });

  it("never asks bank cards on iOS: Tap to Pay on iPhone reads them", async () => {
    Platform.OS = "ios";
    const card = new FakeBankCard();
    nfc.holdCard(card);
    await expect(readCard({ alertMessage: "", bankCards: true }).lnurl).rejects.toThrow(
      "Not a BoltCard"
    );
    expect(requests()).toEqual(["requestTechnology Ndef "]);
    expect(card.received).toEqual([]);
  });
});

describe("the iPhone's tap reading, with Tap to Pay on iPhone", () => {
  beforeEach(() => {
    Platform.OS = "ios";
  });

  it("says a card it could not read, if a bank card, goes through the other button", async () => {
    nfc.holdCard(new FakeBankCard());
    const onRefusal = jest.fn();
    await render(
      <BoltCardReader invoice={await posInvoice()} bankCards bankCardHint onRefusal={onRefusal} />
    );
    await advance(0);
    await fireEvent.press(screen.getByTestId("boltcard"));
    await advance(0);

    expect(requests()).toEqual([
      "requestTechnology Ndef Hold the BoltCard near the top of the phone."
    ]);
    expect(onRefusal).toHaveBeenLastCalledWith({
      title: "Card not read",
      message: "For a bank card, touch “Tap to Pay on iPhone”."
    });
  });

  it("keeps its own refusal without Tap to Pay on iPhone", async () => {
    nfc.holdCard(new FakeBankCard());
    const onRefusal = jest.fn();
    await render(<BoltCardReader invoice={await posInvoice()} onRefusal={onRefusal} />);
    await advance(0);
    await fireEvent.press(screen.getByTestId("boltcard"));
    await advance(0);

    expect(onRefusal).toHaveBeenLastCalledWith({
      title: "Card not read",
      message:
        "This is not a payment card that can be read here. Present it again, or have the code scanned."
    });
  });
});
