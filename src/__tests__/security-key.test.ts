import type * as SecurityKeyModule from "../lib/security-key/security-key";
import type * as PromptModule from "../lib/security-key/prompt";

/*
 * The ceremonies on a security key (src/lib/security-key/security-key.ts) over a fake of the
 * native module (modules/security-key): the PIN asked when the key wants it, the account chosen,
 * a cancel, and the failures the panel tells.
 */

type Listener = (event: { transport: "usb" | "nfc" }) => void;

/** A native error, as Expo's promise.reject gives it: its code, its message. */
function nativeError(code: string, message: string = code): Error {
  return Object.assign(new Error(message), { code });
}

function load() {
  jest.resetModules();
  const listeners = new Set<Listener>();
  const native = {
    usbKeyPresent: jest.fn(async () => true),
    makeCredential: jest.fn(),
    getAssertion: jest.fn(),
    choose: jest.fn(),
    cancel: jest.fn(async () => false),
    addListener: jest.fn((_event: "onKeyFound", listener: Listener) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    })
  };
  jest.doMock("expo", () => {
    const actual = jest.requireActual<typeof import("expo")>("expo");
    return {
      ...actual,
      requireOptionalNativeModule: (name: string) =>
        name === "SecurityKey" ? native : actual.requireOptionalNativeModule(name)
    };
  });
  /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
  const { Platform } = require("react-native") as typeof import("react-native");
  const android = jest.replaceProperty(Platform, "OS", "android");
  const keys = require("../lib/security-key/security-key") as typeof SecurityKeyModule;
  const prompt = require("../lib/security-key/prompt") as typeof PromptModule;
  /* eslint-enable @typescript-eslint/no-require-imports */
  android.restore();
  const found = (transport: "usb" | "nfc") => {
    for (const listener of listeners) listener({ transport });
  };
  return { keys, prompt, native, found, listeners };
}

const ACCOUNT = { rpId: "passkeys.example.com", rpName: "sattle.me" };
const SALTS = ["4e594f415354525453414f594e", "Default"];
// base64url of [1, 2] and of 32 bytes of 7 and of 8.
const CREDENTIAL = "AQI";
const SEED_A = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";
const SEED_B = "CAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAg";

/** Lets the ceremony reach its next step. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

function bytes(buffer: ArrayBuffer | null | undefined): number[] {
  return buffer ? Array.from(new Uint8Array(buffer)) : [];
}

describe("signInOnSecurityKey", () => {
  it("derives the seeds of the key's passkey, then closes the panel", async () => {
    const { keys, prompt, native, found } = load();
    let answer: (value: unknown) => void = () => undefined;
    native.getAssertion.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [new Uint8Array([1, 2]).buffer] },
      { reason: "fallback" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "connect",
      reason: "fallback",
      notice: null
    });
    found("nfc");
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "touch" });
    answer({ credentialId: CREDENTIAL, seeds: [SEED_A, SEED_B] });

    const derived = await signIn;
    expect(bytes(derived.credentialId)).toEqual([1, 2]);
    expect(derived.seeds.map(bytes)).toEqual([Array(32).fill(7), Array(32).fill(8)]);
    expect(native.getAssertion).toHaveBeenCalledWith({
      rpId: "passkeys.example.com",
      allowCredentials: [CREDENTIAL],
      salts: SALTS,
      pin: null
    });
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("asks the key's PIN when the key wants it, and again when it is wrong", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion
      .mockRejectedValueOnce(nativeError("pinRequired"))
      .mockRejectedValueOnce(nativeError("pinInvalid", "4"))
      .mockResolvedValueOnce({ credentialId: CREDENTIAL, seeds: [SEED_A, SEED_B] });

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "pin", wrong: false, retries: null });
    prompt.submitSecurityKeyPin("1111");
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "pin", wrong: true, retries: 4 });
    prompt.submitSecurityKeyPin("2468");

    await signIn;
    expect(native.getAssertion.mock.calls.map(([request]) => request.pin)).toEqual([
      null,
      "1111",
      "2468"
    ]);
  });

  it("lets the user choose among several accounts of the app on the key", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockResolvedValueOnce({ choices: ["sattle.me A", "sattle.me B"] });
    native.choose.mockResolvedValueOnce({ credentialId: CREDENTIAL, seeds: [SEED_A, SEED_B] });

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "choose",
      names: ["sattle.me A", "sattle.me B"]
    });
    prompt.chooseSecurityKeyAccount(1);

    expect(bytes((await signIn).credentialId)).toEqual([1, 2]);
    expect(native.choose).toHaveBeenCalledWith(1);
  });

  it("asks for the key again when it was taken away too early", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion
      .mockRejectedValueOnce(nativeError("connectionLost"))
      .mockResolvedValueOnce({ credentialId: CREDENTIAL, seeds: [SEED_A, SEED_B] });

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "fallback" }
    );
    await settle();
    await signIn;
    expect(native.getAssertion).toHaveBeenCalledTimes(2);
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("asks for the key again a few times only, then tells it failed", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockRejectedValue(nativeError("connectionLost"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    for (let i = 0; i < 5; i++) await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "failed", failure: "connectionLost" });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({ failure: "connectionLost" });
    expect(native.getAssertion).toHaveBeenCalledTimes(4);
  });

  it("stops the wait for a key when the user cancels", async () => {
    const { keys, prompt, native, listeners } = load();
    native.getAssertion.mockImplementationOnce(() => new Promise(() => undefined));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "fallback" }
    );
    await settle();
    prompt.cancelSecurityKey();

    await expect(signIn).rejects.toMatchObject({ name: "SecurityKeyError", failure: "cancelled" });
    expect(native.cancel).toHaveBeenCalledTimes(1);
    expect(prompt.currentSecurityKeyStep()).toBeNull();
    expect(listeners.size).toBe(0);
  });

  it("waits for the key's answer to a cancel while it works, and keeps what it did", async () => {
    const { keys, prompt, native, found } = load();
    let answer: (value: unknown) => void = () => undefined;
    native.makeCredential.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve))
    );
    native.cancel.mockResolvedValueOnce(true);

    const creation = keys.createOnSecurityKey(
      { ...ACCOUNT, userName: "sattle.me" },
      { salts: SALTS, excludeCredentials: [], replaced: null },
      { reason: "plugged" }
    );
    await settle();
    found("usb");
    prompt.cancelSecurityKey();
    await settle();
    expect(native.cancel).toHaveBeenCalledTimes(1);
    // The key's passkey was already created: it is the account's, never lost.
    answer({ credentialId: CREDENTIAL, userId: "AQI", seeds: [SEED_A, SEED_B] });

    const created = await creation;
    expect(bytes(created.credentialId)).toEqual([1, 2]);
    // The user handle the module drew: "AQI" in base64url.
    expect(bytes(created.userId)).toEqual([1, 2]);
    expect(created.seeds?.map(bytes)).toEqual([Array(32).fill(7), Array(32).fill(8)]);
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("ends as a cancel, with no retry nor failure shown, once the key stops on a cancel", async () => {
    const { keys, prompt, native, found } = load();
    let fail: (error: unknown) => void = () => undefined;
    native.getAssertion.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject))
    );
    native.cancel.mockResolvedValueOnce(true);

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "fallback" }
    );
    await settle();
    found("usb");
    prompt.cancelSecurityKey();
    await settle();
    fail(nativeError("connectionLost"));

    await expect(signIn).rejects.toMatchObject({ name: "SecurityKeyError", failure: "cancelled" });
    expect(native.getAssertion).toHaveBeenCalledTimes(1);
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("tells a failure in the panel until it is closed, then rejects with it", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockRejectedValueOnce(nativeError("pinBlocked"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "fallback" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "failed", failure: "pinBlocked" });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({ failure: "pinBlocked" });
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("leaves a quiet failure to its caller, without telling it", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockRejectedValueOnce(nativeError("noCredential"));

    await expect(
      keys.signInOnSecurityKey(
        ACCOUNT,
        { salts: SALTS, allowCredentials: [] },
        { reason: "plugged", quiet: ["noCredential"] }
      )
    ).rejects.toMatchObject({ failure: "noCredential" });
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("takes an unknown native failure as failed", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockRejectedValueOnce(new Error("Something else"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({ step: "failed", failure: "failed" });
    prompt.closeSecurityKeyFailure();
    await expect(signIn).rejects.toMatchObject({ failure: "failed" });
  });
});

describe("createOnSecurityKey", () => {
  it("creates the passkey, names the one it replaces, and gives its seeds", async () => {
    const { keys, native } = load();
    native.makeCredential.mockResolvedValueOnce({
      credentialId: CREDENTIAL,
      userId: "CQk",
      seeds: [SEED_A, SEED_B]
    });

    const created = await keys.createOnSecurityKey(
      { ...ACCOUNT, userName: "sattle.me 2026-11-28 18:44:00" },
      {
        salts: SALTS,
        excludeCredentials: [new Uint8Array([3]).buffer],
        replaced: new Uint8Array([7, 7]).buffer
      },
      { reason: "fallback" }
    );

    expect(bytes(created.credentialId)).toEqual([1, 2]);
    expect(created.seeds?.map(bytes)).toEqual([Array(32).fill(7), Array(32).fill(8)]);
    expect(native.makeCredential).toHaveBeenCalledWith({
      rpId: "passkeys.example.com",
      rpName: "sattle.me",
      userName: "sattle.me 2026-11-28 18:44:00",
      excludeCredentials: ["Aw"],
      salts: SALTS,
      pin: null,
      replaced: "Bwc"
    });
  });

  it("gives the passkey created without seeds when its PRF could not be read", async () => {
    const { keys, native } = load();
    native.makeCredential.mockResolvedValueOnce({
      credentialId: CREDENTIAL,
      userId: "CQk",
      seeds: null
    });

    const created = await keys.createOnSecurityKey(
      { ...ACCOUNT, userName: "sattle.me" },
      { salts: SALTS, excludeCredentials: [], replaced: null },
      { reason: "plugged" }
    );

    expect(bytes(created.credentialId)).toEqual([1, 2]);
    expect(created.seeds).toBeNull();
  });
});

describe("usbSecurityKeyPresent", () => {
  it("tells no key when the native module cannot tell", async () => {
    const { keys, native } = load();
    native.usbKeyPresent.mockRejectedValueOnce(new Error("No USB service"));

    await expect(keys.usbSecurityKeyPresent()).resolves.toBe(false);
  });
});
