import type * as PasskeyModule from "../lib/breez/passkey";
import type * as ProviderFake from "../../jest/breez-passkey-prf-provider";
import type * as SdkFake from "../../jest/breez-sdk";
import * as signal from "../../jest/passkey-signal";
import { passkeyUserName } from "../lib/breez/config";
import {
  ANDROID_POST_CREATE_GRACE_MS,
  IOS_POST_CREATE_GRACE_MS,
  PasskeyPrfProvider
} from "../lib/breez/prf-provider";

const BREEZ_SDK = "@breeztech/breez-sdk-spark-react-native";
const PASSKEY_PROVIDER = "@breeztech/breez-sdk-spark-react-native/passkey-prf-provider";

// See breez-status.test.ts: overrides of the SDK mock must be undone.
const defaultSdkMock: unknown = jest.requireMock(BREEZ_SDK);
const defaultProviderMock: unknown = jest.requireMock(PASSKEY_PROVIDER);

function loadPasskey(extra: Record<string, unknown> = { passkeyRpId: "passkeys.example.com" }) {
  jest.resetModules();
  jest.doMock("expo-constants", () => ({
    __esModule: true,
    default: { expoConfig: { extra } }
  }));
  /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
  const passkey = require("../lib/breez/passkey") as typeof PasskeyModule;
  // The instances passkey.ts gets when it requires them lazily (same module registry).
  const sdk = () => require(BREEZ_SDK) as typeof SdkFake;
  const provider = require(PASSKEY_PROVIDER) as typeof ProviderFake;
  /* eslint-enable @typescript-eslint/no-require-imports */
  provider.resetPlatform();
  return { ...passkey, sdk, provider, platform: provider.platform };
}

function bytes(buffer: ArrayBuffer | null | undefined): number[] {
  return buffer ? Array.from(new Uint8Array(buffer)) : [];
}

const SALTS = ["4e594f415354525453414f594e", "Default"];

/** Runs `run` as on Android (Platform of the module graph passkey.ts uses). */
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

/**
 * A creation whose platform did not evaluate PRF, of the passkey [7, 7]: its password manager
 * recognized PRF all the same (the app's module answers what the fake SDK's creation gives).
 */
function createdWithoutPrf(platform: ReturnType<typeof loadPasskey>["platform"]): void {
  platform.createPasskey.mockImplementationOnce(async () => ({
    credential: {
      credentialId: new Uint8Array([7, 7]),
      userId: null,
      aaguid: null,
      backupEligible: false
    },
    seeds: null
  }));
}

describe("passkeyUserName", () => {
  it("names each passkey after the local date and time of its creation, to the second", () => {
    expect(passkeyUserName(new Date(2026, 8, 30, 14, 32, 59))).toBe(
      "sattle.me 2026-09-30 14:32:59"
    );
    expect(passkeyUserName(new Date(2027, 0, 5, 9, 7))).toBe("sattle.me 2027-01-05 09:07:00");
  });
});

describe("createPasskeyWallet", () => {
  afterEach(() => {
    jest.doMock(BREEZ_SDK, () => defaultSdkMock);
    jest.doMock(PASSKEY_PROVIDER, () => defaultProviderMock);
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("creates a passkey on the RP of the build and derives its wallet in one prompt", async () => {
    const { createPasskeyWallet, platform, sdk } = loadPasskey();

    const wallet = await createPasskeyWallet(new Date(2026, 8, 30, 14, 32));

    // Through the app's module, which reads the password manager's PRF answer.
    const [creation] = signal.passkeyCreations();
    expect(creation).toEqual({
      os: "ios",
      rpId: "passkeys.example.com",
      userName: "sattle.me 2026-09-30 14:32:00",
      userHandle: expect.stringMatching(/^[0-9a-f]{32}$/),
      challenge: expect.stringMatching(/^[0-9a-f]{64}$/),
      excludeCredentials: [],
      salts: SALTS,
      // Each salt's UTF-8 bytes, as the SDK's assertions evaluate it.
      saltInputs: SALTS.map((salt) => Buffer.from(salt, "utf8").toString("hex"))
    });
    // PRF evaluated at creation (the fake SDK's answer): no assertion follows.
    expect(platform.createPasskey).toHaveBeenCalledWith([], SALTS);
    expect(platform.deriveSeeds).not.toHaveBeenCalled();
    expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
    // The user handle drawn for the passkey: a login never gives it.
    expect(wallet.userHandle).toBe(creation.userHandle);
    expect(wallet.seed).toEqual({
      tag: "Mnemonic",
      inner: { mnemonic: expect.stringMatching(/^mnemonic of /) }
    });
    const { instances } = sdk().PasskeyClient;
    const client = instances[instances.length - 1];
    // No Breez API key: nothing may reach the Nostr label store.
    expect(client.breezApiKey).toBeUndefined();
    expect(client.uniffiDestroy).toHaveBeenCalledTimes(1);
    expect(signal.unknownPasskeySignals()).toEqual([]);
  });

  it("creates the same way on Android, with the SDK's request", async () => {
    const { createPasskeyWallet, platform } = loadPasskey();

    await onAndroid(async () => {
      const wallet = await createPasskeyWallet(new Date(2026, 8, 30, 14, 32));

      const [creation] = signal.passkeyCreations();
      expect(creation).toMatchObject({
        os: "android",
        rpId: "passkeys.example.com",
        rpName: "sattle.me",
        userName: "sattle.me 2026-09-30 14:32:00",
        salts: SALTS
      });
      expect(platform.deriveSeeds).not.toHaveBeenCalled();
      expect(wallet.userHandle).toBe(creation.userHandle);
    });
  });

  it("gives the wallet that signing in with the same passkey gives", async () => {
    const { createPasskeyWallet, signInWithPasskey } = loadPasskey();

    const created = await createPasskeyWallet();
    const signedIn = await signInWithPasskey();

    expect(signedIn.seed).toEqual(created.seed);
    expect(signedIn.userHandle).toBeNull();
  });

  it("asserts the new passkey when the platform does not evaluate PRF at creation", async () => {
    const { createPasskeyWallet, signInWithPasskey, platform } = loadPasskey();
    const expected = await signInWithPasskey();
    platform.deriveSeeds.mockClear();
    createdWithoutPrf(platform);

    const wallet = await createPasskeyWallet();

    expect(platform.deriveSeeds).toHaveBeenCalledTimes(1);
    const [request] = platform.deriveSeeds.mock.calls[0];
    expect(request.salts).toEqual(SALTS);
    // Pinned to the new passkey.
    expect(request.allowCredentials?.map((id) => Array.from(id))).toEqual([[7, 7]]);
    expect(wallet.seed).toEqual(expected.seed);
    // The handle of the creation, not of the assertion that followed it.
    expect(wallet.userHandle).toBe(signal.passkeyCreations()[0].userHandle);
  });

  // The SDK waits so after its own creation (PostCreateGraceTracker), not after the app's module's.
  it("asserts the new passkey on iOS once 800 ms passed since its creation", async () => {
    jest.useFakeTimers();
    const { createPasskeyWallet, platform } = loadPasskey();
    createdWithoutPrf(platform);

    const pending = createPasskeyWallet();
    await jest.advanceTimersByTimeAsync(IOS_POST_CREATE_GRACE_MS - 1);
    expect(platform.deriveSeeds).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBeDefined();
    expect(platform.deriveSeeds).toHaveBeenCalledTimes(1);
  });

  it("asks again for the new passkey while Android does not list it yet, without a prompt", async () => {
    const { createPasskeyWallet, signInWithPasskey, platform, provider } = loadPasskey();
    const expected = await signInWithPasskey();
    platform.deriveSeeds.mockClear();
    createdWithoutPrf(platform);
    const notListed = new provider.PasskeyPrfException("noCredential", "No credential");
    platform.deriveSeeds.mockRejectedValueOnce(notListed).mockRejectedValueOnce(notListed);

    await onAndroid(async () => {
      const wallet = await createPasskeyWallet();

      expect(platform.deriveSeeds).toHaveBeenCalledTimes(3);
      for (const [request] of platform.deriveSeeds.mock.calls) {
        // Among this device's passkeys (the native module's default): a miss shows nothing.
        expect(request.preferImmediatelyAvailableCredentials).toBeNull();
        expect(request.allowCredentials?.map((id) => Array.from(id))).toEqual([[7, 7]]);
      }
      expect(wallet.seed).toEqual(expected.seed);
    });
  });

  // A security key is never among the passkeys of this device, where the platform first asks.
  it("offers the new passkey on a security key once Android's grace is over", async () => {
    jest.useFakeTimers();
    const { createPasskeyWallet, platform, provider } = loadPasskey();
    createdWithoutPrf(platform);
    platform.deriveSeeds.mockImplementation(async (request) => {
      if (request.preferImmediatelyAvailableCredentials !== false) {
        throw new provider.PasskeyPrfException("noCredential", "No credential");
      }
      return { seeds: request.salts.map(provider.prfOutput), credentialId: new Uint8Array([7, 7]) };
    });

    await onAndroid(async () => {
      const pending = createPasskeyWallet();
      await jest.advanceTimersByTimeAsync(ANDROID_POST_CREATE_GRACE_MS - 100);
      const { calls } = platform.deriveSeeds.mock;
      expect(calls.length).toBeGreaterThan(10);
      expect(calls.every(([r]) => r.preferImmediatelyAvailableCredentials === null)).toBe(true);

      await jest.advanceTimersByTimeAsync(200);
      await expect(pending).resolves.toBeDefined();
      const [last] = calls[calls.length - 1];
      expect(last.preferImmediatelyAvailableCredentials).toBe(false);
      expect(last.allowCredentials?.map((id) => Array.from(id))).toEqual([[7, 7]]);
    });
  });

  it("asks once for the new passkey on iOS, which offers no security key", async () => {
    const { createPasskeyWallet, platform, provider } = loadPasskey();
    createdWithoutPrf(platform);
    platform.deriveSeeds.mockRejectedValueOnce(
      new provider.PasskeyPrfException("noCredential", "No credential")
    );

    const error = await createPasskeyWallet().catch((e: unknown) => e);

    expect(platform.deriveSeeds).toHaveBeenCalledTimes(1);
    expect(error).toMatchObject({ name: "PasskeyError", code: "createdNotDerived" });
  });

  it("does not ask again on Android when the new passkey failed otherwise", async () => {
    const { createPasskeyWallet, platform, provider } = loadPasskey();
    createdWithoutPrf(platform);
    platform.deriveSeeds.mockRejectedValueOnce(
      new provider.PasskeyPrfException("userCancelled", "Cancelled")
    );

    await onAndroid(async () => {
      const error = await createPasskeyWallet().catch((e: unknown) => e);

      expect(platform.deriveSeeds).toHaveBeenCalledTimes(1);
      expect(error).toMatchObject({ name: "PasskeyError", code: "createdNotDerived" });
    });
  });

  it.each([["ios"], ["android"]] as const)(
    "tells at once a password manager that does not recognize PRF, its passkey named (%s)",
    async (os) => {
      const { createPasskeyWallet, platform } = loadPasskey();
      signal.answerPasskeyCreations(async () => ({
        credentialId: new Uint8Array([7, 7]),
        prfSupported: false,
        outputs: []
      }));
      const run = async () => {
        const error = await createPasskeyWallet(new Date(2026, 11, 16, 13, 20, 5)).catch(
          (e: unknown) => e
        );

        // A single prompt: its passkey can never give a PRF output, nothing to ask it.
        expect(platform.deriveSeeds).not.toHaveBeenCalled();
        expect(platform.createPasskey).not.toHaveBeenCalled();
        expect(error).toMatchObject({
          name: "PasskeyError",
          code: "createdUnusable",
          passkeyName: "sattle.me 2026-12-16 13:20:05",
          // Nothing to finish with: the next tap creates another passkey.
          credentialId: null
        });
        // Reported as unknown to the device's password managers.
        expect(signal.unknownPasskeySignals()).toEqual([
          { rpId: "passkeys.example.com", credentialId: "0707" }
        ]);
      };
      if (os === "android") await onAndroid(run);
      else await run();
    }
  );

  it("says so when the password manager of the created passkey gives no PRF when asserted", async () => {
    const { createPasskeyWallet, platform, provider } = loadPasskey();
    createdWithoutPrf(platform);
    platform.deriveSeeds.mockRejectedValueOnce(
      new provider.PasskeyPrfException("prfNotSupported", "PRF not supported by authenticator")
    );

    const error = await createPasskeyWallet(new Date(2026, 11, 16, 13, 20, 5)).catch(
      (e: unknown) => e
    );

    // Signing in with that passkey would fail the same way: nothing to recover with it.
    expect(error).toMatchObject({
      name: "PasskeyError",
      code: "createdUnusable",
      passkeyName: "sattle.me 2026-12-16 13:20:05",
      credentialId: null
    });
    expect(signal.unknownPasskeySignals()).toEqual([
      { rpId: "passkeys.example.com", credentialId: "0707" }
    ]);
  });

  it("never rejects for the report of an unusable passkey: its failure is noted", async () => {
    const { createPasskeyWallet } = loadPasskey();
    signal.answerPasskeyCreations(async () => ({
      credentialId: new Uint8Array([7, 7]),
      prfSupported: false,
      outputs: []
    }));
    signal.answerPasskeySignals(() => Promise.reject(new Error("Refused")));

    await expect(createPasskeyWallet()).rejects.toMatchObject({ code: "createdUnusable" });
    expect(signal.unknownPasskeySignals()).toHaveLength(1);
  });

  it.each([
    ["dismissed", "ERR_PASSKEY_CANCELLED", 1_000, "cancelled"],
    ["closed on its timeout", "ERR_PASSKEY_CANCELLED", 55_000, "timedOut"],
    ["refused for a passkey already there", "ERR_PASSKEY_EXISTS", 1_000, "alreadyExists"],
    ["failed", "ERR_PASSKEY_FAILED", 1_000, "failed"]
  ])("tells a creation %s", async (_case, nativeCode, elapsed, code) => {
    const { createPasskeyWallet, platform } = loadPasskey();
    let clock = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => clock);
    signal.answerPasskeyCreations(async () => {
      clock += elapsed;
      throw Object.assign(new Error("Native"), { code: nativeCode });
    });

    const error = await createPasskeyWallet().catch((e: unknown) => e);

    // No passkey was made: none to finish with, none to report.
    expect(error).toMatchObject({ name: "PasskeyError", code, credentialId: null });
    expect(platform.deriveSeeds).not.toHaveBeenCalled();
    expect(signal.unknownPasskeySignals()).toEqual([]);
  });

  it("tells a creation no password manager offered to save on Android: nothing to finish", async () => {
    // No security key module in this binary: the message alone.
    const { createPasskeyWallet, platform } = loadPasskey();
    signal.answerPasskeyCreations(async () => {
      throw signal.noPasskeyProvider();
    });

    await onAndroid(async () => {
      const error = await createPasskeyWallet(new Date(2026, 11, 16, 13, 20)).catch(
        (e: unknown) => e
      );

      // No passkey was made: none to finish with, to name nor to report.
      expect(error).toMatchObject({
        name: "PasskeyError",
        code: "noProvider",
        credentialId: null,
        passkeyName: null
      });
    });
    expect(signal.passkeyCreations()).toHaveLength(1);
    expect(platform.deriveSeeds).not.toHaveBeenCalled();
    expect(signal.unknownPasskeySignals()).toEqual([]);
  });

  it("does not create a passkey where passkeys are not supported", async () => {
    const { createPasskeyWallet, platform } = loadPasskey();
    platform.isSupported.mockResolvedValueOnce(false);

    await expect(createPasskeyWallet()).rejects.toMatchObject({
      name: "PasskeyError",
      code: "unsupported"
    });
    expect(platform.createPasskey).not.toHaveBeenCalled();
    expect(signal.passkeyCreations()).toEqual([]);
  });

  // Breez SDK 0.32.0: on iOS its JavaScript calls the native check with one argument of two, and
  // the app aborted (SIGABRT) on both buttons. The system checks the association in the ceremony.
  it("never asks the native module for the domain association", async () => {
    const { createPasskeyWallet, signInWithPasskey, platform } = loadPasskey();

    await expect(createPasskeyWallet()).resolves.toBeDefined();
    await expect(signInWithPasskey()).resolves.toBeDefined();

    expect(platform.checkDomainAssociation).not.toHaveBeenCalled();
  });

  describe("in a binary without the app's creation", () => {
    beforeEach(() => signal.setPasskeyCreationSupported(false));

    it("creates the passkey through the SDK, as before", async () => {
      const { createPasskeyWallet, provider, platform } = loadPasskey();

      const wallet = await createPasskeyWallet(new Date(2026, 8, 30, 14, 32));

      expect(signal.passkeyCreations()).toEqual([]);
      expect(provider.PasskeyProvider).toHaveBeenCalledWith({
        rpId: "passkeys.example.com",
        rpName: "sattle.me",
        userName: "sattle.me 2026-09-30 14:32:00",
        userDisplayName: "sattle.me 2026-09-30 14:32:00"
      });
      expect(platform.createPasskey).toHaveBeenCalledWith([], SALTS);
      // The user handle the SDK's provider drew.
      expect(wallet.userHandle).toBe("0909");
    });

    it("asserts its passkey at once: the SDK waits itself after its own creation", async () => {
      const { createPasskeyWallet, platform } = loadPasskey();
      createdWithoutPrf(platform);
      const started = Date.now();

      await createPasskeyWallet();

      expect(platform.deriveSeeds).toHaveBeenCalledTimes(1);
      expect(Date.now() - started).toBeLessThan(IOS_POST_CREATE_GRACE_MS);
    });

    it("tells a creation without any password manager as a failure, as before (Android)", async () => {
      // The SDK says it as any failure of the system's creation: only the app's module tells it.
      const { createPasskeyWallet, platform, provider } = loadPasskey();
      platform.createPasskey.mockRejectedValueOnce(
        new provider.PasskeyPrfException("unknown", "No create options available.")
      );

      await onAndroid(async () => {
        await expect(createPasskeyWallet()).rejects.toMatchObject({
          code: "failed",
          credentialId: null
        });
      });
    });

    it("reports a domain the system finds not associated during the ceremony", async () => {
      const { createPasskeyWallet, platform, provider } = loadPasskey();
      platform.createPasskey.mockRejectedValueOnce(
        new provider.PasskeyPrfException("configuration", "Not associated")
      );

      await expect(createPasskeyWallet()).rejects.toMatchObject({ code: "notAssociated" });
    });

    it("cannot report the unusable passkey of a password manager without PRF", async () => {
      const { createPasskeyWallet, platform, provider } = loadPasskey();
      createdWithoutPrf(platform);
      platform.deriveSeeds.mockRejectedValueOnce(
        new provider.PasskeyPrfException("prfNotSupported", "PRF not supported by authenticator")
      );

      await expect(createPasskeyWallet()).rejects.toMatchObject({ code: "createdUnusable" });
      expect(signal.unknownPasskeySignals()).toEqual([]);
    });
  });

  it("reports a failure after the creation with the passkey to sign in with", async () => {
    const { createPasskeyWallet, platform, provider } = loadPasskey();
    createdWithoutPrf(platform);
    platform.deriveSeeds.mockRejectedValueOnce(
      new provider.PasskeyPrfException("userCancelled", "Cancelled")
    );

    const error = await createPasskeyWallet().catch((e: unknown) => e);

    expect(error).toMatchObject({ name: "PasskeyError", code: "createdNotDerived" });
    expect(bytes((error as { credentialId: ArrayBuffer }).credentialId)).toEqual([7, 7]);
    // Its user handle too: signing in with it later does not give it.
    expect(error).toMatchObject({ userHandle: signal.passkeyCreations()[0].userHandle });
    expect(signal.unknownPasskeySignals()).toEqual([]);
  });

  it("reports passkeys as unsupported when the native library is missing", async () => {
    jest.doMock(BREEZ_SDK, () => {
      throw new Error("BreezSdkSparkReactNative could not be found");
    });
    const { createPasskeyWallet } = loadPasskey();

    await expect(createPasskeyWallet()).rejects.toMatchObject({ code: "unsupported" });
  });

  it("refuses a build without passkey domain", async () => {
    const { createPasskeyWallet } = loadPasskey({});

    await expect(createPasskeyWallet()).rejects.toMatchObject({ code: "notConfigured" });
  });
});

describe("signInWithPasskey", () => {
  afterEach(() => {
    jest.doMock(BREEZ_SDK, () => defaultSdkMock);
  });

  it("lets the system offer any passkey of the app, without creating one", async () => {
    const { signInWithPasskey, platform, provider } = loadPasskey();

    const wallet = await signInWithPasskey();

    expect(provider.PasskeyProvider).toHaveBeenCalledWith(
      expect.objectContaining({ rpId: "passkeys.example.com", userName: undefined })
    );
    expect(platform.createPasskey).not.toHaveBeenCalled();
    expect(platform.deriveSeeds).toHaveBeenCalledWith({
      salts: SALTS,
      allowCredentials: [],
      // The provider's default: passkeys available on this device.
      preferImmediatelyAvailableCredentials: null
    });
    expect(bytes(wallet.credentialId)).toEqual([1, 2, 3, 4]);
  });

  it("offers security keys and other devices' passkeys on Android", async () => {
    const { signInWithPasskey, platform } = loadPasskey();

    await onAndroid(async () => {
      await signInWithPasskey();
      await signInWithPasskey(new Uint8Array([7, 7]).buffer);
    });

    expect(
      platform.deriveSeeds.mock.calls.map(([r]) => r.preferImmediatelyAvailableCredentials)
    ).toEqual([false, false]);
  });

  // On Android the system's prompt puts the app in the background: the app's lock must not take
  // it for its holder leaving (src/lib/system-ui.ts), at a sign-in as at a creation.
  it("shows its prompt as a trip of the system's for the app's lock", async () => {
    const { signInWithPasskey, createPasskeyWallet, platform, provider } = loadPasskey();
    /* eslint-disable @typescript-eslint/no-require-imports -- the module graph passkey.ts uses */
    const systemUi = require("../lib/system-ui") as typeof import("../lib/system-ui");
    const { Platform } = require("react-native") as typeof import("react-native");
    /* eslint-enable @typescript-eslint/no-require-imports */
    const android = jest.replaceProperty(Platform, "OS", "android");
    try {
      const during: ReturnType<typeof systemUi.leavingForSystemUi>[] = [];
      platform.deriveSeeds.mockImplementationOnce(async (request) => {
        during.push(systemUi.leavingForSystemUi());
        return {
          seeds: request.salts.map(provider.prfOutput),
          credentialId: provider.CREDENTIAL_ID
        };
      });
      await signInWithPasskey();
      platform.createPasskey.mockImplementationOnce(async (_excluded, salts) => {
        during.push(systemUi.leavingForSystemUi());
        return {
          credential: {
            credentialId: provider.CREDENTIAL_ID,
            userId: new Uint8Array([9, 9]),
            aaguid: null,
            backupEligible: true
          },
          seeds: salts.map(provider.prfOutput)
        };
      });
      await createPasskeyWallet();
      expect(during).toEqual(["trip", "trip"]);
      expect(systemUi.leavingForSystemUi()).toBeNull();
    } finally {
      android.restore();
    }
  });

  it("signs in with the given passkey", async () => {
    const { signInWithPasskey, platform } = loadPasskey();

    await signInWithPasskey(new Uint8Array([7, 7]).buffer);

    const [request] = platform.deriveSeeds.mock.calls[0];
    expect(request.allowCredentials?.map((id) => Array.from(id))).toEqual([[7, 7]]);
  });

  it.each([
    ["userCancelled", "cancelled"],
    ["userTimedOut", "timedOut"],
    ["prfNotSupported", "prfUnsupported"],
    ["noCredential", "noCredential"],
    ["configuration", "notAssociated"],
    ["credentialAlreadyExists", "alreadyExists"],
    ["authenticationFailed", "failed"],
    ["prfEvaluationFailed", "failed"],
    ["unknown", "failed"]
  ])("maps the provider error %s to %s", async (providerCode, code) => {
    const { signInWithPasskey, platform, provider } = loadPasskey();
    platform.deriveSeeds.mockRejectedValueOnce(
      new provider.PasskeyPrfException(providerCode, "Native error")
    );

    // An SDK error, not a panic: the SDK got a PrfProviderError from the provider.
    await expect(signInWithPasskey()).rejects.toMatchObject({
      name: "PasskeyError",
      code,
      cause: { tag: "Prf" }
    });
  });

  it("hands the SDK an error it can take when the native module fails unexpectedly", async () => {
    const { signInWithPasskey, platform } = loadPasskey();
    platform.deriveSeeds.mockRejectedValueOnce(new Error("Passkey PRF native module failed"));

    await expect(signInWithPasskey()).rejects.toMatchObject({
      code: "failed",
      cause: { tag: "Prf", inner: [{ tag: "Generic" }] }
    });
  });
});

describe("PasskeyPrfProvider.deriveSeeds", () => {
  // The bindings' DeriveSeedsOutput carries the user handle of the passkey asserted (0.32.0).
  it("gives the bindings the user handle of the passkey the platform asserted, if any", async () => {
    const { sdk, provider } = loadPasskey();
    const prf = new PasskeyPrfProvider(
      sdk() as never,
      provider as never,
      new provider.PasskeyProvider({}) as never,
      { rpId: "example.com", rpName: "sattle.me", userName: undefined }
    );
    const request = {
      salts: ["salt"],
      allowCredentials: [],
      preferImmediatelyAvailableCredentials: false
    };

    const output = await prf.deriveSeeds(request);

    expect(bytes(output.credentialId)).toEqual([1, 2, 3, 4]);
    expect(bytes(output.userId)).toEqual([9, 9]);
    provider.platform.deriveSeeds.mockImplementationOnce(async () => ({
      seeds: [new Uint8Array(32)],
      credentialId: new Uint8Array([7])
    }));
    expect((await prf.deriveSeeds(request)).userId).toBeUndefined();
  });
});

describe("PasskeyPrfProvider.createPasskey", () => {
  it("gives the bindings undefined, never null, for what the platform did not report", async () => {
    const { sdk, provider } = loadPasskey();
    const prf = new PasskeyPrfProvider(
      sdk() as never,
      provider as never,
      new provider.PasskeyProvider({}) as never,
      { rpId: "example.com", rpName: "sattle.me", userName: undefined }
    );
    provider.platform.createPasskey.mockImplementationOnce(async () => ({
      credential: {
        credentialId: new Uint8Array([7]),
        userId: null,
        aaguid: null,
        backupEligible: null
      },
      seeds: null
    }));

    const output = await prf.createPasskey([new Uint8Array([5]).buffer], ["salt"]);

    expect(provider.platform.createPasskey).toHaveBeenCalledWith([new Uint8Array([5])], ["salt"]);
    expect(output).toEqual({
      credential: {
        credentialId: new Uint8Array([7]).buffer,
        userId: undefined,
        aaguid: undefined,
        backupEligible: undefined
      },
      seeds: undefined
    });
  });
});
