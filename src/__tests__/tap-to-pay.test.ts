import { waitFor } from "@testing-library/react-native";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

import * as StripeApiFake from "../../jest/stripe-api";
import type * as TerminalFake from "../../jest/stripe-terminal";
import { fakeStripeKey } from "../../jest/stripe-keys";
import {
  STRIPE_COUNTRY_CURRENCIES,
  cardBrandsOf,
  locationAddressFields,
  stripeCurrencyDigits,
  stripeCurrencyOf,
  stripePaymentLinkUrl,
  stripePaymentUrl
} from "@/config/tap-to-pay";
import { wipeDevice } from "@/features/settings/device-wipe";
import { bankCardRefusalOf } from "@/features/tap-to-pay/BankCardParts";
import {
  settleLeftBankCardPayment,
  showBankCardSale,
  watchLeftBankCardRefusals,
  type LeftBankCardRefusal
} from "@/features/tap-to-pay/pending-payment";
import { bankCardDevice, bankCardOfferOf } from "@/features/tap-to-pay/useBankCardPayment";
import { leftRefusalText } from "@/features/tap-to-pay/TapToPayHost";
import i18n from "@/i18n";
import { formatDate } from "@/lib/locale/date";
import { readLog } from "@/lib/log/log";
import { TAP_TO_PAY_EDUCATION_KEY } from "@/lib/tap-to-pay/education";
import { checkStripeKey, isTestKey, maskStripeKey } from "@/lib/tap-to-pay/key";
import { bankCardLinkId, parseBankCardLink } from "@/lib/tap-to-pay/link";
import {
  clearPendingBankCardPayment,
  loadBankCardRecord,
  loadBankCardRefusal,
  loadPendingBankCardPayment,
  saveBankCardRecord,
  saveBankCardRefusal,
  savePendingBankCardPayment
} from "@/lib/tap-to-pay/store";
import {
  StripeApiError,
  checkPaymentLinksAccess,
  closePaymentLink,
  createConnectionToken,
  createLocation,
  createPaymentLink,
  getLocation,
  getPaymentLink,
  listLocations
} from "@/lib/tap-to-pay/stripe-api";
import {
  PENDING_BANK_CARD_VERSION,
  parseBankCardRecord,
  parseBankCardRefusal,
  parsePendingBankCardPayment,
  paymentIntentIdOf
} from "@/lib/tap-to-pay/store-format";
import {
  collectBankCardPayment,
  fetchConnectionToken,
  isDeviceRefusal,
  prepareReader,
  readerConfigurationProgress,
  readerState,
  registerTerminalSdk,
  resolveBankCardPayment,
  setTerminalLink,
  stripeAmountOf,
  tapToPayUnavailable,
  UNCONFIRMED_CANCEL_AFTER_MS,
  type BankCardFailure,
  type SentBankCardPayment,
  type TerminalSdk
} from "@/lib/tap-to-pay/terminal";
import { currencyDigits } from "@/lib/terminal/amount";
import type { OwnerTerminalProfile } from "@/lib/terminal/model";

const terminal = jest.requireMock<typeof TerminalFake>("@stripe/stripe-terminal-react-native");

const LIVE_KEY = fakeStripeKey("rk", "live", "51AbcdefGhijkLmnop7Qx2");
const TEST_KEY = fakeStripeKey("rk", "test", "51AbcdefGhijkLmnopTest");

describe("Stripe key", () => {
  it("takes restricted keys only, trimmed, and tells the test ones", () => {
    expect(checkStripeKey(` ${LIVE_KEY}\n`)).toEqual({ key: LIVE_KEY, mode: "live" });
    expect(checkStripeKey(TEST_KEY)).toEqual({ key: TEST_KEY, mode: "test" });
    expect(checkStripeKey("")).toEqual({ error: "empty" });
    expect(checkStripeKey(fakeStripeKey("sk", "live", "51Abcdefghijklmnop"))).toEqual({
      error: "secret"
    });
    expect(checkStripeKey(fakeStripeKey("pk", "test", "51Abcdefghijklmnop"))).toEqual({
      error: "publishable"
    });
    expect(checkStripeKey(fakeStripeKey("rk", "live", "short"))).toEqual({ error: "invalid" });
    expect(checkStripeKey("rk_prod_51Abcdefghijklmnop")).toEqual({ error: "invalid" });
    expect(isTestKey(TEST_KEY)).toBe(true);
    expect(isTestKey(LIVE_KEY)).toBe(false);
  });

  it("is shown masked: its kind and last 4 characters", () => {
    expect(maskStripeKey(LIVE_KEY)).toBe("rk_live_…7Qx2");
    expect(maskStripeKey(TEST_KEY)).toBe("rk_test_…Test");
  });
});

describe("Stripe link", () => {
  const LINK = { key: LIVE_KEY, locationId: "tml_Abc1", locationName: "Shop", country: "CH" };

  it("is read whole, each field valid, nothing else", () => {
    expect(parseBankCardLink(LINK)).toEqual(LINK);
    expect(parseBankCardLink({ ...LINK, team: true })).toBeNull();
    expect(parseBankCardLink({ ...LINK, locationName: "A\u0007B" })).toBeNull();
    expect(parseBankCardLink({ ...LINK, locationName: "x".repeat(201) })).toBeNull();
    expect(parseBankCardLink({ ...LINK, country: "CHE" })).toBeNull();
    expect(parseBankCardLink(null)).toBeNull();
  });

  it("is told apart by its key and location, never written in clear", () => {
    const id = bankCardLinkId(LINK);
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    expect(id).not.toContain(LIVE_KEY);
    const renamed = { ...LINK, locationName: "Other name", country: "FR" };
    expect(bankCardLinkId(renamed)).toBe(id);
    expect(bankCardLinkId({ ...LINK, key: TEST_KEY })).not.toBe(id);
    expect(bankCardLinkId({ ...LINK, locationId: "tml_Abc2" })).not.toBe(id);
  });

  it("is kept on the device for one account, none included", () => {
    const account = "a".repeat(64);
    expect(parseBankCardRecord({ version: 1, account, link: LINK })).toEqual({
      version: 1,
      account,
      link: LINK
    });
    expect(parseBankCardRecord({ version: 1, account, link: null })?.link).toBeNull();
    expect(parseBankCardRecord({ version: 2, account, link: LINK })).toBeNull();
    expect(parseBankCardRecord({ version: 1, account: "x", link: LINK })).toBeNull();
    expect(parseBankCardRecord({ version: 1, account, link: { ...LINK, key: "sk" } })).toBeNull();
  });

  it("keeps Stripe's refusal of the phone only for a reason it knows", () => {
    const refusal = { version: 1, reason: "modifiedSystem" };
    expect(parseBankCardRefusal(refusal)).toEqual(refusal);
    expect(parseBankCardRefusal({ version: 1, reason: "unsupportedDevice" })).not.toBeNull();
    expect(parseBankCardRefusal({ ...refusal, version: 2 })).toBeNull();
    expect(parseBankCardRefusal({ ...refusal, reason: "nfcOff" })).toBeNull();
    expect(parseBankCardRefusal(null)).toBeNull();
  });

  it("keeps a payment pending only whole", () => {
    const pending = {
      version: 1,
      account: "b".repeat(64),
      paymentIntentId: "pi_3Abc",
      clientSecret: "pi_3Abc_secret_Xyz",
      saleKey: "c".repeat(64),
      minor: 2450,
      digits: 2,
      currency: "CHF",
      note: "",
      sentAt: 1_790_000_000_000,
      link: "e".repeat(64),
      test: false
    };
    expect(parsePendingBankCardPayment(pending)).toEqual(pending);
    // Kept without its client secret, or even its id, when the SDK gave none.
    expect(parsePendingBankCardPayment({ ...pending, clientSecret: null })).toEqual({
      ...pending,
      clientSecret: null
    });
    expect(
      parsePendingBankCardPayment({ ...pending, paymentIntentId: null, clientSecret: null })
    ).toMatchObject({ paymentIntentId: null, clientSecret: null });
    expect(parsePendingBankCardPayment({ ...pending, clientSecret: "pi_3Abc" })).toBeNull();
    expect(parsePendingBankCardPayment({ ...pending, paymentIntentId: "ch_3Abc" })).toBeNull();
    // A secret of another payment.
    expect(parsePendingBankCardPayment({ ...pending, paymentIntentId: "pi_3Def" })).toBeNull();
    expect(parsePendingBankCardPayment({ ...pending, paymentIntentId: undefined })).toBeNull();
    expect(parsePendingBankCardPayment({ ...pending, minor: 0 })).toBeNull();
    expect(parsePendingBankCardPayment({ ...pending, minor: 1.5 })).toBeNull();
    // Tied to the link it was taken with.
    expect(parsePendingBankCardPayment({ ...pending, link: undefined })).toBeNull();
    expect(parsePendingBankCardPayment({ ...pending, link: "E".repeat(64) })).toBeNull();
    expect(paymentIntentIdOf(pending.clientSecret)).toBe("pi_3Abc");
  });

  it("is saved in the secure store, and wiped with the device", async () => {
    const account = "a".repeat(64);
    await saveBankCardRecord({ version: 1, account, link: LINK });
    await savePendingBankCardPayment({
      version: 1,
      account,
      paymentIntentId: "pi_3Abc",
      clientSecret: "pi_3Abc_secret_Xyz",
      saleKey: "c".repeat(64),
      minor: 2450,
      digits: 2,
      currency: "CHF",
      note: "",
      sentAt: 1_790_000_000_000,
      link: "e".repeat(64),
      test: false
    });
    await expect(loadBankCardRecord()).resolves.toMatchObject({ link: LINK });
    await expect(loadPendingBankCardPayment()).resolves.toMatchObject({ minor: 2450 });
    // Forgotten for its own sale only.
    await clearPendingBankCardPayment("d".repeat(64));
    await expect(loadPendingBankCardPayment()).resolves.toMatchObject({ minor: 2450 });
    await clearPendingBankCardPayment("c".repeat(64));
    await expect(loadPendingBankCardPayment()).resolves.toBeNull();
    await savePendingBankCardPayment({
      version: 1,
      account,
      paymentIntentId: "pi_3Abc",
      clientSecret: null,
      saleKey: "c".repeat(64),
      minor: 2450,
      digits: 2,
      currency: "CHF",
      note: "",
      sentAt: 1_790_000_000_000,
      link: "e".repeat(64),
      test: false
    });
    // Apple's education, shown once on the device (education.ts).
    await SecureStore.setItemAsync(TAP_TO_PAY_EDUCATION_KEY, JSON.stringify({ version: 1 }));
    await saveBankCardRefusal("modifiedSystem");
    await expect(loadBankCardRefusal()).resolves.toBe("modifiedSystem");
    await wipeDevice();
    await expect(loadBankCardRefusal()).resolves.toBeNull();
    await expect(loadBankCardRecord()).resolves.toBeNull();
    await expect(loadPendingBankCardPayment()).resolves.toBeNull();
    await expect(SecureStore.getItemAsync(TAP_TO_PAY_EDUCATION_KEY)).resolves.toBeNull();
  });
});

describe("amounts", () => {
  it("are Stripe's minor units of each currency of the table, exactly", () => {
    for (const currency of new Set(Object.values(STRIPE_COUNTRY_CURRENCIES))) {
      const digits = currencyDigits(currency);
      expect(stripeCurrencyDigits(currency)).toBe(currency === "JPY" ? 0 : 2);
      // One major unit, typed with the app's digits.
      expect(stripeAmountOf(10 ** digits, digits, currency)).toBe(
        10 ** stripeCurrencyDigits(currency)
      );
    }
    expect(stripeAmountOf(2450, 2, "CHF")).toBe(2450);
    // The forint: no decimals in the app, two at Stripe.
    expect(stripeAmountOf(1500, 0, "HUF")).toBe(150000);
    expect(stripeAmountOf(1500, 0, "JPY")).toBe(1500);
    // No integer of Stripe's units: refused, never rounded.
    expect(stripeAmountOf(1505, 3, "CHF")).toBeNull();
    expect(stripeAmountOf(0, 2, "CHF")).toBeNull();
  });

  it("are taken in the local currency of the account's country, any country tried", () => {
    expect(stripeCurrencyOf("CH")).toBe("CHF");
    expect(stripeCurrencyOf("FR")).toBe("EUR");
    expect(stripeCurrencyOf("CA")).toBe("CAD");
    expect(stripeCurrencyOf("ZZ")).toBeNull();
    expect(cardBrandsOf("FR")).toEqual(["cb", "visa", "mastercard"]);
    expect(cardBrandsOf("CH")).toEqual(["visa", "mastercard"]);
  });
});

describe("a new location's address", () => {
  it.each([
    ["CH", ["postalCode", "city"], ["postalCode", "city"]],
    ["IT", ["postalCode", "city", "state"], ["postalCode", "city", "state"]],
    ["IE", ["postalCode", "city"], ["postalCode"]],
    ["HK", ["postalCode", "city", "state"], ["state"]],
    ["GI", ["postalCode", "city"], []],
    ["MX", ["line2", "postalCode", "city", "state"], ["line2", "postalCode", "city", "state"]],
    // Not on Stripe's list, or none picked yet.
    ["ZZ", ["postalCode", "city"], ["postalCode", "city"]],
    [null, ["postalCode", "city"], ["postalCode", "city"]]
  ])("in %s shows %j and requires %j", (country, shown, required) => {
    expect(locationAddressFields(country)).toEqual({ shown, required });
  });
});

describe("a payment's page in Stripe's dashboard", () => {
  it("is its PaymentIntent's, in the test data for a payment of the test mode", () => {
    expect(stripePaymentUrl("pi_3QhTestPaymentIntent01", false)).toBe(
      "https://dashboard.stripe.com/payments/pi_3QhTestPaymentIntent01"
    );
    expect(stripePaymentUrl("pi_3QhTestPaymentIntent01", true)).toBe(
      "https://dashboard.stripe.com/test/payments/pi_3QhTestPaymentIntent01"
    );
  });

  it("is a Payment Link's for a payment link", () => {
    expect(stripePaymentLinkUrl("plink_1SFake", false)).toBe(
      "https://dashboard.stripe.com/payment-links/plink_1SFake"
    );
    expect(stripePaymentLinkUrl("plink_1SFake", true)).toBe(
      "https://dashboard.stripe.com/test/payment-links/plink_1SFake"
    );
  });
});

describe("Stripe's API", () => {
  const stripe = { key: LIVE_KEY };

  it("lists, reads and creates locations, keeping their country", async () => {
    StripeApiFake.addStripeAccount({
      key: LIVE_KEY,
      locations: [{ id: "tml_Lake", name: "Boulangerie du Lac" }]
    });
    await expect(listLocations(stripe)).resolves.toEqual([
      {
        id: "tml_Lake",
        name: "Boulangerie du Lac",
        country: "CH",
        line1: "Rue du Lac 1",
        city: "Lausanne"
      }
    ]);
    const created = await createLocation(stripe, {
      name: "Bakery",
      line1: "Grand-Rue 2",
      postalCode: "1003",
      city: "Lausanne",
      country: "CH"
    });
    expect(created).toMatchObject({ name: "Bakery", country: "CH", city: "Lausanne" });
    await expect(getLocation(stripe, created.id)).resolves.toEqual(created);
    expect(StripeApiFake.stripeCalls.at(-2)).toEqual({
      method: "POST",
      path: "/v1/terminal/locations",
      body: {
        display_name: "Bakery",
        "address[line1]": "Grand-Rue 2",
        "address[postal_code]": "1003",
        "address[city]": "Lausanne",
        "address[country]": "CH"
      }
    });
    await expect(createConnectionToken(stripe, created.id)).resolves.toBe("pst_test_FakeToken");
  });

  it("creates a location with what its country asks for, an empty part not sent", async () => {
    StripeApiFake.addStripeAccount({ key: LIVE_KEY, country: "MX" });
    await createLocation(stripe, {
      name: "Café Norte",
      line1: "Calle Orizaba 42",
      line2: "Roma Norte",
      postalCode: "06700",
      city: "Ciudad de México",
      state: "CMX",
      country: "MX"
    });
    expect(StripeApiFake.stripeCalls.at(-1)?.body).toEqual({
      display_name: "Café Norte",
      "address[line1]": "Calle Orizaba 42",
      "address[line2]": "Roma Norte",
      "address[postal_code]": "06700",
      "address[city]": "Ciudad de México",
      "address[state]": "CMX",
      "address[country]": "MX"
    });
    StripeApiFake.addStripeAccount({ key: LIVE_KEY, country: "GI" });
    await createLocation(stripe, {
      name: "Rock Café",
      line1: "1 Main Street",
      line2: "",
      postalCode: "",
      city: "",
      state: "",
      country: "GI"
    });
    expect(StripeApiFake.stripeCalls.at(-1)?.body).toEqual({
      display_name: "Rock Café",
      "address[line1]": "1 Main Street",
      "address[country]": "GI"
    });
  });

  it("classes each failure", async () => {
    const codeOf = (call: Promise<unknown>) =>
      call.then(
        () => null,
        (error: StripeApiError) => ({ code: error.code, permission: error.permission })
      );
    await expect(codeOf(listLocations(stripe))).resolves.toEqual({
      code: "unknownKey",
      permission: null
    });
    StripeApiFake.addStripeAccount({
      key: LIVE_KEY,
      permissions: ["rak_terminal_connection_token_write"]
    });
    await expect(codeOf(listLocations(stripe))).resolves.toEqual({
      code: "permission",
      permission: "rak_terminal_location_write"
    });
    StripeApiFake.addStripeAccount({ key: LIVE_KEY });
    await expect(codeOf(createConnectionToken(stripe, "tml_Gone"))).resolves.toMatchObject({
      code: "locationUnknown"
    });
    await expect(codeOf(getLocation(stripe, "tml_Gone"))).resolves.toMatchObject({
      code: "locationUnknown"
    });
    await expect(
      codeOf(
        createLocation(stripe, {
          name: "Shop",
          line1: "1 Main St",
          postalCode: "1",
          city: "Paris",
          country: "FR"
        })
      )
    ).resolves.toMatchObject({ code: "refused" });
    StripeApiFake.stripeOffline();
    await expect(codeOf(listLocations(stripe))).resolves.toMatchObject({ code: "network" });
  });

  it("refuses an answer out of shape", async () => {
    const fetchImpl = jest.fn(async () => new Response(JSON.stringify({ object: "list" })));
    await expect(listLocations({ key: LIVE_KEY, fetchImpl })).rejects.toMatchObject({
      code: "invalidResponse"
    });
    const token = jest.fn(async () => new Response(JSON.stringify({ secret: 1 })));
    await expect(
      createConnectionToken({ key: LIVE_KEY, fetchImpl: token }, "tml_A")
    ).rejects.toMatchObject({ code: "invalidResponse" });
  });

  describe("its Payment Links", () => {
    const LINK = {
      amount: 2450,
      currency: "CHF",
      name: "Boulangerie du Lac",
      description: "Table 4",
      returnUrl: "https://app.sattle.me/pay?card=AAAAAAAAAAAAAAAAAAAAAA"
    };
    const codeOf = (call: Promise<unknown>) =>
      call.then(
        () => null,
        (error: StripeApiError) => error.code
      );

    it("are created for one payment by card, read, then closed", async () => {
      StripeApiFake.addStripeAccount({
        key: LIVE_KEY,
        permissions: [...StripeApiFake.ALL_PERMISSIONS]
      });
      await expect(checkPaymentLinksAccess(stripe)).resolves.toBeUndefined();
      const link = await createPaymentLink(stripe, LINK);
      expect(link).toEqual({
        id: "plink_Fake1",
        url: "https://buy.stripe.com/Fake1",
        livemode: true
      });
      expect(StripeApiFake.stripeCalls.at(-1)).toEqual({
        method: "POST",
        path: "/v1/payment_links",
        body: {
          "line_items[0][price_data][currency]": "chf",
          "line_items[0][price_data][unit_amount]": "2450",
          "line_items[0][price_data][product_data][name]": "Boulangerie du Lac",
          "line_items[0][quantity]": "1",
          "payment_method_types[0]": "card",
          "restrictions[completed_sessions][limit]": "1",
          submit_type: "pay",
          "payment_intent_data[description]": "Table 4",
          "payment_intent_data[metadata][source]": "sattle.me",
          "metadata[source]": "sattle.me",
          "after_completion[type]": "redirect",
          "after_completion[redirect][url]": LINK.returnUrl
        }
      });
      await expect(getPaymentLink(stripe, link.id)).resolves.toEqual({
        active: true,
        livemode: true,
        completed: 0
      });
      expect(StripeApiFake.payStripeLink(link.id)).toBe(true);
      await expect(closePaymentLink(stripe, link.id)).resolves.toEqual({
        active: false,
        livemode: true,
        completed: 1
      });
      // Without a description, none is sent.
      await createPaymentLink(stripe, { ...LINK, description: "" });
      expect(StripeApiFake.stripeCalls.at(-1)?.body).not.toHaveProperty(
        "payment_intent_data[description]"
      );
    });

    it("tell a key that may not make them, a link of another account, and no answer", async () => {
      await expect(codeOf(createPaymentLink(stripe, LINK))).resolves.toBe("unknownKey");
      StripeApiFake.addStripeAccount({ key: LIVE_KEY });
      await expect(checkPaymentLinksAccess(stripe)).rejects.toMatchObject({
        code: "permission",
        permission: "rak_payment_links_write"
      });
      await expect(codeOf(createPaymentLink(stripe, LINK))).resolves.toBe("permission");
      StripeApiFake.addStripeAccount({
        key: LIVE_KEY,
        permissions: [...StripeApiFake.ALL_PERMISSIONS]
      });
      await expect(codeOf(getPaymentLink(stripe, "plink_Gone"))).resolves.toBe("linkUnknown");
      await expect(codeOf(closePaymentLink(stripe, "plink_Gone"))).resolves.toBe("linkUnknown");
      // Never asked with an id that is none.
      const asked = StripeApiFake.stripeCalls.length;
      await expect(codeOf(getPaymentLink(stripe, "../charges"))).resolves.toBe("linkUnknown");
      expect(StripeApiFake.stripeCalls).toHaveLength(asked);
      StripeApiFake.stripeOffline();
      await expect(codeOf(getPaymentLink(stripe, "plink_Fake1"))).resolves.toBe("network");
    });

    it("are refused out of shape: another host's page, a count that is none", async () => {
      const answering = (body: unknown) => ({
        key: LIVE_KEY,
        fetchImpl: jest.fn(async () => new Response(JSON.stringify(body)))
      });
      const created = {
        object: "payment_link",
        id: "plink_1",
        url: "https://buy.stripe.com/abc",
        livemode: true
      };
      await expect(createPaymentLink(answering(created), LINK)).resolves.toMatchObject({
        id: "plink_1"
      });
      for (const broken of [
        { ...created, url: "https://pay.example.com/abc" },
        { ...created, url: "https://buy.stripe.com.example.com/abc" },
        { ...created, id: "pi_1" },
        { ...created, livemode: undefined },
        null
      ]) {
        await expect(codeOf(createPaymentLink(answering(broken), LINK))).resolves.toBe(
          "invalidResponse"
        );
      }
      const read = {
        object: "payment_link",
        id: "plink_1",
        active: true,
        livemode: true,
        restrictions: { completed_sessions: { count: 0, limit: 1 } }
      };
      await expect(getPaymentLink(answering(read), "plink_1")).resolves.toMatchObject({
        completed: 0
      });
      for (const broken of [
        { ...read, id: "plink_2" },
        { ...read, restrictions: null },
        { ...read, restrictions: { completed_sessions: { count: -1 } } },
        { ...read, restrictions: { completed_sessions: { count: "1" } } },
        { ...read, active: "true" }
      ]) {
        await expect(codeOf(getPaymentLink(answering(broken), "plink_1"))).resolves.toBe(
          "invalidResponse"
        );
      }
    });
  });

  it("never logs the key", async () => {
    StripeApiFake.stripeOffline();
    await listLocations(stripe).catch(() => undefined);
    StripeApiFake.stripeOffline(false);
    await listLocations(stripe).catch(() => undefined);
    expect(JSON.stringify(readLog())).not.toContain(LIVE_KEY);
  });
});

const mockExtra: Record<string, unknown> = {};
jest.mock("expo-constants", () => ({
  __esModule: true,
  // Read at each call: the factory runs before this file's constants are set.
  default: {
    expoConfig: {
      get extra() {
        return mockExtra;
      }
    }
  }
}));

describe("availability", () => {
  const { OS, Version } = Platform;
  afterEach(() => {
    Platform.OS = OS;
    Object.defineProperty(Platform, "Version", { value: Version, configurable: true });
    Object.defineProperty(Platform, "isPad", { value: false, configurable: true });
    for (const key of Object.keys(mockExtra)) delete mockExtra[key];
  });

  it("on iPhone, needs the variant's capability and Stripe's module, never an iPad", () => {
    expect(tapToPayUnavailable()).toBe("iosNotEnabled");
    mockExtra.tapToPayIos = true;
    expect(tapToPayUnavailable()).toBe("notInBuild");
    terminal.installStripeTerminal();
    expect(tapToPayUnavailable()).toBeNull();
    Object.defineProperty(Platform, "isPad", { value: true, configurable: true });
    expect(tapToPayUnavailable()).toBe("ipad");
  });

  it("on Android, needs Android 13 and Stripe's module", () => {
    Platform.OS = "android";
    Object.defineProperty(Platform, "Version", { value: 33, configurable: true });
    expect(tapToPayUnavailable()).toBe("notInBuild");
    terminal.installStripeTerminal();
    expect(tapToPayUnavailable()).toBeNull();
    Object.defineProperty(Platform, "Version", { value: 32, configurable: true });
    expect(tapToPayUnavailable()).toBe("androidVersion");
  });

  it("is none on the web", () => {
    Platform.OS = "web";
    expect(tapToPayUnavailable()).toBe("web");
  });

  it("offers Tap to Pay's button on an iPhone without a Stripe link, nothing on Android without one", () => {
    const sale = { minor: 2450, digits: 2, currency: "CHF" };
    mockExtra.tapToPayIos = true;
    terminal.installStripeTerminal();
    expect(bankCardOfferOf(null, sale, false)).toEqual({ kind: "notEnabled", known: true });
    // The device's link not read yet: never told absent.
    expect(bankCardOfferOf(undefined, sale, false)).toEqual({ kind: "notEnabled", known: false });
    // Told before the sale's own refusals: there is no link to take any sale.
    expect(bankCardOfferOf(null, { ...sale, currency: "SAT" }, true)).toEqual({
      kind: "notEnabled",
      known: true
    });
    Object.defineProperty(Platform, "isPad", { value: true, configurable: true });
    expect(bankCardOfferOf(null, sale, false)).toEqual({ kind: "none" });
    Object.defineProperty(Platform, "isPad", { value: false, configurable: true });
    delete mockExtra.tapToPayIos;
    expect(bankCardOfferOf(null, sale, false)).toEqual({ kind: "none" });
    Platform.OS = "android";
    Object.defineProperty(Platform, "Version", { value: 34, configurable: true });
    expect(bankCardOfferOf(null, sale, false)).toEqual({ kind: "none" });
    expect(bankCardOfferOf(undefined, sale, false)).toEqual({ kind: "none" });
  });

  it("shows the bank card screen of the phone the app runs on", () => {
    expect(bankCardDevice()).toBe("iphone");
    Platform.OS = "android";
    expect(bankCardDevice()).toBe("android");
    Platform.OS = "web";
    expect(bankCardDevice()).toBeNull();
  });
});

/** The fake SDK registered as TapToPayHost does, with its token provider. */
function registerFake(): void {
  terminal.installStripeTerminal();
  terminal.StripeTerminalProvider({
    children: [],
    tokenProvider: fetchConnectionToken,
    localeConfig: {}
  });
  registerTerminalSdk(terminal.useStripeTerminal() as unknown as TerminalSdk);
}

const LINK = {
  key: TEST_KEY,
  locationId: "tml_Lake",
  locationName: "Boulangerie du Lac",
  country: "CH"
};
const SALE = { minor: 2450, digits: 2, currency: "CHF", country: "CH" };

describe("bank card payments", () => {
  beforeEach(async () => {
    StripeApiFake.addStripeAccount({
      key: TEST_KEY,
      locations: [{ id: "tml_Lake", name: "Boulangerie du Lac" }]
    });
    registerFake();
    await setTerminalLink({ link: LINK, owner: true, merchantName: "Boulangerie" });
  });

  it("prepares a simulated reader for a test key, at the link's location", async () => {
    await expect(prepareReader()).resolves.toEqual({ status: "ready" });
    expect(terminal.connects).toEqual([
      {
        discoveryMethod: "tapToPay",
        simulated: true,
        locationId: "tml_Lake",
        autoReconnectOnUnexpectedDisconnect: true,
        merchantDisplayName: "Boulangerie",
        tosAcceptancePermitted: true
      }
    ]);
    // Ready: not connected again.
    await prepareReader();
    expect(terminal.calls.filter((call) => call === "easyConnect")).toHaveLength(1);
  });

  it("tells the reader's configuration progress only while it is prepared, from 0 to 1", async () => {
    readerConfigurationProgress(0.5);
    expect(readerState()).toEqual({ status: "idle" });
    terminal.reader.connect = "hold";
    const prepared = prepareReader();
    await waitFor(() => expect(terminal.calls).toContain("easyConnect"));
    expect(readerState()).toEqual({ status: "preparing" });
    readerConfigurationProgress(0);
    expect(readerState()).toEqual({ status: "preparing", progress: 0 });
    readerConfigurationProgress(0.42);
    expect(readerState()).toEqual({ status: "preparing", progress: 0.42 });
    // Out of range: brought back to it; not a number: ignored.
    readerConfigurationProgress(1.5);
    expect(readerState()).toEqual({ status: "preparing", progress: 1 });
    readerConfigurationProgress(Number.NaN);
    expect(readerState()).toEqual({ status: "preparing", progress: 1 });
    terminal.reader.connect = "now";
    terminal.releaseConnect();
    await expect(prepared).resolves.toEqual({ status: "ready" });
    readerConfigurationProgress(0.5);
    expect(readerState()).toEqual({ status: "ready" });
  });

  it("is paid once Stripe confirms it, captured at once, and tells the card", async () => {
    const pending: SentBankCardPayment[] = [];
    const processing = jest.fn();
    const outcome = await collectBankCardPayment(SALE, {
      onProcessing: processing,
      onConfirming: async (sent) => {
        pending.push(sent);
      }
    });
    expect(outcome).toEqual({
      status: "paid",
      payment: expect.objectContaining({
        paymentIntentId: "pi_Fake1",
        brand: "visa",
        last4: "4242"
      })
    });
    expect(processing).toHaveBeenCalledTimes(1);
    expect(pending).toEqual([
      {
        paymentIntentId: "pi_Fake1",
        clientSecret: "pi_Fake1_secret_Fake",
        sentAt: expect.any(Number)
      }
    ]);
    expect(terminal.intents).toEqual([
      {
        amount: 2450,
        currency: "chf",
        metadata: { source: "sattle.me" },
        captureMethod: "automatic"
      }
    ]);
  });

  it("accepts Interac's debit cards in Canada", async () => {
    await collectBankCardPayment({ ...SALE, currency: "CAD", country: "CA" });
    expect(terminal.intents[0]).toMatchObject({
      currency: "cad",
      paymentMethodTypes: ["cardPresent", "interacPresent"]
    });
  });

  it("sends no brand priority in France", async () => {
    await collectBankCardPayment({ ...SALE, currency: "EUR", country: "FR" });
    expect(terminal.intents[0]).not.toHaveProperty("paymentMethodOptions");
  });

  it("tells a screen closed, a card declined, and charges nothing then", async () => {
    terminal.reader.collect = "cancel";
    await expect(collectBankCardPayment(SALE)).resolves.toEqual({ status: "cancelled" });
    terminal.reader.collect = "decline";
    await expect(collectBankCardPayment(SALE)).resolves.toMatchObject({
      status: "declined",
      reason: "Your card was declined."
    });
    terminal.reader.collect = "approve";
    terminal.reader.confirm = "decline";
    await expect(collectBankCardPayment(SALE)).resolves.toMatchObject({
      status: "declined",
      reason: "Your card has insufficient funds."
    });
    expect(terminal.calls.filter((call) => call === "cancelPaymentIntent")).toHaveLength(2);
  });

  it("tells no card read before Stripe's screen timed out apart from a decline", async () => {
    terminal.reader.collect = "timeout";
    await expect(collectBankCardPayment(SALE)).resolves.toEqual({
      status: "failed",
      reason: "timedOut"
    });
    expect(terminal.calls).toContain("cancelPaymentIntent");
    expect(terminal.calls).not.toContain("confirmPaymentIntent");
    expect(
      bankCardRefusalOf({ phase: "failed", failure: "timedOut", at: 0 }, true, i18n.t)
    ).toEqual({
      title: i18n.t("bankCard.pos.timedOutTitle"),
      message: i18n.t("bankCard.failure.timedOut"),
      next: i18n.t("bankCard.failure.timedOutNext")
    });
  });

  it("never says paid nor failed without Stripe's answer, and reads it again", async () => {
    const first = {
      paymentIntentId: "pi_Fake1",
      clientSecret: "pi_Fake1_secret_Fake",
      sentAt: 1_790_000_000_000
    };
    terminal.reader.confirm = "noAnswer";
    const outcome = await collectBankCardPayment(SALE);
    expect(outcome).toEqual({ status: "unresolved", ...first, sentAt: expect.any(Number) });
    // Stripe out of reach: still unknown.
    terminal.reader.retrieve = "noAnswer";
    await expect(resolveBankCardPayment(first)).resolves.toEqual({
      status: "unresolved",
      ...first
    });
    terminal.reader.retrieve = "answer";
    await expect(resolveBankCardPayment(first)).resolves.toMatchObject({
      status: "paid",
      payment: { paymentIntentId: "pi_Fake1" }
    });
    const second = {
      paymentIntentId: "pi_Fake2",
      clientSecret: "pi_Fake2_secret_Fake",
      sentAt: 1_790_000_000_000
    };
    terminal.reader.confirm = "processing";
    await expect(collectBankCardPayment(SALE)).resolves.toEqual({
      status: "unresolved",
      ...second,
      sentAt: expect.any(Number)
    });
    await expect(resolveBankCardPayment(second)).resolves.toEqual({
      status: "unresolved",
      ...second
    });
  });

  it("keeps a payment without its client secret unresolved: never told failed", async () => {
    terminal.reader.clientSecret = false;
    terminal.reader.confirm = "noAnswer";
    const kept: SentBankCardPayment[] = [];
    const outcome = await collectBankCardPayment(SALE, {
      onConfirming: async (sent) => {
        kept.push(sent);
      }
    });
    const sent = { paymentIntentId: "pi_Fake1", clientSecret: null, sentAt: kept[0]!.sentAt };
    expect(kept).toEqual([sent]);
    expect(outcome).toEqual({ status: "unresolved", ...sent });
    // Never read again without it: Stripe is not asked.
    await expect(resolveBankCardPayment(sent)).resolves.toEqual({ status: "unresolved", ...sent });
    expect(terminal.calls).not.toContain("retrievePaymentIntent");
  });

  it("cancels a payment whose confirmation never reached Stripe, once read again", async () => {
    terminal.reader.confirm = "notSent";
    const kept: SentBankCardPayment[] = [];
    const outcome = await collectBankCardPayment(SALE, {
      onConfirming: async (sent) => {
        kept.push(sent);
      }
    });
    expect(outcome).toMatchObject({ status: "unresolved", paymentIntentId: "pi_Fake1" });
    const sent = kept[0]!;
    // Just sent: its confirmation may still be on its way to Stripe.
    await expect(resolveBankCardPayment(sent)).resolves.toEqual({ status: "unresolved", ...sent });
    expect(terminal.calls).not.toContain("cancelPaymentIntent");
    expect(terminal.stripeIntents.get("pi_Fake1_secret_Fake")?.status).toBe("requiresConfirmation");
    const now = jest.spyOn(Date, "now").mockReturnValue(sent.sentAt + UNCONFIRMED_CANCEL_AFTER_MS);
    try {
      await expect(resolveBankCardPayment(sent)).resolves.toEqual({ status: "cancelled" });
    } finally {
      now.mockRestore();
    }
    expect(terminal.stripeIntents.get("pi_Fake1_secret_Fake")?.status).toBe("canceled");
  });

  it("never reads again nor cancels the payment under way, which is then paid", async () => {
    terminal.reader.confirmHeld = true;
    const kept: SentBankCardPayment[] = [];
    const paying = collectBankCardPayment(SALE, {
      onConfirming: async (sent) => {
        kept.push(sent);
      }
    });
    await waitFor(() => expect(terminal.confirming()).toBe(true));
    // Read as the app returns to the foreground, sent long ago by the device's clock.
    const left = { ...kept[0]!, sentAt: 0 };
    await expect(resolveBankCardPayment(left)).resolves.toEqual({ status: "unresolved", ...left });
    expect(terminal.calls).not.toContain("retrievePaymentIntent");
    expect(terminal.calls).not.toContain("cancelPaymentIntent");
    terminal.releaseConfirm();
    await expect(paying).resolves.toMatchObject({
      status: "paid",
      payment: { paymentIntentId: "pi_Fake1" }
    });
    expect(terminal.calls).not.toContain("cancelPaymentIntent");
  });

  it("tells a key revoked from the network failing", async () => {
    StripeApiFake.revokeStripeKey(TEST_KEY);
    await expect(prepareReader()).resolves.toEqual({ status: "failed", reason: "keyRefused" });
    expect(readerState()).toEqual({ status: "failed", reason: "keyRefused" });
    StripeApiFake.addStripeAccount({ key: TEST_KEY, locations: [{ id: "tml_Lake", name: "L" }] });
    StripeApiFake.stripeOffline();
    await expect(prepareReader()).resolves.toEqual({ status: "failed", reason: "network" });
    StripeApiFake.stripeOffline(false);
    await expect(prepareReader()).resolves.toEqual({ status: "ready" });
  });

  it("tells why Stripe refuses the phone, and which refusals are for good", async () => {
    const cases: [code: string, apiCode: string | undefined, reason: BankCardFailure][] = [
      ["TAP_TO_PAY_DEVICE_TAMPERED", undefined, "modifiedSystem"],
      ["TAP_TO_PAY_UNSUPPORTED_DEVICE", undefined, "unsupportedDevice"],
      ["TAP_TO_PAY_UNSUPPORTED_PROCESSOR", undefined, "unsupportedDevice"],
      ["TAP_TO_PAY_UNSUPPORTED_ANDROID_VERSION", undefined, "unsupportedDevice"],
      ["UNSUPPORTED_SDK", undefined, "appOutdated"],
      ["UNSUPPORTED_READER_VERSION", undefined, "appOutdated"],
      ["TAP_TO_PAY_LIBRARY_NOT_INCLUDED", undefined, "appOutdated"],
      ["UNSUPPORTED_OPERATION", undefined, "other"],
      // An outdated security update, told by Stripe's API under a generic code.
      ["STRIPE_API_ERROR", "terminal_unsupported_android_patch", "securityUpdate"]
    ];
    for (const [code, apiCode, reason] of cases) {
      terminal.reader.connectError = { code, apiCode };
      await expect(prepareReader()).resolves.toEqual({ status: "failed", reason });
      expect(readerState()).toEqual({ status: "failed", reason });
    }
    expect(isDeviceRefusal("modifiedSystem")).toBe(true);
    expect(isDeviceRefusal("unsupportedDevice")).toBe(true);
    for (const reason of [
      "securityUpdate",
      "appOutdated",
      "insecure",
      "network",
      "other"
    ] as const) {
      expect(isDeviceRefusal(reason)).toBe(false);
    }
    // The phone set back to its original system: ready at the next preparation.
    terminal.reader.connectError = null;
    await expect(prepareReader()).resolves.toEqual({ status: "ready" });
  });

  it("tells an employee's iPhone without Apple's terms accepted", async () => {
    await setTerminalLink({ link: LINK, owner: false, merchantName: "Boulangerie" });
    // As Stripe's iOS bridge gives it: a generic code, the SDK's own number beside it.
    terminal.reader.connectError = {
      code: "READER_SOFTWARE_UPDATE_FAILED",
      nativeErrorCode: "3930",
      message: "Tap to Pay on iPhone terms of service have not been accepted."
    };
    await expect(prepareReader()).resolves.toEqual({ status: "failed", reason: "appleTerms" });
    expect(terminal.connects.at(-1)).toMatchObject({ tosAcceptancePermitted: false });
    // Their acceptance failed, cancelled, or waiting for an iCloud sign-in: the same.
    for (const [code, nativeErrorCode] of [
      ["READER_SOFTWARE_UPDATE_FAILED", "3940"],
      ["CANCELED", "2970"],
      ["READER_SOFTWARE_UPDATE_FAILED", "2960"]
    ]) {
      terminal.reader.connectError = { code, nativeErrorCode };
      await expect(prepareReader()).resolves.toEqual({ status: "failed", reason: "appleTerms" });
    }
    // Another update failure is not Apple's terms.
    terminal.reader.connectError = {
      code: "READER_SOFTWARE_UPDATE_FAILED",
      nativeErrorCode: "3910"
    };
    await expect(prepareReader()).resolves.not.toEqual({ status: "failed", reason: "appleTerms" });
    // The employee is told who can turn Tap to Pay on.
    expect(
      bankCardRefusalOf({ phase: "failed", failure: "appleTerms", at: 0 }, false, i18n.t)
    ).toEqual({
      title: i18n.t("bankCard.pos.appleTermsTitle"),
      message: i18n.t("bankCard.failure.appleTerms.member")
    });
  });

  it("refuses an amount under Stripe's minimum", async () => {
    await prepareReader();
    terminal.reader.createError = { code: "DECLINED_BY_STRIPE_API", apiCode: "amount_too_small" };
    await expect(collectBankCardPayment({ ...SALE, minor: 10 })).resolves.toEqual({
      status: "failed",
      reason: "amountTooSmall"
    });
  });

  it("connects anew with another link", async () => {
    await prepareReader();
    await setTerminalLink({
      link: { ...LINK, locationId: "tml_Other" },
      owner: true,
      merchantName: "Boulangerie"
    });
    expect(terminal.calls).toContain("clearCachedCredentials");
    expect(readerState()).toEqual({ status: "idle" });
  });

  describe("a payment left without Stripe's answer", () => {
    const PROFILE: OwnerTerminalProfile = {
      version: 2,
      walletId: "f".repeat(64),
      backupKey: "",
      lightningAddress: "boulangerie@breez.tips",
      businessName: "Boulangerie",
      currency: "CHF"
    };

    /** A sale's card payment sent as useBankCardPayment does, Stripe answering as `confirm` says. */
    async function leave(saleKey: string, confirm: typeof terminal.reader.confirm) {
      terminal.reader.confirm = confirm;
      const outcome = await collectBankCardPayment(SALE, {
        onConfirming: (sent) =>
          savePendingBankCardPayment({
            version: PENDING_BANK_CARD_VERSION,
            account: PROFILE.walletId,
            link: bankCardLinkId(LINK),
            ...sent,
            saleKey,
            minor: SALE.minor,
            digits: SALE.digits,
            currency: SALE.currency,
            note: "",
            test: true
          })
      });
      expect(outcome.status).toBe("unresolved");
    }

    it("tells it once Stripe tells it not paid, unless its sale's screen shows it", async () => {
      const told: LeftBankCardRefusal[] = [];
      const unwatch = watchLeftBankCardRefusals((refusal) => told.push(refusal));
      try {
        // Declined: told with its sale, amount and time, then forgotten.
        await leave("a".repeat(64), "declineLost");
        const { sentAt } = (await loadPendingBankCardPayment())!;
        await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
        expect(told).toEqual([
          { saleKey: "a".repeat(64), minor: 2450, digits: 2, currency: "CHF", sentAt }
        ]);
        expect(await loadPendingBankCardPayment()).toBeNull();
        await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
        expect(told).toHaveLength(1);

        // Its sale's screen shows it: that screen tells it, not again over the app.
        await leave("b".repeat(64), "declineLost");
        const release = showBankCardSale("b".repeat(64));
        await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
        release();
        expect(await loadPendingBankCardPayment()).toBeNull();
        expect(told).toHaveLength(1);

        // Paid: nothing to tell.
        await leave("c".repeat(64), "noAnswer");
        await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
        expect(told).toHaveLength(1);

        // Never confirmed: told once cancelled, not while it may still reach Stripe.
        await leave("d".repeat(64), "notSent");
        const pending = (await loadPendingBankCardPayment())!;
        await expect(settleLeftBankCardPayment(PROFILE)).resolves.toEqual(pending);
        expect(told).toHaveLength(1);
        const now = jest
          .spyOn(Date, "now")
          .mockReturnValue(pending.sentAt + UNCONFIRMED_CANCEL_AFTER_MS);
        try {
          await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
        } finally {
          now.mockRestore();
        }
        expect(told.map(({ saleKey }) => saleKey)).toEqual(["a".repeat(64), "d".repeat(64)]);
      } finally {
        unwatch();
      }
      // No longer watched: nothing told.
      await leave("e".repeat(64), "declineLost");
      await expect(settleLeftBankCardPayment(PROFILE)).resolves.toBeNull();
      expect(told).toHaveLength(2);
    });

    it("is told with its amount, and its time: its date too after its day", () => {
      const sentAt = new Date(2026, 11, 17, 14, 32).getTime();
      const refusal = { saleKey: "a".repeat(64), minor: 2450, digits: 2, currency: "CHF", sentAt };
      const time = formatDate(new Date(sentAt), "fr-CH", { timeStyle: "short" });
      expect(leftRefusalText(refusal, "fr-CH", new Date(2026, 11, 17, 23, 59))).toEqual({
        amount: "24,50 CHF",
        sent: time
      });
      const later = leftRefusalText(refusal, "fr-CH", new Date(2026, 11, 18, 9, 0));
      expect(later.sent).toBe(
        formatDate(new Date(sentAt), "fr-CH", { dateStyle: "short", timeStyle: "short" })
      );
      expect(later.sent).toContain(time);
      expect(later.sent).not.toBe(time);
    });
  });
});
