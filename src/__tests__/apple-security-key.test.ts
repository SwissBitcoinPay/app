import type * as AppleModule from "../lib/security-key/apple";

/*
 * The system's sheet with a security key on iOS (src/lib/security-key/apple.ts) over a fake of the
 * native module (modules/security-key/ios): where it is offered, what it sends, and its failures.
 */

/** A native error, as Expo's promise.reject gives it: its code, its message. */
function nativeError(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function load(os: "ios" | "android", available = true) {
  jest.resetModules();
  const native = {
    available: jest.fn(() => available),
    create: jest.fn(),
    signIn: jest.fn()
  };
  jest.doMock("expo", () => {
    const actual = jest.requireActual<typeof import("expo")>("expo");
    return {
      ...actual,
      requireOptionalNativeModule: (name: string) =>
        name === "AppleSecurityKey" ? native : actual.requireOptionalNativeModule(name)
    };
  });
  /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
  const { Platform } = require("react-native") as typeof import("react-native");
  const platform = jest.replaceProperty(Platform, "OS", os);
  const apple = require("../lib/security-key/apple") as typeof AppleModule;
  /* eslint-enable @typescript-eslint/no-require-imports */
  platform.restore();
  return { apple, native };
}

const ACCOUNT = { rpId: "passkeys.example.com" };
const SALTS = ["4e594f415354525453414f594e", "Default"];
// base64url of [1, 2] and of 32 bytes of 7.
const CREDENTIAL = "AQI";
const SEED = "BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc";

describe("appleSecurityKeysAvailable", () => {
  it("is offered where the system gives a security key's PRF", () => {
    expect(load("ios").apple.appleSecurityKeysAvailable()).toBe(true);
    expect(load("ios", false).apple.appleSecurityKeysAvailable()).toBe(false);
  });

  it("is never offered on Android, which has its own module", () => {
    const { apple, native } = load("android");
    expect(apple.appleSecurityKeysAvailable()).toBe(false);
    expect(native.available).not.toHaveBeenCalled();
  });
});

describe("signInOnApple", () => {
  it("sends the IDs and salts, and reads the passkey and its seeds", async () => {
    const { apple, native } = load("ios");
    native.signIn.mockResolvedValueOnce({
      kind: "securityKey",
      credentialId: CREDENTIAL,
      seeds: [SEED, SEED]
    });

    const found = await apple.signInOnApple(ACCOUNT, {
      salts: SALTS,
      allowCredentials: [new Uint8Array([1, 2]).buffer],
      securityKeyOnly: true
    });

    expect(native.signIn).toHaveBeenCalledWith({
      rpId: "passkeys.example.com",
      allowCredentials: [CREDENTIAL],
      salts: SALTS,
      securityKeyOnly: true
    });
    expect(found.kind).toBe("securityKey");
    expect(Array.from(new Uint8Array(found.credentialId))).toEqual([1, 2]);
    expect(found.seeds?.map((seed) => Array.from(new Uint8Array(seed)))).toEqual([
      Array(32).fill(7),
      Array(32).fill(7)
    ]);
  });

  it("tells no seeds when the sheet gave none", async () => {
    const { apple, native } = load("ios");
    native.signIn.mockResolvedValueOnce({ kind: "platform", credentialId: CREDENTIAL });

    const found = await apple.signInOnApple(ACCOUNT, {
      salts: SALTS,
      allowCredentials: [],
      securityKeyOnly: false
    });
    expect(found.seeds).toBeNull();
  });

  it("rejects with the native failure's code", async () => {
    const { apple, native } = load("ios");
    native.signIn.mockRejectedValueOnce(nativeError("cancelled"));

    await expect(
      apple.signInOnApple(ACCOUNT, { salts: SALTS, allowCredentials: [], securityKeyOnly: false })
    ).rejects.toMatchObject({ name: "SecurityKeyError", failure: "cancelled" });
  });

  it("refuses an answer of no known authenticator, or not in base64url", async () => {
    const { apple, native } = load("ios");
    native.signIn
      .mockResolvedValueOnce({ kind: "hybrid", credentialId: CREDENTIAL })
      .mockResolvedValueOnce({ kind: "platform", credentialId: "not base64url!" });
    const request = { salts: SALTS, allowCredentials: [], securityKeyOnly: false };

    await expect(apple.signInOnApple(ACCOUNT, request)).rejects.toMatchObject({
      failure: "failed"
    });
    await expect(apple.signInOnApple(ACCOUNT, request)).rejects.toMatchObject({
      failure: "failed"
    });
  });
});

describe("sameSeeds", () => {
  it("compares the seeds byte for byte", () => {
    const { apple } = load("ios");
    const a = [new Uint8Array([1, 2]).buffer, new Uint8Array([3]).buffer];
    expect(apple.sameSeeds(a, [new Uint8Array([1, 2]).buffer, new Uint8Array([3]).buffer])).toBe(
      true
    );
    expect(apple.sameSeeds(a, [new Uint8Array([1, 2]).buffer, new Uint8Array([4]).buffer])).toBe(
      false
    );
    expect(apple.sameSeeds(a, [new Uint8Array([1, 2]).buffer])).toBe(false);
  });
});
