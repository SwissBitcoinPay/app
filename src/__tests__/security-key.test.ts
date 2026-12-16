import type * as SecurityKeyModule from "../lib/security-key/security-key";
import type * as PromptModule from "../lib/security-key/prompt";
import type * as LogModule from "../lib/log/log";
import { describeError } from "../lib/log/entry";
import { SecurityKeyError, detailOf, toSecurityKeyError } from "../lib/security-key/failures";

/*
 * The ceremonies on a security key (src/lib/security-key/security-key.ts) over a fake of the
 * native module (modules/security-key): the PIN asked when the key wants it, the account chosen,
 * a cancel, and the failures the panel tells, with what failed for support.
 */

const FAILED_EVENT = "A ceremony on a security key failed";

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
  const log = require("../lib/log/log") as typeof LogModule;
  /* eslint-enable @typescript-eslint/no-require-imports */
  android.restore();
  log.clearLog();
  const found = (transport: "usb" | "nfc") => {
    for (const listener of listeners) listener({ transport });
  };
  /** The journal's entries of a failed ceremony: their error, as the journal kept it. */
  const failuresLogged = () =>
    log
      .readLog()
      .entries.filter((entry) => entry.event === FAILED_EVENT)
      .map((entry) => entry.error);
  return { keys, prompt, native, found, listeners, failuresLogged };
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

  it("asks for the key again a few times only, then tells it failed with its code", async () => {
    const { keys, prompt, native, failuresLogged } = load();
    native.getAssertion.mockRejectedValue(nativeError("connectionLost", "io-TagLostException"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    for (let i = 0; i < 5; i++) await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "connectionLost",
      code: "io-TagLostException"
    });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({
      failure: "connectionLost",
      detail: "io-TagLostException"
    });
    expect(native.getAssertion).toHaveBeenCalledTimes(4);
    // Once, when told: not for the times the key was asked again.
    expect(failuresLogged()).toEqual([
      {
        kind: "SecurityKeyError",
        code: "connectionLost",
        message: null,
        cause: { kind: "SecurityKeyCause", code: "io-TagLostException", message: null, cause: null }
      }
    ]);
  });

  it("tells the failure's name as its code with a binary that tells nothing more", async () => {
    const { keys, prompt, native, failuresLogged } = load();
    // Before causeOf, the native module repeated the code in its message.
    native.getAssertion.mockRejectedValue(nativeError("uvInvalid"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    for (let i = 0; i < 5; i++) await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "uvInvalid",
      code: "uvInvalid"
    });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({ failure: "uvInvalid", detail: null });
    expect(failuresLogged()).toHaveLength(1);
    expect(failuresLogged()[0]).toMatchObject({ kind: "SecurityKeyError", code: "uvInvalid" });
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
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "pinBlocked",
      code: "pinBlocked"
    });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({ failure: "pinBlocked" });
    expect(prompt.currentSecurityKeyStep()).toBeNull();
  });

  it("keeps out of the journal a failure the panel tells with a message of its own", async () => {
    const { keys, prompt, native, failuresLogged } = load();
    native.getAssertion.mockRejectedValueOnce(nativeError("pinBlocked", "ctap-32"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "fallback" }
    );
    await settle();
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({ failure: "pinBlocked", detail: "ctap-32" });
    expect(failuresLogged()).toEqual([]);
  });

  it("tells what failed on the key, in the panel and the journal", async () => {
    const { keys, prompt, native, failuresLogged } = load();
    native.getAssertion.mockRejectedValueOnce(nativeError("failed", "ctap-27"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "failed",
      code: "ctap-27"
    });
    prompt.closeSecurityKeyFailure();

    await expect(signIn).rejects.toMatchObject({
      name: "SecurityKeyError",
      failure: "failed",
      detail: "ctap-27"
    });
    expect(failuresLogged()).toEqual([
      {
        kind: "SecurityKeyError",
        code: "failed",
        message: "failed",
        cause: { kind: "SecurityKeyCause", code: "ctap-27", message: null, cause: null }
      }
    ]);
  });

  it("tells what failed when choosing among several accounts", async () => {
    const { keys, prompt, native } = load();
    native.getAssertion.mockResolvedValueOnce({ choices: ["", ""] });
    native.choose.mockRejectedValueOnce(nativeError("failed", "java-IllegalStateException"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    prompt.chooseSecurityKeyAccount(0);
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "failed",
      code: "java-IllegalStateException"
    });
    prompt.closeSecurityKeyFailure();
    await expect(signIn).rejects.toMatchObject({ failure: "failed" });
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

  it("takes an unknown native failure as failed, with no code but the error in the journal", async () => {
    const { keys, prompt, native, failuresLogged } = load();
    native.getAssertion.mockRejectedValueOnce(new TypeError("Something else"));

    const signIn = keys.signInOnSecurityKey(
      ACCOUNT,
      { salts: SALTS, allowCredentials: [] },
      { reason: "plugged" }
    );
    await settle();
    expect(prompt.currentSecurityKeyStep()).toEqual({
      step: "failed",
      failure: "failed",
      code: null
    });
    prompt.closeSecurityKeyFailure();
    await expect(signIn).rejects.toMatchObject({ failure: "failed", detail: null });
    expect(failuresLogged()).toEqual([
      {
        kind: "SecurityKeyError",
        code: "failed",
        message: "failed",
        cause: { kind: "TypeError", code: null, message: "Something else", cause: null }
      }
    ]);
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

describe("detailOf", () => {
  it("keeps what the native module told failed", () => {
    expect(detailOf(nativeError("failed", "ctap-27"))).toBe("ctap-27");
    expect(detailOf(nativeError("failed", "client-OTHER_ERROR"))).toBe("client-OTHER_ERROR");
    expect(detailOf(nativeError("connectionLost", "io-TagLostException"))).toBe(
      "io-TagLostException"
    );
    expect(detailOf(nativeError("failed", "java-StringIndexOutOfBoundsException"))).toBe(
      "java-StringIndexOutOfBoundsException"
    );
  });

  it("refuses retries left, the code itself, and anything but a short name", () => {
    // Retries left after a wrong PIN.
    expect(detailOf(nativeError("pinInvalid", "4"))).toBeNull();
    // A binary built before causeOf repeats the code.
    expect(detailOf(nativeError("failed"))).toBeNull();
    expect(detailOf(nativeError("failed", "ctap 27"))).toBeNull();
    expect(detailOf(nativeError("failed", "-ctap-27"))).toBeNull();
    expect(detailOf(nativeError("failed", "ctap/27"))).toBeNull();
    expect(detailOf(nativeError("failed", "ctap.27"))).toBeNull();
    // 41 characters.
    expect(detailOf(nativeError("failed", "java-" + "A".repeat(36)))).toBeNull();
    // More than 3 digits: maybe a value.
    expect(detailOf(nativeError("failed", "java-a1234"))).toBeNull();
    expect(detailOf(nativeError("failed", ""))).toBeNull();
    expect(detailOf({ code: "failed", message: 27 })).toBeNull();
    expect(detailOf(null)).toBeNull();
    expect(detailOf("ctap-27")).toBeNull();
  });

  it("keeps a SecurityKeyError's own detail", () => {
    expect(detailOf(new SecurityKeyError("failed", "failed", "ctap-27"))).toBe("ctap-27");
    expect(detailOf(new SecurityKeyError("failed", "No passkey at the index chosen"))).toBeNull();
  });
});

describe("toSecurityKeyError", () => {
  it("gives the journal what failed as the error's cause", () => {
    const error = toSecurityKeyError(nativeError("failed", "ctap-30"));
    expect(error).toMatchObject({ failure: "failed", message: "failed", detail: "ctap-30" });
    expect(describeError(error)).toEqual({
      kind: "SecurityKeyError",
      code: "failed",
      message: "failed",
      cause: { kind: "SecurityKeyCause", code: "ctap-30", message: null, cause: null }
    });
  });

  it("keeps an error that tells nothing more as its cause, and a SecurityKeyError as it is", () => {
    const native = nativeError("timedOut");
    expect(toSecurityKeyError(native)).toMatchObject({ failure: "timedOut", cause: native });
    const own = new SecurityKeyError("cancelled");
    expect(toSecurityKeyError(own)).toBe(own);
  });
});

describe("usbSecurityKeyPresent", () => {
  it("tells no key when the native module cannot tell", async () => {
    const { keys, native } = load();
    native.usbKeyPresent.mockRejectedValueOnce(new Error("No USB service"));

    await expect(keys.usbSecurityKeyPresent()).resolves.toBe(false);
  });
});
