import type * as PasskeyModule from "../lib/breez/passkey";
import type * as ProviderFake from "../../jest/breez-passkey-prf-provider";
import type * as Failures from "../lib/security-key/failures";
import * as signal from "../../jest/passkey-signal";

/*
 * The passkey flows through a security key the app talks to itself (src/lib/security-key/), as
 * PasskeyPrfProvider routes them: after the system's prompt when it gave no PRF (microG), and at
 * once when a key is plugged. The key's module is faked here; its own logic is tested in
 * security-key.test.ts.
 */

const BREEZ_SDK = "@breeztech/breez-sdk-spark-react-native";
const PASSKEY_PROVIDER = "@breeztech/breez-sdk-spark-react-native/passkey-prf-provider";
const SECURITY_KEY = "../lib/security-key/security-key";

const defaultSdkMock: unknown = jest.requireMock(BREEZ_SDK);
const defaultProviderMock: unknown = jest.requireMock(PASSKEY_PROVIDER);

const SALTS = ["4e594f415354525453414f594e", "Default"];
const KEY_CREDENTIAL = [5, 5];
/** The user handle the key's module drew for its passkey, fictitious. */
const KEY_USER_HANDLE = [0x4b, 0x45];

type Key = {
  available: boolean;
  plugged: boolean;
  signIn: jest.Mock;
  create: jest.Mock;
};

function load() {
  jest.resetModules();
  jest.doMock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { extra: { passkeyRpId: "passkeys.example.com" } } }
  }));
  const key: Key = { available: true, plugged: false, signIn: jest.fn(), create: jest.fn() };
  jest.doMock(SECURITY_KEY, () => ({
    securityKeysAvailable: () => key.available,
    usbSecurityKeyPresent: async () => key.plugged,
    signInOnSecurityKey: key.signIn,
    createOnSecurityKey: key.create
  }));
  /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
  const passkey = require("../lib/breez/passkey") as typeof PasskeyModule;
  const provider = require(PASSKEY_PROVIDER) as typeof ProviderFake;
  const failures = require("../lib/security-key/failures") as typeof Failures;
  /* eslint-enable @typescript-eslint/no-require-imports */
  provider.resetPlatform();
  // The key's seeds: the same passkey's PRF, whoever made the ceremony.
  const keySeeds = () => SALTS.map((salt) => toBuffer(provider.prfOutput(salt)));
  key.signIn.mockImplementation(async () => ({
    credentialId: toBuffer(new Uint8Array(KEY_CREDENTIAL)),
    seeds: keySeeds()
  }));
  key.create.mockImplementation(async () => ({
    credentialId: toBuffer(new Uint8Array(KEY_CREDENTIAL)),
    userId: toBuffer(new Uint8Array(KEY_USER_HANDLE)),
    seeds: keySeeds()
  }));
  return { ...passkey, provider, platform: provider.platform, key, failures };
}

function toBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

function bytes(buffer: ArrayBuffer | null | undefined): number[] {
  return buffer ? Array.from(new Uint8Array(buffer)) : [];
}

async function onAndroid(run: () => Promise<void>): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- same module graph
  const { Platform } = require("react-native") as typeof import("react-native");
  const android = jest.replaceProperty(Platform, "OS", "android");
  try {
    await run();
  } finally {
    android.restore();
  }
}

/** What microG answers to a security key's ceremony: no PRF. */
function noPrf(loaded: ReturnType<typeof load>) {
  return new loaded.provider.PasskeyPrfException("prfNotSupported", "PRF not supported");
}

/** A creation through the system's prompt that gave no PRF, of the passkey [7, 7]. */
function createdWithoutPrf(loaded: ReturnType<typeof load>): void {
  loaded.platform.createPasskey.mockImplementationOnce(async () => ({
    credential: {
      credentialId: new Uint8Array([7, 7]),
      userId: null,
      aaguid: null,
      backupEligible: false
    },
    seeds: null
  }));
}

afterEach(() => {
  jest.doMock(BREEZ_SDK, () => defaultSdkMock);
  jest.doMock(PASSKEY_PROVIDER, () => defaultProviderMock);
});

describe("after the system's prompt gave no PRF", () => {
  it("signs in with the key, the same wallet as the system's prompt gives", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));

    await onAndroid(async () => {
      const wallet = await loaded.signInWithPasskey(new Uint8Array([7, 7]).buffer);

      expect(wallet.seed).toEqual(expected.seed);
      expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
      const [account, request, options] = loaded.key.signIn.mock.calls[0];
      expect(account).toEqual({
        rpId: "passkeys.example.com",
        rpName: "sattle.me",
        userName: undefined
      });
      expect(request.salts).toEqual(SALTS);
      expect(request.allowCredentials.map(bytes)).toEqual([[7, 7]]);
      expect(options).toEqual({ reason: "fallback", quiet: [] });
    });
  });

  it("keeps the system's failure when the key's panel is cancelled", async () => {
    const loaded = load();
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));
    loaded.key.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });
    });
  });

  it("keeps the system's failure after a failure the key's panel told", async () => {
    const loaded = load();
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));
    loaded.key.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("pinBlocked"));

    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });
    });
  });

  it("never asks a key on iOS, nor with a binary built without the module", async () => {
    const loaded = load();
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));
    await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });

    loaded.key.available = false;
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));
    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });
    });
    expect(loaded.key.signIn).not.toHaveBeenCalled();
  });

  it("asks the key for no other failure of the system's prompt", async () => {
    const loaded = load();
    loaded.platform.deriveSeeds.mockRejectedValueOnce(
      new loaded.provider.PasskeyPrfException("userCancelled", "Cancelled")
    );

    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "cancelled" });
    });
    expect(loaded.key.signIn).not.toHaveBeenCalled();
  });

  it("creates the account's passkey on the key, replacing the one the system made", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    createdWithoutPrf(loaded);
    loaded.platform.deriveSeeds.mockRejectedValue(noPrf(loaded));

    await onAndroid(async () => {
      const wallet = await loaded.createPasskeyWallet(new Date(2026, 10, 28, 18, 44));

      expect(wallet.seed).toEqual(expected.seed);
      expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
      // The key's passkey's user handle, not the one of the passkey it replaces.
      expect(wallet.userHandle).toBe("4b45");
      const [account, request, options] = loaded.key.create.mock.calls[0];
      expect(account.userName).toBe("sattle.me 2026-11-28 18:44:00");
      expect(request.salts).toEqual(SALTS);
      expect(bytes(request.replaced)).toEqual([7, 7]);
      expect(options).toEqual({ reason: "fallback" });
    });
  });

  it("keeps the key's passkey to recover when its PRF could not be read", async () => {
    const loaded = load();
    createdWithoutPrf(loaded);
    loaded.platform.deriveSeeds.mockRejectedValue(noPrf(loaded));
    loaded.key.create.mockResolvedValueOnce({
      credentialId: toBuffer(new Uint8Array(KEY_CREDENTIAL)),
      userId: toBuffer(new Uint8Array(KEY_USER_HANDLE)),
      seeds: null
    });

    await onAndroid(async () => {
      const error = await loaded.createPasskeyWallet().catch((caught: unknown) => caught);
      expect(error).toMatchObject({ code: "createdNotDerived", userHandle: "4b45" });
      expect(bytes((error as { credentialId: ArrayBuffer }).credentialId)).toEqual(KEY_CREDENTIAL);
    });
  });

  it("replaces a passkey whose password manager does not recognize PRF, asking it nothing more", async () => {
    const loaded = load();
    const expected = await loaded.signInWithPasskey();
    signal.answerPasskeyCreations(async () => ({
      credentialId: new Uint8Array([7, 7]),
      prfSupported: false,
      outputs: []
    }));

    await onAndroid(async () => {
      const wallet = await loaded.createPasskeyWallet();

      expect(wallet.seed).toEqual(expected.seed);
      expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
      const [, request, options] = loaded.key.create.mock.calls[0];
      expect(bytes(request.replaced)).toEqual([7, 7]);
      expect(options).toEqual({ reason: "fallback" });
    });
    expect(loaded.platform.deriveSeeds).toHaveBeenCalledTimes(1);
    // The key's passkey replaced it: nothing left to report.
    expect(signal.unknownPasskeySignals()).toEqual([]);
  });

  it.each([
    ["no PRF when asserted", false],
    ["no PRF recognized at creation", true]
  ])(
    "tells the passkey made cannot give a wallet, and reports it, when the key's panel is cancelled (%s)",
    async (_case, unrecognized) => {
      const loaded = load();
      if (unrecognized) {
        signal.answerPasskeyCreations(async () => ({
          credentialId: new Uint8Array([7, 7]),
          prfSupported: false,
          outputs: []
        }));
      } else {
        createdWithoutPrf(loaded);
        loaded.platform.deriveSeeds.mockRejectedValue(noPrf(loaded));
      }
      loaded.key.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

      await onAndroid(async () => {
        await expect(
          loaded.createPasskeyWallet(new Date(2026, 10, 28, 18, 44))
        ).rejects.toMatchObject({
          code: "createdUnusable",
          passkeyName: "sattle.me 2026-11-28 18:44:00",
          credentialId: null
        });
      });
      expect(signal.unknownPasskeySignals()).toEqual([
        { rpId: "passkeys.example.com", credentialId: "0707" }
      ]);
    }
  );
});

describe("with a key plugged as the user taps", () => {
  it("signs in on the key, without the system's prompt", async () => {
    const loaded = load();
    loaded.key.plugged = true;

    await onAndroid(async () => {
      const wallet = await loaded.signInWithPasskey();

      expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
      expect(loaded.key.signIn.mock.calls[0][2]).toEqual({
        reason: "plugged",
        quiet: ["noCredential"]
      });
    });
    expect(loaded.platform.deriveSeeds).not.toHaveBeenCalled();
  });

  it("opens the system's prompt when the key has no passkey of the app", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    loaded.key.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("noCredential"));

    await onAndroid(async () => {
      const wallet = await loaded.signInWithPasskey();
      expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
    });
    expect(loaded.platform.deriveSeeds).toHaveBeenCalledTimes(1);
  });

  it("opens the system's prompt when the key's panel is cancelled (a headset, not a key)", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    loaded.key.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await onAndroid(async () => {
      const wallet = await loaded.signInWithPasskey();
      expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
    });
    expect(loaded.platform.deriveSeeds).toHaveBeenCalledTimes(1);
  });

  it("ends a failure the key's panel told, without the system's prompt", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    loaded.key.signIn.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("pinBlocked"));

    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "cancelled" });
    });
    expect(loaded.platform.deriveSeeds).not.toHaveBeenCalled();
  });

  it.each(["failed", "connectionLost", "uvInvalid"] as const)(
    "opens the system's prompt once the key's panel told an unexpected failure (%s)",
    async (failure) => {
      const loaded = load();
      loaded.key.plugged = true;
      loaded.key.signIn.mockRejectedValueOnce(
        new loaded.failures.SecurityKeyError(failure, failure, "ctap-27")
      );

      await onAndroid(async () => {
        const wallet = await loaded.signInWithPasskey();
        expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
      });
      expect(loaded.platform.deriveSeeds).toHaveBeenCalledTimes(1);
      expect(loaded.key.signIn).toHaveBeenCalledTimes(1);
    }
  );

  it("ends the sign-in when the key fails again after the system's prompt: no loop", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    loaded.key.signIn
      .mockRejectedValueOnce(new loaded.failures.SecurityKeyError("failed"))
      .mockRejectedValueOnce(new loaded.failures.SecurityKeyError("failed"));
    loaded.platform.deriveSeeds.mockRejectedValueOnce(noPrf(loaded));

    await onAndroid(async () => {
      await expect(loaded.signInWithPasskey()).rejects.toMatchObject({ code: "prfUnsupported" });
    });
    expect(loaded.platform.deriveSeeds).toHaveBeenCalledTimes(1);
    expect(loaded.key.signIn.mock.calls.map(([, , options]) => options.reason)).toEqual([
      "plugged",
      "fallback"
    ]);
  });

  it("creates through no system's prompt after an unexpected failure on the key", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    // A passkey may have been created on the key: never another one through the system.
    loaded.key.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("failed"));

    await onAndroid(async () => {
      await expect(loaded.createPasskeyWallet()).rejects.toMatchObject({ code: "cancelled" });
    });
    expect(loaded.platform.createPasskey).not.toHaveBeenCalled();
  });

  it("creates through the system's prompt when the key's panel is cancelled", async () => {
    const loaded = load();
    loaded.key.plugged = true;
    loaded.key.create.mockRejectedValueOnce(new loaded.failures.SecurityKeyError("cancelled"));

    await onAndroid(async () => {
      const wallet = await loaded.createPasskeyWallet();
      expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
    });
    expect(loaded.platform.createPasskey).toHaveBeenCalledTimes(1);
  });

  it("creates the passkey on the key, without the system's prompt", async () => {
    const loaded = load();
    loaded.key.plugged = true;

    await onAndroid(async () => {
      const wallet = await loaded.createPasskeyWallet();

      expect(bytes(wallet.credentialId)).toEqual(KEY_CREDENTIAL);
      expect(wallet.userHandle).toBe("4b45");
      const [, request, options] = loaded.key.create.mock.calls[0];
      expect(request.replaced).toBeNull();
      expect(options).toEqual({ reason: "plugged" });
    });
    expect(loaded.platform.createPasskey).not.toHaveBeenCalled();
  });
});
