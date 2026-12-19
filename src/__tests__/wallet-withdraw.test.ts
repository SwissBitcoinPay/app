import type * as BreezFake from "../../jest/breez-sdk";
import type * as WebFake from "../../jest/breez-sdk-web";
import { encodeLnurl } from "../../jest/lightning";
import { decodeBolt11 } from "../lib/lightning/bolt11";
import type { SendError, WithdrawError } from "../lib/breez/errors";
import type { WalletSeed, WithdrawSource } from "../lib/breez/types";
import type * as WalletModule from "../lib/breez/wallet";

// Node's types are not loaded (tsconfig `types` only lists jest).
declare const __dirname: string;

// An opaque stand-in: the wallet layer passes the seed through without reading it.
const seed = { tag: "test-seed" } as unknown as WalletSeed;
const apiKey = process.env.EXPO_PUBLIC_BREEZ_API_KEY;

const SERVICE = "https://Vouchers.Example.COM/lnurlw/abc";
const LNURL = encodeLnurl(SERVICE);

beforeEach(() => {
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
});

afterEach(() => {
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = apiKey;
});

function mockConfig() {
  jest.doMock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { extra: { breezNetwork: "mainnet" } } }
  }));
}

/* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
function loadNative() {
  jest.resetModules();
  mockConfig();
  const fake = require("@breeztech/breez-sdk-spark-react-native") as typeof BreezFake;
  fake.resetFakeWallet();
  fake.resetFakeSend();
  return { fake, ...(require("../lib/breez/wallet") as typeof WalletModule) };
}

function loadWeb() {
  jest.resetModules();
  mockConfig();
  const fake = require("../../jest/breez-sdk-web") as typeof WebFake;
  fake.resetFakeWallet();
  fake.resetFakeSend();
  jest.doMock("../lib/breez/web-sdk", () => ({
    loadBreezWeb: async () => ({ sdk: fake, passkeys: fake }),
    isBreezWebLoaded: () => true
  }));
  return { fake, ...(require("../lib/breez/wallet.web") as typeof WalletModule) };
}
/* eslint-enable @typescript-eslint/no-require-imports */

/** An LNURL-withdraw's details as the native bindings give them (millisats as bigints). */
function nativeDetails(overrides: Record<string, unknown> = {}) {
  return {
    callback: "https://vouchers.example.com/lnurlw/abc/callback",
    k1: "k1-0123456789",
    defaultDescription: "Christmas voucher",
    minWithdrawable: BigInt(1_000_000),
    maxWithdrawable: BigInt(21_000_000),
    url: SERVICE,
    ...overrides
  };
}

/** The same on the web build's shapes (millisats as numbers, `type`). */
function webDetails(overrides: Record<string, unknown> = {}) {
  return {
    type: "lnurlWithdraw",
    callback: "https://vouchers.example.com/lnurlw/abc/callback",
    k1: "k1-0123456789",
    defaultDescription: "Christmas voucher",
    minWithdrawable: 1_000_000,
    maxWithdrawable: 21_000_000,
    url: SERVICE,
    ...overrides
  };
}

/** What `parseSendInput` rejects `text` with (a SendError's code and LNURL-withdraw read). */
async function readAs(
  parseSendInput: (text: string) => Promise<unknown>,
  text: string
): Promise<{ code: string; withdraw: WithdrawSource | null }> {
  try {
    await parseSendInput(text);
  } catch (error) {
    const { code, withdraw, name } = error as SendError;
    expect(name).toBe("SendError");
    return { code, withdraw };
  }
  throw new Error(`${text} was read as a destination`);
}

/** What `withdrawLnurl` rejects with. */
async function failureOf(request: Promise<unknown>): Promise<WithdrawError> {
  try {
    await request;
  } catch (error) {
    return error as WithdrawError;
  }
  throw new Error("The withdrawal did not fail");
}

describe("parseSendInput: an LNURL-withdraw (native)", () => {
  it("reads every form of an LNURL-withdraw as one to receive, with its service", async () => {
    const { fake, connectWallet, parseSendInput, disconnectWallet } = loadNative();
    await connectWallet(seed);
    const forms = [
      LNURL,
      LNURL.toUpperCase(),
      "lnurlw://vouchers.example.com/lnurlw/abc",
      "lnurlw:vouchers.example.com/lnurlw/abc",
      `https://vouchers.example.com/claim?lightning=${LNURL}`
    ];
    for (const form of forms) {
      const details = nativeDetails();
      fake.fakeSend.inputs.set(form, { tag: fake.InputType_Tags.LnurlWithdraw, inner: [details] });
      for (const text of [form, ` lightning:${form} `, `LIGHTNING:${form}`]) {
        const read = await readAs(parseSendInput, text);
        expect(read).toEqual({
          code: "withdraw",
          withdraw: {
            request: form,
            // The host of the service's URL, lowercase.
            domain: "vouchers.example.com",
            description: "Christmas voucher",
            minSats: BigInt(1000),
            maxSats: BigInt(21_000),
            // Kept for the request, opaque to the app: never read again.
            withdrawRequest: details
          }
        });
      }
    }
    await disconnectWallet();
  });

  it("rounds the bounds inwards, 1 sat at least, and cleans the description", async () => {
    const { fake, connectWallet, parseSendInput, disconnectWallet } = loadNative();
    await connectWallet(seed);
    const read = async (details: Record<string, unknown>) => {
      fake.fakeSend.inputs.set(LNURL, {
        tag: fake.InputType_Tags.LnurlWithdraw,
        inner: [nativeDetails(details)]
      });
      return (await readAs(parseSendInput, LNURL)).withdraw!;
    };
    // 1 500 msat: 2 whole sats at least; 21 999 msat: 21 at most.
    await expect(
      read({ minWithdrawable: BigInt(1500), maxWithdrawable: BigInt(21_999) })
    ).resolves.toMatchObject({ minSats: BigInt(2), maxSats: BigInt(21) });
    await expect(
      read({ minWithdrawable: BigInt(0), maxWithdrawable: BigInt(5000) })
    ).resolves.toMatchObject({ minSats: BigInt(1), maxSats: BigInt(5) });
    await expect(
      read({ minWithdrawable: BigInt(7000), maxWithdrawable: BigInt(7000) })
    ).resolves.toMatchObject({ minSats: BigInt(7), maxSats: BigInt(7) });
    // The service's text: no invisible character nor line break, cut at 200 code units.
    await expect(
      read({ defaultDescription: "Christmas​ voucher\n‮from the bakery " })
    ).resolves.toMatchObject({ description: "Christmas voucher from the bakery" });
    const long = (await read({ defaultDescription: "a".repeat(300) })).description;
    expect(long).toHaveLength(200);
    expect(long.endsWith("…")).toBe(true);
    await expect(read({ defaultDescription: "" })).resolves.toMatchObject({ description: "" });
    await disconnectWallet();
  });

  it("refuses an answer out of shape as withdrawInvalid", async () => {
    const { fake, connectWallet, parseSendInput, disconnectWallet } = loadNative();
    await connectWallet(seed);
    const cases: Record<string, unknown>[] = [
      { minWithdrawable: BigInt(5000), maxWithdrawable: BigInt(4000) },
      // No whole sat between 1 500 and 1 999 msat.
      { minWithdrawable: BigInt(1500), maxWithdrawable: BigInt(1999) },
      { maxWithdrawable: BigInt(999) },
      { callback: "http://vouchers.example.com/lnurlw/abc/callback" },
      { callback: "not a url" },
      { k1: "" },
      { k1: "  " },
      { url: "http://vouchers.example.com/lnurlw/abc" },
      { url: "" }
    ];
    for (const details of cases) {
      fake.fakeSend.inputs.set(LNURL, {
        tag: fake.InputType_Tags.LnurlWithdraw,
        inner: [nativeDetails(details)]
      });
      await expect(readAs(parseSendInput, LNURL)).resolves.toEqual({
        code: "withdrawInvalid",
        withdraw: null
      });
    }
    await disconnectWallet();
  });

  it("tells an LNURL its service refused from one it could not reach", async () => {
    const { fake, connectWallet, parseSendInput, disconnectWallet } = loadNative();
    await connectWallet(seed);
    // spark-sdk 0.32.0: `parse` gives the service's error as InvalidInput, its text inside.
    fake.fakeSend.parseErrors.set(
      LNURL,
      fake.sdkError("InvalidInput", ["Lnurl error: endpoint error: Withdraw link already used"])
    );
    await expect(readAs(parseSendInput, `lightning:${LNURL}`)).resolves.toMatchObject({
      code: "lnurlRefused"
    });
    // An LNURL-pay the same.
    const pay = "lnurlp://pay.example.com/lnurlp/bakehouse";
    fake.fakeSend.parseErrors.set(
      pay,
      fake.sdkError("InvalidInput", ["Lnurl error: endpoint error: Unknown user"])
    );
    await expect(readAs(parseSendInput, pay)).resolves.toMatchObject({ code: "lnurlRefused" });
    // No answer: unreachable, as before.
    const other = encodeLnurl("https://down.example.com/lnurlw/x");
    fake.fakeSend.parseErrors.set(
      other,
      fake.sdkError("InvalidInput", [
        "Lnurl error: error calling lnurl endpoint: Service connectivity: timeout"
      ])
    );
    await expect(readAs(parseSendInput, other)).resolves.toMatchObject({
      code: "lnurlUnreachable"
    });
    await expect(
      readAs(parseSendInput, encodeLnurl("https://nowhere.example.com/lnurlw/y"))
    ).resolves.toMatchObject({ code: "lnurlUnreachable" });
    // Not an LNURL: never `lnurlRefused`, whatever the text.
    fake.fakeSend.parseErrors.set(
      "nobody@nowhere.example",
      fake.sdkError("InvalidInput", ["Lnurl error: endpoint error: Unknown user"])
    );
    await expect(readAs(parseSendInput, "nobody@nowhere.example")).resolves.toMatchObject({
      code: "unreachable"
    });
    // A cashtag is still never given to `parse`.
    await expect(readAs(parseSendInput, "$alice")).resolves.toMatchObject({
      code: "unrecognized"
    });
    expect(fake.fakeSend.cashtagsAsked).toEqual([]);
    await disconnectWallet();
  });

  it("needs the wallet connected", async () => {
    const { withdrawLnurl, parseSendInput } = loadNative();
    await expect(parseSendInput(LNURL)).rejects.toMatchObject({ code: "notConnected" });
    const source = {
      request: LNURL,
      domain: "vouchers.example.com",
      description: "",
      minSats: BigInt(1),
      maxSats: BigInt(10),
      withdrawRequest: nativeDetails()
    } as unknown as WithdrawSource;
    await expect(withdrawLnurl(source, BigInt(5))).rejects.toMatchObject({
      name: "WalletError",
      code: "notConnected"
    });
  });
});

describe("withdrawLnurl (native)", () => {
  async function connected(details: Record<string, unknown> = {}) {
    const loaded = loadNative();
    const { fake, connectWallet, parseSendInput } = loaded;
    const parsed = nativeDetails(details);
    fake.fakeSend.inputs.set(LNURL, { tag: fake.InputType_Tags.LnurlWithdraw, inner: [parsed] });
    await connectWallet(seed);
    const source = (await readAs(parseSendInput, LNURL)).withdraw!;
    return { ...loaded, source, parsed };
  }

  it("asks the amount confirmed with the parameters read, and gives the payment received", async () => {
    const { fake, source, parsed, withdrawLnurl, getWalletBalance, disconnectWallet } =
      await connected();
    const requested = await withdrawLnurl(source, BigInt(15_000));
    expect(fake.fakeWithdraw.calls).toEqual([
      // The parameters `parse` read: the service is not asked again before its callback.
      { amountSats: BigInt(15_000), withdrawRequest: parsed, completionTimeoutSecs: 20 }
    ]);
    expect(fake.fakeWithdraw.calls[0].withdrawRequest).toBe(parsed);
    const invoice = decodeBolt11(fake.fakeWithdraw.invoices[0])!;
    expect(requested.paymentHash).toBe(invoice.paymentHash);
    expect(requested.received).toMatchObject({
      direction: "receive",
      status: "completed",
      network: "lightning",
      amountSats: BigInt(15_000),
      paymentHash: invoice.paymentHash,
      description: "Christmas voucher"
    });
    await expect(getWalletBalance(false)).resolves.toBe(BigInt(15_000));
    await disconnectWallet();
  });

  it("gives no payment while the service has not paid, with the invoice's hash", async () => {
    const { fake, source, withdrawLnurl, disconnectWallet } = await connected();
    fake.fakeWithdraw.outcome = "pending";
    const requested = await withdrawLnurl(source, BigInt(21_000));
    expect(requested).toEqual({
      paymentHash: decodeBolt11(fake.fakeWithdraw.invoices[0])!.paymentHash,
      received: null
    });
    await disconnectWallet();
  });

  it("never asks an amount out of the service's bounds", async () => {
    const { fake, source, withdrawLnurl, disconnectWallet } = await connected();
    for (const amount of [BigInt(999), BigInt(21_001), BigInt(0)]) {
      await expect(withdrawLnurl(source, amount)).rejects.toMatchObject({
        name: "WithdrawError",
        code: "notSent"
      });
    }
    expect(fake.fakeWithdraw.calls).toEqual([]);
    await disconnectWallet();
  });

  it("does not claim an invoice of another amount than the one asked", async () => {
    const { fake, source, withdrawLnurl, disconnectWallet } = await connected();
    fake.fakeWithdraw.invoiceSats = BigInt(20_000);
    await expect(withdrawLnurl(source, BigInt(21_000))).rejects.toMatchObject({
      name: "WithdrawError",
      code: "uncertain"
    });
    await disconnectWallet();
  });

  it("tells what each failure of the SDK means, never an outcome it does not prove", async () => {
    const { fake, source, withdrawLnurl, disconnectWallet } = await connected();
    const cases: [Error, string, string | null][] = [
      [
        fake.sdkError("LnurlError", ["endpoint error: Withdraw link already used"]),
        "refused",
        "Withdraw link already used"
      ],
      // The service's words cleaned.
      [fake.sdkError("LnurlError", ["endpoint error: ‮Used​\nup  "]), "refused", "Used up"],
      [fake.sdkError("LnurlError", ["endpoint error: "]), "refused", null],
      [
        fake.sdkError("LnurlError", ["lnurl has invalid uri: callback must use https"]),
        "invalid",
        null
      ],
      [
        fake.sdkError("LnurlError", ["error calling lnurl endpoint: request timed out"]),
        "uncertain",
        null
      ],
      [
        fake.sdkError("LnurlError", ["lnurl error: callback host lookup failed"]),
        "uncertain",
        null
      ],
      [fake.sdkError("SparkError", ["Service error: unavailable"]), "notSent", null],
      [fake.sdkError("StorageError", ["database is locked"]), "notSent", null],
      [fake.sdkError("InvalidInput", ["Amount must be within limits"]), "notSent", null],
      [fake.sdkError("NetworkError", ["Request timed out"]), "notSent", null],
      // Not the SDK's, or of a variant it does not have: nothing claimed.
      [new Error("UnexpectedNullPointer"), "uncertain", null],
      [fake.sdkError("SomethingNew", ["endpoint error: no"]), "uncertain", null]
    ];
    for (const [error, code, reason] of cases) {
      fake.fakeWithdraw.error = error;
      const failure = await failureOf(withdrawLnurl(source, BigInt(5000)));
      expect({ name: failure.name, code: failure.code, reason: failure.reason }).toEqual({
        name: "WithdrawError",
        code,
        reason
      });
      // The SDK's error kept for the journal.
      expect(failure.cause).toBe(error);
    }
    await disconnectWallet();
  });

  // Each variant of the installed SDK's `SdkError` (its generated bindings) is one the app reads:
  // one it does not know would claim no outcome (`uncertain`).
  it("knows every variant of the installed Breez SDK's errors", async () => {
    const { readFileSync } = jest.requireActual<{
      readFileSync(file: string, encoding: "utf8"): string;
    }>("fs");
    const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
    const bindings = readFileSync(
      join(
        __dirname,
        "../../node_modules/@breeztech/breez-sdk-spark-react-native/src/generated/breez_sdk_spark.ts"
      ),
      "utf8"
    );
    const tags = [
      ...(/export enum SdkError_Tags \{([^}]*)\}/.exec(bindings)?.[1] ?? "").matchAll(/(\w+) = '/g)
    ].map((match) => match[1]!);
    expect(tags).toContain("ConversionAmountOutOfRange");
    const { fake, source, withdrawLnurl, disconnectWallet } = await connected();
    for (const tag of tags) {
      fake.fakeWithdraw.error = fake.sdkError(tag, ["Out of reach"]);
      const failure = await failureOf(withdrawLnurl(source, BigInt(5000)));
      expect([tag, failure.code]).toEqual([tag, tag === "LnurlError" ? "uncertain" : "notSent"]);
    }
    await disconnectWallet();
  });
});

describe("LNURL-withdraw (web)", () => {
  async function connected(details: Record<string, unknown> = {}) {
    const loaded = loadWeb();
    const { fake, connectWallet } = loaded;
    fake.fakeSend.inputs.set(LNURL, webDetails(details));
    await connectWallet(seed);
    return loaded;
  }

  it("reads it with the web build's numbers as bigints, a huge maximum clamped", async () => {
    const { fake, parseSendInput, disconnectWallet } = await connected();
    await expect(readAs(parseSendInput, ` lightning:${LNURL}`)).resolves.toEqual({
      code: "withdraw",
      withdraw: {
        request: LNURL,
        domain: "vouchers.example.com",
        description: "Christmas voucher",
        minSats: BigInt(1000),
        maxSats: BigInt(21_000),
        withdrawRequest: fake.fakeSend.inputs.get(LNURL)
      }
    });
    fake.fakeSend.inputs.set(LNURL, webDetails({ minWithdrawable: 1500, maxWithdrawable: 2.1e18 }));
    await expect(readAs(parseSendInput, LNURL)).resolves.toMatchObject({
      withdraw: {
        minSats: BigInt(2),
        maxSats: BigInt(Number.MAX_SAFE_INTEGER) / BigInt(1000)
      }
    });
    // The same minimum and maximum: one amount, as on native.
    fake.fakeSend.inputs.set(
      LNURL,
      webDetails({ minWithdrawable: 21_000_000, maxWithdrawable: 21_000_000 })
    );
    await expect(readAs(parseSendInput, LNURL)).resolves.toMatchObject({
      withdraw: { minSats: BigInt(21_000), maxSats: BigInt(21_000) }
    });
    fake.fakeSend.inputs.set(LNURL, webDetails({ callback: "http://vouchers.example.com/cb" }));
    await expect(readAs(parseSendInput, LNURL)).resolves.toMatchObject({
      code: "withdrawInvalid"
    });
    // A URL left out by the web build: refused, never shown without a service.
    const { url: _url, ...noUrl } = webDetails();
    fake.fakeSend.inputs.set(LNURL, noUrl);
    await expect(readAs(parseSendInput, LNURL)).resolves.toMatchObject({
      code: "withdrawInvalid"
    });
    // The service's error, in the web build's Display.
    const refused = encodeLnurl("https://used.example.com/lnurlw/x");
    fake.fakeSend.parseErrors.set(
      refused,
      new Error("Invalid input: Lnurl error: endpoint error: Already used")
    );
    await expect(readAs(parseSendInput, refused)).resolves.toMatchObject({
      code: "lnurlRefused"
    });
    await expect(
      readAs(parseSendInput, encodeLnurl("https://down.example.com/lnurlw/x"))
    ).resolves.toMatchObject({ code: "lnurlUnreachable" });
    await disconnectWallet();
  });

  it("asks the amount as a number, and gives the payment received", async () => {
    const { fake, parseSendInput, withdrawLnurl, disconnectWallet } = await connected();
    const source = (await readAs(parseSendInput, LNURL)).withdraw!;
    const requested = await withdrawLnurl(source, BigInt(15_000));
    expect(fake.fakeWithdraw.calls).toEqual([
      {
        amountSats: 15_000,
        withdrawRequest: fake.fakeSend.inputs.get(LNURL),
        completionTimeoutSecs: 20
      }
    ]);
    const hash = decodeBolt11(fake.fakeWithdraw.invoices[0])!.paymentHash;
    expect(requested).toMatchObject({
      paymentHash: hash,
      received: { amountSats: BigInt(15_000), status: "completed", paymentHash: hash }
    });
    fake.fakeWithdraw.outcome = "pending";
    const pending = await withdrawLnurl(source, BigInt(1000));
    expect(pending).toEqual({
      paymentHash: decodeBolt11(fake.fakeWithdraw.invoices[1])!.paymentHash,
      received: null
    });
    fake.fakeWithdraw.invoiceSats = 999;
    await expect(withdrawLnurl(source, BigInt(1000))).rejects.toMatchObject({
      code: "uncertain"
    });
    await expect(withdrawLnurl(source, BigInt(21_001))).rejects.toMatchObject({
      code: "notSent"
    });
    expect(fake.fakeWithdraw.calls).toHaveLength(3);
    await disconnectWallet();
  });

  it("reads the web build's errors by their Display", async () => {
    const { fake, parseSendInput, withdrawLnurl, disconnectWallet } = await connected();
    const source = (await readAs(parseSendInput, LNURL)).withdraw!;
    const cases: [Error, string, string | null][] = [
      [new Error("Lnurl error: endpoint error: Voucher expired"), "refused", "Voucher expired"],
      [new Error("Lnurl error: lnurl has invalid uri: callback has no host"), "invalid", null],
      [new Error("Lnurl error: error calling lnurl endpoint: Failed to fetch"), "uncertain", null],
      [new Error("SparkSdkError: Service error: unavailable"), "notSent", null],
      // Spark operators out of reach, a NetworkError since 0.32.0.
      [new Error("Network error: Spark operators unreachable"), "notSent", null],
      [new Error("Invalid input: Amount must be within limits"), "notSent", null],
      [new Error("Storage error: quota exceeded"), "notSent", null],
      [new TypeError("Failed to fetch"), "uncertain", null]
    ];
    for (const [error, code, reason] of cases) {
      fake.fakeWithdraw.error = error;
      const failure = await failureOf(withdrawLnurl(source, BigInt(5000)));
      expect({ code: failure.code, reason: failure.reason }).toEqual({ code, reason });
    }
    await disconnectWallet();
  });
});
