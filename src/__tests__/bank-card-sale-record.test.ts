import { bytesToHex } from "@noble/hashes/utils.js";

import {
  bankCardSaleRecorded,
  recordBankCardSale,
  testBankCardSalesRecorded,
  type BankCardSaleInput
} from "@/features/tap-to-pay/sale-record";
import type { NostrEvent } from "@/lib/nostr/event";
import { deriveSaleKeys } from "@/lib/registry/registry";
import { deriveMemberKeys } from "@/lib/team/keys";
import { memberRecordsOf } from "@/lib/team/member-records";
import type { TerminalProfile } from "@/lib/terminal/model";

jest.mock("../features/team/member", () => ({
  recordSigner: jest.fn(),
  publishUntilHeld: jest.fn(async () => undefined)
}));
const { recordSigner, publishUntilHeld } = jest.requireMock<{
  recordSigner: jest.Mock;
  publishUntilHeld: jest.Mock;
}>("../features/team/member");

jest.mock("../lib/log/log", () => ({
  ...jest.requireActual("../lib/log/log"),
  logFailure: jest.fn()
}));
const { logFailure } = jest.requireMock<{ logFailure: jest.Mock }>("../lib/log/log");

const build = { variant: "production" };
jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: () => ({ variant: build.variant })
}));

const NOW = 1_790_000_000;
const keys = deriveMemberKeys(new Uint8Array(32).fill(3));
const profile = {
  version: 3,
  team: "a".repeat(64),
  memberName: "Léa",
  lightningAddress: "sattleme02c6047f94@breez.tips",
  businessName: "Fine Bakery",
  currency: "CHF"
} as TerminalProfile;
const SALE_KEY = new Uint8Array(32).fill(5);
const input: BankCardSaleInput = {
  profile,
  sale: { key: SALE_KEY, minor: 2450, digits: 2, currency: "CHF", note: " Table 12 " },
  paidAt: NOW,
  stripe: {
    paymentIntent: "pi_3QhTestPaymentIntent01",
    brand: "visa",
    last4: "4242",
    livemode: true
  }
};

/** The record published, as its readers open it. */
function published() {
  expect(publishUntilHeld).toHaveBeenCalledTimes(1);
  const [by, signedBy, event] = publishUntilHeld.mock.calls[0] as [
    TerminalProfile,
    unknown,
    NostrEvent
  ];
  expect(by).toBe(profile);
  expect(signedBy).toBe(keys);
  expect(event.pubkey).toBe(keys.nostr.publicKey);
  return memberRecordsOf(keys, [event]).bankCardSales;
}

beforeEach(() => {
  recordSigner.mockReset().mockResolvedValue({ keys, team: "a".repeat(64) });
  publishUntilHeld.mockReset().mockResolvedValue(undefined);
  logFailure.mockClear();
});

describe("recordBankCardSale", () => {
  it("publishes the sale paid by card, signed by this device's keys, until a majority took it", async () => {
    await expect(recordBankCardSale(input)).resolves.toBeUndefined();
    expect(recordSigner).toHaveBeenCalledWith(profile);
    expect(published()).toEqual([
      {
        version: 1,
        sale: deriveSaleKeys(SALE_KEY).nostr.publicKey,
        saleKey: bytesToHex(SALE_KEY),
        fiat: { minor: 2450, digits: 2, currency: "CHF" },
        // As the sale's other records write it.
        note: "Table 12",
        paidAt: NOW,
        stripe: { paymentIntent: "pi_3QhTestPaymentIntent01", brand: "visa", last4: "4242" }
      }
    ]);
    expect(logFailure).not.toHaveBeenCalled();
  });

  it("marks a payment of Stripe's test mode, for its page in the dashboard's test data", async () => {
    await recordBankCardSale({ ...input, stripe: { ...input.stripe, livemode: false } });
    expect(published()).toEqual([
      expect.objectContaining({
        stripe: {
          paymentIntent: "pi_3QhTestPaymentIntent01",
          brand: "visa",
          last4: "4242",
          test: true
        }
      })
    ]);
  });

  it("leaves out a brand or digits no reader takes, never the payment", async () => {
    await recordBankCardSale({
      ...input,
      stripe: { ...input.stripe, brand: "<visa>", last4: "42" }
    });
    expect(published()).toEqual([
      expect.objectContaining({
        stripe: { paymentIntent: "pi_3QhTestPaymentIntent01", brand: null, last4: null }
      })
    ]);
  });

  it("publishes nothing its readers would refuse, nor without the keys to sign it", async () => {
    // A sale typed in sats: a card never pays one. A reference of no PaymentIntent.
    await recordBankCardSale({
      ...input,
      sale: { ...input.sale, minor: 27_700, digits: 0, currency: "SAT" }
    });
    await recordBankCardSale({ ...input, stripe: { ...input.stripe, paymentIntent: "" } });
    expect(publishUntilHeld).not.toHaveBeenCalled();
    expect(logFailure).toHaveBeenCalledTimes(2);
    expect(logFailure).toHaveBeenCalledWith("A card payment's record was not valid");

    // A device that records none of its sales (recordSigner): nothing, nothing to report.
    logFailure.mockClear();
    recordSigner.mockResolvedValue(null);
    await recordBankCardSale(input);
    expect(publishUntilHeld).not.toHaveBeenCalled();
    expect(logFailure).not.toHaveBeenCalled();
  });

  it("never rejects: a failure is logged", async () => {
    recordSigner.mockRejectedValueOnce(new Error("Secure storage unavailable"));
    await expect(recordBankCardSale(input)).resolves.toBeUndefined();
    publishUntilHeld.mockRejectedValueOnce(new Error("Relays unreachable"));
    await expect(recordBankCardSale(input)).resolves.toBeUndefined();
    expect(logFailure).toHaveBeenCalledTimes(2);
    expect(logFailure).toHaveBeenCalledWith("Recording the card payment failed", expect.any(Error));
  });
});

describe("bankCardSaleRecorded", () => {
  it.each([
    // The app's variant, a test key's payment, Stripe's live mode: recorded.
    ["staging", false, true, true],
    ["staging", false, false, false],
    ["staging", true, false, true],
    ["staging", true, true, true],
    ["production", false, true, true],
    ["production", false, false, false],
    ["production", true, false, false],
    ["production", true, true, false],
    // A build without its variant (no app config) is never the staging app.
    ["unknown", true, false, false]
  ])(
    "in the %s app, a test key's payment %s, in live mode %s: recorded %s",
    (variant, test, livemode, recorded) => {
      build.variant = variant;
      expect(bankCardSaleRecorded({ test, livemode })).toBe(recorded);
      expect(testBankCardSalesRecorded()).toBe(variant === "staging");
    }
  );
});
