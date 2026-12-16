import type * as NameModule from "@/features/account/passkey-name";
import type * as SignalModule from "@/lib/breez/passkey-signal";
import type * as SignalWebModule from "@/lib/breez/passkey-signal.web";
import type * as LogModule from "@/lib/log/log";

import * as fake from "../../jest/passkey-signal";

/** A fictitious user handle: the Breez SDK draws 16 random bytes. */
const HANDLE = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
/** The same bytes in unpadded base64url, as WebAuthn's JSON writes them. */
const HANDLE_BASE64URL = "Dx4tPEtaaXiHlqW0w9Lh8A";

/**
 * The modules loaded afresh, on a build whose RP ID is `rpId` (none: undefined), with `native` as
 * the app's module (null: absent from the binary; by default the fake of jest/passkey-signal.ts).
 */
function load(options: { rpId?: string; native?: unknown } = {}) {
  const rpId = "rpId" in options ? options.rpId : "passkeys.example.com";
  let loaded!: {
    native: typeof SignalModule;
    web: typeof SignalWebModule;
    name: typeof NameModule;
    log: typeof LogModule;
    fake: typeof fake;
  };
  jest.isolateModules(() => {
    jest.doMock("expo-constants", () => ({
      __esModule: true,
      default: { expoConfig: { extra: rpId === undefined ? {} : { passkeyRpId: rpId } } }
    }));
    /* eslint-disable @typescript-eslint/no-require-imports -- fresh module graph per test */
    if ("native" in options) {
      jest.doMock("expo", () => ({ requireOptionalNativeModule: () => options.native }));
    }
    loaded = {
      native: require("@/lib/breez/passkey-signal") as typeof SignalModule,
      web: require("@/lib/breez/passkey-signal.web") as typeof SignalWebModule,
      name: require("@/features/account/passkey-name") as typeof NameModule,
      log: require("@/lib/log/log") as typeof LogModule,
      fake
    };
    /* eslint-enable @typescript-eslint/no-require-imports */
  });
  return loaded;
}

afterEach(() => {
  jest.dontMock("expo");
  jest.dontMock("expo-constants");
  jest.useRealTimers();
  delete (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential;
});

describe("signalPasskeyName (apps)", () => {
  it("reports the new name of the passkey of the handle, for the RP ID of the build", async () => {
    const { native, fake } = load();

    await expect(native.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe("sent");

    expect(fake.passkeySignals()).toEqual([
      { rpId: "passkeys.example.com", userHandle: HANDLE, name: "Fine Bakery" }
    ]);
  });

  it("sends nothing on an OS without the API, nor from a binary without the module", async () => {
    const { native, fake } = load();
    fake.answerPasskeySignals(async () => false);
    await expect(native.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe("unsupported");

    const without = load({ native: null });
    await expect(without.native.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe(
      "unsupported"
    );
  });

  it("rejects when the platform refuses the report, or does not answer in time", async () => {
    const { native, fake } = load();
    fake.answerPasskeySignals(() => Promise.reject(new Error("Refused")));
    await expect(native.signalPasskeyName(HANDLE, "Fine Bakery")).rejects.toThrow("Refused");

    jest.useFakeTimers();
    fake.answerPasskeySignals(() => new Promise<boolean>(() => undefined));
    const pending = native.signalPasskeyName(HANDLE, "Fine Bakery");
    const outcome = expect(pending).rejects.toThrow("did not take the passkey's new name in time");
    await jest.advanceTimersByTimeAsync(native.PASSKEY_SIGNAL_TIMEOUT_MS);
    await outcome;
  });

  it("sends nothing from a build without RP ID", async () => {
    const { native, fake } = load({ rpId: undefined });

    await expect(native.signalPasskeyName(HANDLE, "Fine Bakery")).rejects.toMatchObject({
      name: "PasskeyError",
      code: "notConfigured"
    });
    expect(fake.passkeySignals()).toEqual([]);
  });
});

describe("signalPasskeyName (web)", () => {
  function browserApi(call: (options: CurrentUserDetailsOptions) => Promise<void>) {
    const signalCurrentUserDetails = jest.fn(call);
    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {
      signalCurrentUserDetails
    };
    return signalCurrentUserDetails;
  }

  it("asks the browser, the handle in base64url and the name as both names", async () => {
    const { web } = load();
    const signal = browserApi(async () => undefined);

    await expect(web.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe("sent");

    expect(signal).toHaveBeenCalledWith({
      rpId: "passkeys.example.com",
      userId: HANDLE_BASE64URL,
      name: "Fine Bakery",
      displayName: "Fine Bakery"
    });
  });

  it("sends nothing from a browser without the API (Firefox) or without WebAuthn", async () => {
    const { web } = load();
    await expect(web.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe("unsupported");

    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {};
    await expect(web.signalPasskeyName(HANDLE, "Fine Bakery")).resolves.toBe("unsupported");
  });

  it("rejects when the browser refuses the report, or never settles it", async () => {
    const { web } = load();
    browserApi(() => Promise.reject(new DOMException("Not this origin's", "SecurityError")));
    await expect(web.signalPasskeyName(HANDLE, "Fine Bakery")).rejects.toThrow("Not this origin's");

    jest.useFakeTimers();
    browserApi(() => new Promise<void>(() => undefined));
    const pending = web.signalPasskeyName(HANDLE, "Fine Bakery");
    const outcome = expect(pending).rejects.toThrow("did not take the passkey's new name in time");
    await jest.advanceTimersByTimeAsync(web.PASSKEY_SIGNAL_TIMEOUT_MS);
    await outcome;
  });
});

describe("signalUnknownPasskey (apps)", () => {
  const CREDENTIAL = new Uint8Array([7, 7, 0xab]).buffer;

  it("reports the passkey as unknown, for the RP ID of the build", async () => {
    const { native, fake } = load();

    await expect(native.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("sent");

    expect(fake.unknownPasskeySignals()).toEqual([
      { rpId: "passkeys.example.com", credentialId: "0707ab" }
    ]);
  });

  it("sends nothing on an OS without the API, nor from a binary without it", async () => {
    const { native, fake } = load();
    fake.answerPasskeySignals(async () => false);
    await expect(native.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("unsupported");

    // A binary whose module came before the report, and one without the module.
    const older = load({ native: { isSupported: () => true } });
    await expect(older.native.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("unsupported");
    const without = load({ native: null });
    await expect(without.native.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("unsupported");
  });

  it("rejects when the platform refuses the report, or does not answer in time", async () => {
    const { native, fake } = load();
    fake.answerPasskeySignals(() => Promise.reject(new Error("Refused")));
    await expect(native.signalUnknownPasskey(CREDENTIAL)).rejects.toThrow("Refused");

    jest.useFakeTimers();
    fake.answerPasskeySignals(() => new Promise<boolean>(() => undefined));
    const pending = native.signalUnknownPasskey(CREDENTIAL);
    const outcome = expect(pending).rejects.toThrow("did not take the unknown passkey in time");
    await jest.advanceTimersByTimeAsync(native.PASSKEY_SIGNAL_TIMEOUT_MS);
    await outcome;
  });

  it("sends nothing from a build without RP ID", async () => {
    const { native, fake } = load({ rpId: undefined });

    await expect(native.signalUnknownPasskey(CREDENTIAL)).rejects.toMatchObject({
      name: "PasskeyError",
      code: "notConfigured"
    });
    expect(fake.unknownPasskeySignals()).toEqual([]);
  });
});

describe("signalUnknownPasskey (web)", () => {
  const CREDENTIAL = new Uint8Array([7, 7, 0xab]).buffer;

  function browserApi(call: (options: UnknownCredentialOptions) => Promise<void>) {
    const signalUnknownCredential = jest.fn(call);
    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {
      signalUnknownCredential
    };
    return signalUnknownCredential;
  }

  it("asks the browser, the passkey's id in base64url", async () => {
    const { web } = load();
    const signal = browserApi(async () => undefined);

    await expect(web.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("sent");

    expect(signal).toHaveBeenCalledWith({ rpId: "passkeys.example.com", credentialId: "Bwer" });
  });

  it("sends nothing from a browser without the API (Firefox) or without WebAuthn", async () => {
    const { web } = load();
    await expect(web.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("unsupported");

    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {};
    await expect(web.signalUnknownPasskey(CREDENTIAL)).resolves.toBe("unsupported");
  });

  it("rejects when the browser refuses the report, or never settles it", async () => {
    const { web } = load();
    browserApi(() => Promise.reject(new DOMException("Not this origin's", "SecurityError")));
    await expect(web.signalUnknownPasskey(CREDENTIAL)).rejects.toThrow("Not this origin's");

    jest.useFakeTimers();
    browserApi(() => new Promise<void>(() => undefined));
    const pending = web.signalUnknownPasskey(CREDENTIAL);
    const outcome = expect(pending).rejects.toThrow("did not take the unknown passkey in time");
    await jest.advanceTimersByTimeAsync(web.PASSKEY_SIGNAL_TIMEOUT_MS);
    await outcome;
  });
});

describe("renameAccountPasskey", () => {
  it("names the account's passkey after the business", async () => {
    const { name, fake } = load();

    await expect(
      name.renameAccountPasskey({ businessName: "Fine Bakery", passkeyUserHandle: HANDLE })
    ).resolves.toBe("sent");

    expect(fake.passkeySignals()).toEqual([
      { rpId: "passkeys.example.com", userHandle: HANDLE, name: "Fine Bakery" }
    ]);
  });

  it("sends nothing for an account that does not know its passkey's handle", async () => {
    const { name, fake } = load();

    await expect(
      name.renameAccountPasskey({ businessName: "Fine Bakery", passkeyUserHandle: null })
    ).resolves.toBe("unknownPasskey");

    expect(fake.passkeySignals()).toEqual([]);
  });

  it("never rejects: a refusal is logged with the code's own text", async () => {
    const { name, fake, log } = load();
    fake.answerPasskeySignals(() => Promise.reject(new Error("Refused")));

    await expect(
      name.renameAccountPasskey({ businessName: "Fine Bakery", passkeyUserHandle: HANDLE })
    ).resolves.toBe("failed");

    const { entries } = log.readLog();
    expect(entries.map((entry) => entry.event)).toContain("Renaming the account's passkey failed");
    // Never the business's name nor the handle in the log.
    expect(JSON.stringify(entries)).not.toContain("Fine Bakery");
    expect(JSON.stringify(entries)).not.toContain(HANDLE);
  });
});

describe("readPasskeyUserHandle (apps)", () => {
  /** The account's passkey id, fictitious. */
  const CREDENTIAL = new Uint8Array([0xc0, 0xff, 0xee, 0x01]).buffer;

  it("asks for that passkey only, with a fresh challenge, and gives its user handle", async () => {
    const { native } = load();

    await expect(native.readPasskeyUserHandle(CREDENTIAL)).resolves.toBe(fake.PASSKEY_USER_HANDLE);
    await native.readPasskeyUserHandle(CREDENTIAL);

    const [first, second] = fake.passkeyPrompts();
    expect(first).toMatchObject({ rpId: "passkeys.example.com", credentialId: "c0ffee01" });
    expect(first.challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(second.challenge).not.toBe(first.challenge);
  });

  it("gives no handle when the platform gave none", async () => {
    const { native } = load();
    fake.answerPasskeyPrompts(async (prompt) => ({ credentialId: prompt.credentialId }));

    await expect(native.readPasskeyUserHandle(CREDENTIAL)).resolves.toBeNull();
  });

  it("refuses the handle of another passkey than the one asked", async () => {
    const { native } = load();
    fake.answerPasskeyPrompts(async () => ({
      credentialId: "0badbeef",
      userHandle: fake.PASSKEY_USER_HANDLE
    }));

    await expect(native.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({
      name: "PasskeyError",
      code: "failed"
    });
  });

  it("tells a dismissed prompt from a failure, and a binary without the module", async () => {
    const { native } = load();
    fake.answerPasskeyPrompts(() => Promise.reject(fake.dismissedPrompt()));
    await expect(native.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({
      code: "cancelled"
    });

    fake.answerPasskeyPrompts(() => Promise.reject(new Error("Failed")));
    await expect(native.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({
      code: "failed"
    });

    const without = load({ native: null });
    await expect(without.native.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({
      code: "unsupported"
    });
    expect(without.native.canSignalPasskeys()).toBe(false);
  });

  it("says whether the OS can rename a passkey", () => {
    const { native } = load();
    expect(native.canSignalPasskeys()).toBe(true);
    fake.setPasskeySignalSupported(false);
    expect(native.canSignalPasskeys()).toBe(false);
  });
});

describe("readPasskeyUserHandle (web)", () => {
  const CREDENTIAL = new Uint8Array([0xc0, 0xff, 0xee, 0x01]).buffer;

  /** A browser with WebAuthn whose prompt answers `get`, the signal API in it. */
  function browser(get: (options: CredentialRequestOptions) => Promise<unknown>) {
    const credentialsGet = jest.fn(get);
    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {
      signalCurrentUserDetails: jest.fn(async () => undefined)
    };
    Object.defineProperty(globalThis.navigator, "credentials", {
      configurable: true,
      value: { get: credentialsGet }
    });
    return credentialsGet;
  }

  afterEach(() => {
    delete (globalThis.navigator as { credentials?: unknown }).credentials;
  });

  /** The assertion of the passkey `id`, with `userHandle` (none: null). */
  const assertion = (id: number[], userHandle: number[] | null) => ({
    rawId: new Uint8Array(id).buffer,
    response: { userHandle: userHandle ? new Uint8Array(userHandle).buffer : null }
  });

  it("asks the browser for that passkey only, and gives its user handle", async () => {
    const { web } = load();
    const get = browser(async () => assertion([0xc0, 0xff, 0xee, 0x01], [0x8a, 0x7b]));

    await expect(web.readPasskeyUserHandle(CREDENTIAL)).resolves.toBe("8a7b");

    const { publicKey } = get.mock.calls[0][0];
    expect(publicKey).toMatchObject({
      rpId: "passkeys.example.com",
      userVerification: "preferred"
    });
    expect(Array.from(new Uint8Array(publicKey!.allowCredentials![0].id as Uint8Array))).toEqual([
      0xc0, 0xff, 0xee, 0x01
    ]);
    expect((publicKey!.challenge as Uint8Array).byteLength).toBe(32);
  });

  it("refuses another passkey, and tells a dismissed prompt from a failure", async () => {
    const { web } = load();
    browser(async () => assertion([0x0b], [0x8a]));
    await expect(web.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({ code: "failed" });

    browser(async () => assertion([0xc0, 0xff, 0xee, 0x01], null));
    await expect(web.readPasskeyUserHandle(CREDENTIAL)).resolves.toBeNull();

    browser(() => Promise.reject(new DOMException("Dismissed", "NotAllowedError")));
    await expect(web.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({
      code: "cancelled"
    });

    browser(() => Promise.reject(new DOMException("Not this origin's", "SecurityError")));
    await expect(web.readPasskeyUserHandle(CREDENTIAL)).rejects.toMatchObject({ code: "failed" });
  });

  it("says whether the browser can rename a passkey", () => {
    const { web } = load();
    expect(web.canSignalPasskeys()).toBe(false);
    (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential = {};
    expect(web.canSignalPasskeys()).toBe(false);
    browser(async () => null);
    expect(web.canSignalPasskeys()).toBe(true);
  });
});
