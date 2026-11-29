import type * as PasskeyModule from "../lib/breez/passkey";
import type * as ProviderFake from "../../jest/breez-passkey-prf-provider";
import type * as Apple from "../lib/security-key/apple";
import type * as Failures from "../lib/security-key/failures";

/*
 * The passkey flows through the system's sheet that also offers a security key (iOS 26.4 and later,
 * src/lib/security-key/apple.ts), as PasskeyPrfProvider routes them: a security key's seeds count
 * only when two of its readings agree; a passkey of the device whose PRF came incomplete is
 * asserted again through the SDK. The sheet's native module is faked here.
 */

const BREEZ_SDK = "@breeztech/breez-sdk-spark-react-native";
const PASSKEY_PROVIDER = "@breeztech/breez-sdk-spark-react-native/passkey-prf-provider";
const APPLE = "../lib/security-key/apple";

const defaultSdkMock: unknown = jest.requireMock(BREEZ_SDK);
const defaultProviderMock: unknown = jest.requireMock(PASSKEY_PROVIDER);

const SALTS = ["4e594f415354525453414f594e", "Default"];
const KEY_CREDENTIAL = [5, 5];
const DEVICE_CREDENTIAL = [7, 7];

function load() {
  jest.resetModules();
  jest.doMock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { extra: { passkeyRpId: "passkeys.example.com" } } }
  }));
  const apple = { available: false, signIn: jest.fn(), create: jest.fn() };
  jest.doMock(APPLE, () => ({
    appleSecurityKeysAvailable: () => apple.available,
    createOnApple: apple.create,
    signInOnApple: apple.signIn,
    sameSeeds: jest.requireActual<typeof Apple>(APPLE).sameSeeds
  }));
  /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
  const passkey = require("../lib/breez/passkey") as typeof PasskeyModule;
  const provider = require(PASSKEY_PROVIDER) as typeof ProviderFake;
  const failures = require("../lib/security-key/failures") as typeof Failures;
  /* eslint-enable @typescript-eslint/no-require-imports */
  provider.resetPlatform();
  // The same passkey's PRF, whoever made the ceremony.
  const seeds = () => SALTS.map((salt) => toBuffer(provider.prfOutput(salt)));
  const onKey = (credential = KEY_CREDENTIAL) => ({
    kind: "securityKey" as const,
    credentialId: toBuffer(new Uint8Array(credential)),
    seeds: seeds()
  });
  return { ...passkey, provider, platform: provider.platform, apple, failures, seeds, onKey };
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

function bytes(buffer: ArrayBuffer | null | undefined): number[] {
  return buffer ? Array.from(new Uint8Array(buffer)) : [];
}

afterEach(() => {
  jest.doMock(BREEZ_SDK, () => defaultSdkMock);
  jest.doMock(PASSKEY_PROVIDER, () => defaultProviderMock);
});

describe("signing in through the system's sheet (iOS 26.4 and later)", () => {
  it("opens the same wallet with a security key, read twice", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    loaded.apple.available = true;
    loaded.apple.signIn.mockResolvedValue(loaded.onKey());

    const wallet = await loaded.signInWithPasskey(new Uint8Array(KEY_CREDENTIAL).buffer);

    expect(wallet.seed).toEqual(expected.seed);
    expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
    const [[account, first], [, second]] = loaded.apple.signIn.mock.calls;
    expect(account).toEqual({ rpId: "passkeys.example.com" });
    expect(first).toMatchObject({ salts: SALTS, securityKeyOnly: false });
    // The second reading: the key alone, pinned to the passkey the first one found.
    expect(second.securityKeyOnly).toBe(true);
    expect(second.allowCredentials.map(bytes)).toEqual([KEY_CREDENTIAL]);
  });

  it("opens no wallet when two readings of the key disagree", async () => {
    const loaded = load();
    loaded.apple.available = true;
    const other = loaded.onKey();
    other.seeds = [toBuffer(new Uint8Array(32).fill(1)), toBuffer(new Uint8Array(32).fill(2))];
    loaded.apple.signIn.mockResolvedValueOnce(loaded.onKey()).mockResolvedValueOnce(other);

    await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "failed" });
  });

  it("tells a key that gave no PRF", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.signIn.mockResolvedValueOnce({ ...loaded.onKey(), seeds: null });

    await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });
    expect(loaded.apple.signIn).toHaveBeenCalledTimes(1);
  });

  it("takes a passkey of the device at once, without the SDK's prompt", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    loaded.platform.deriveSeeds.mockClear();
    loaded.apple.available = true;
    loaded.apple.signIn.mockResolvedValueOnce({
      ...loaded.onKey(DEVICE_CREDENTIAL),
      kind: "platform"
    });

    const wallet = await loaded.signInWithPasskey();

    expect(wallet.seed).toEqual(expected.seed);
    expect(loaded.apple.signIn).toHaveBeenCalledTimes(1);
    expect(loaded.platform.deriveSeeds).not.toHaveBeenCalled();
  });

  it("asserts again through the SDK, pinned, a passkey of the device whose PRF came incomplete", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.signIn.mockResolvedValueOnce({
      kind: "platform",
      credentialId: toBuffer(new Uint8Array(DEVICE_CREDENTIAL)),
      seeds: null
    });

    await loaded.signInWithPasskey();

    const [request] = loaded.platform.deriveSeeds.mock.calls.at(-1) as [
      { allowCredentials: Uint8Array[] }
    ];
    expect(request.allowCredentials.map((id) => Array.from(id))).toEqual([DEVICE_CREDENTIAL]);
  });

  it("opens the SDK's prompt when the sheet fails without saying why", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    loaded.apple.available = true;
    loaded.apple.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("failed"));

    const wallet = await loaded.signInWithPasskey();

    expect(wallet.seed).toEqual(expected.seed);
    expect(loaded.apple.signIn).toHaveBeenCalledTimes(1);
  });

  it("tells no passkey found", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("noCredential"));

    await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "noCredential" });
  });

  it("ends a cancelled sheet as a cancel", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "cancelled" });
    expect(loaded.platform.deriveSeeds).not.toHaveBeenCalled();
  });
});

describe("creating through the system's sheet (iOS 26.4 and later)", () => {
  it("creates on a security key, its PRF at creation confirmed by a reading", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    loaded.apple.available = true;
    loaded.apple.create.mockResolvedValueOnce(loaded.onKey());
    loaded.apple.signIn.mockResolvedValueOnce(loaded.onKey());

    const wallet = await loaded.createPasskeyWallet();

    expect(wallet.seed).toEqual(expected.seed);
    expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
    expect(loaded.apple.create.mock.calls[0][1].salts).toEqual(SALTS);
    expect(loaded.apple.signIn).toHaveBeenCalledTimes(1);
    expect(loaded.platform.createPasskey).not.toHaveBeenCalled();
  });

  it("reads the key twice when it gave no PRF at creation", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockResolvedValueOnce({ ...loaded.onKey(), seeds: null });
    loaded.apple.signIn.mockResolvedValue(loaded.onKey());

    await loaded.createPasskeyWallet();

    expect(loaded.apple.signIn).toHaveBeenCalledTimes(2);
  });

  it("keeps the key's passkey to recover when its readings disagree", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockResolvedValueOnce(loaded.onKey());
    loaded.apple.signIn.mockResolvedValueOnce({
      ...loaded.onKey(),
      seeds: [toBuffer(new Uint8Array(32).fill(1)), toBuffer(new Uint8Array(32).fill(2))]
    });

    const error = await loaded.createPasskeyWallet().catch((caught: unknown) => caught);
    expect(error).toMatchObject({ code: "createdNotDerived" });
    expect(bytes((error as { credentialId: ArrayBuffer }).credentialId)).toEqual(KEY_CREDENTIAL);
  });

  it("keeps the key's passkey to recover when its reading is cancelled", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockResolvedValueOnce({ ...loaded.onKey(), seeds: null });
    loaded.apple.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await expect(loaded.createPasskeyWallet()).rejects.toMatchObject({ code: "createdNotDerived" });
  });

  it("takes a passkey of the device with its PRF at creation", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockResolvedValueOnce({
      ...loaded.onKey(DEVICE_CREDENTIAL),
      kind: "platform"
    });

    const wallet = await loaded.createPasskeyWallet();

    expect(bytes(wallet.credentialId)).toEqual(DEVICE_CREDENTIAL);
    expect(loaded.apple.signIn).not.toHaveBeenCalled();
  });

  it("creates through the SDK's prompt when the sheet fails without saying why", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("failed"));

    await loaded.createPasskeyWallet();

    expect(loaded.platform.createPasskey).toHaveBeenCalledTimes(1);
  });

  it("tells a passkey of the account already on the key", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("excluded"));

    await expect(loaded.createPasskeyWallet()).rejects.toMatchObject({ code: "alreadyExists" });
  });

  it("asserts a passkey of the device again after the SDK's wait when its PRF came incomplete", async () => {
    jest.useFakeTimers();
    try {
      const loaded = load();
      loaded.apple.available = true;
      loaded.apple.create.mockResolvedValueOnce({
        kind: "platform",
        credentialId: toBuffer(new Uint8Array(DEVICE_CREDENTIAL)),
        seeds: null
      });

      const creation = loaded.createPasskeyWallet();
      await jest.advanceTimersByTimeAsync(799);
      expect(loaded.platform.deriveSeeds).not.toHaveBeenCalled();
      await jest.advanceTimersByTimeAsync(1);
      await creation;

      const [request] = loaded.platform.deriveSeeds.mock.calls[0] as [
        { allowCredentials: Uint8Array[] }
      ];
      expect(request.allowCredentials.map((id) => Array.from(id))).toEqual([DEVICE_CREDENTIAL]);
    } finally {
      jest.useRealTimers();
    }
  });

  it("creates nothing when the sheet is cancelled", async () => {
    const loaded = load();
    loaded.apple.available = true;
    loaded.apple.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await expect(loaded.createPasskeyWallet()).rejects.toMatchObject({ code: "cancelled" });
    expect(loaded.platform.createPasskey).not.toHaveBeenCalled();
  });
});
