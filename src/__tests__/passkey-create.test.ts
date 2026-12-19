import { Platform } from "react-native";

import * as signal from "../../jest/passkey-signal";
import {
  createDevicePasskey,
  creationRequestJson,
  CREATE_TIMED_OUT_AFTER_MS
} from "../lib/breez/passkey-create";

/*
 * The creation of the account's passkey by the app's own module (passkey-create.ts): the request
 * the SDK's `register()` makes, and the registration read as untrusted. The module is the fake of
 * jest/passkey-signal.ts.
 */

const ACCOUNT = {
  rpId: "passkeys.example.com",
  rpName: "sattle.me",
  userName: "sattle.me 2026-12-16 13:20:05"
};
const SALTS = ["4e594f415354525453414f594e", "Default"];

function output(fill: number): Uint8Array {
  return new Uint8Array(32).fill(fill);
}

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("hex");
}

function base64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

afterEach(() => {
  jest.restoreAllMocks();
});

function onAndroid(): void {
  jest.replaceProperty(Platform, "OS", "android");
}

/** The code under test loaded anew on `os`, after the fake module changed (jest-expo copies it). */
function loadCreation(os: "ios" | "android"): typeof createDevicePasskey {
  let loaded: typeof createDevicePasskey | undefined;
  jest.isolateModules(() => {
    /* eslint-disable @typescript-eslint/no-require-imports -- a fresh module registry */
    const { Platform: platform } = require("react-native") as typeof import("react-native");
    jest.replaceProperty(platform, "OS", os);
    loaded = (
      require("../lib/breez/passkey-create") as typeof import("../lib/breez/passkey-create")
    ).createDevicePasskey;
    /* eslint-enable @typescript-eslint/no-require-imports */
  });
  if (!loaded) throw new Error("passkey-create did not load");
  return loaded;
}

describe("creationRequestJson", () => {
  it("writes the SDK's request: same members in the same order, bytes in base64url", () => {
    const userId = Uint8Array.from({ length: 16 }, (_, i) => i);
    const challenge = Uint8Array.from({ length: 32 }, (_, i) => 255 - i);
    const salts = SALTS.map((salt) => new TextEncoder().encode(salt));

    // As CredentialManagerPrfCore.register() (Breez SDK 0.32.0) builds it with JSONObject.
    expect(creationRequestJson(ACCOUNT, userId, challenge, [new Uint8Array([7, 7])], salts)).toBe(
      "{" +
        `"challenge":"${base64Url(challenge)}",` +
        '"rp":{"id":"passkeys.example.com","name":"sattle.me"},' +
        `"user":{"id":"AAECAwQFBgcICQoLDA0ODw","name":"sattle.me 2026-12-16 13:20:05","displayName":"sattle.me 2026-12-16 13:20:05"},` +
        '"pubKeyCredParams":[{"type":"public-key","alg":-7},{"type":"public-key","alg":-257}],' +
        '"excludeCredentials":[{"type":"public-key","id":"Bwc"}],' +
        '"authenticatorSelection":{"residentKey":"required","requireResidentKey":true,"userVerification":"required"},' +
        '"extensions":{"prf":{"eval":{"first":"NGU1OTRmNDE1MzU0NTI1NDUzNDE0ZjU5NGU","second":"RGVmYXVsdA"}}}' +
        "}"
    );
  });

  it("leaves out an empty exclusion list, and a second salt there is not", () => {
    const request = JSON.parse(
      creationRequestJson(
        ACCOUNT,
        new Uint8Array(16),
        new Uint8Array(32),
        [],
        [new TextEncoder().encode("Default")]
      )
    ) as Record<string, unknown>;

    expect(request).not.toHaveProperty("excludeCredentials");
    expect(request.extensions).toEqual({ prf: { eval: { first: "RGVmYXVsdA" } } });
  });
});

describe("createDevicePasskey", () => {
  // The salt that looks like hex is its text's bytes, never decoded: what the SDK's assertions
  // evaluate, so that creating and signing in give the same wallet.
  it("evaluates each salt's UTF-8 bytes (iOS)", async () => {
    signal.answerPasskeyCreations(async () => ({
      credentialId: new Uint8Array([7, 7]),
      prfSupported: true,
      outputs: [output(1), output(2)]
    }));

    const created = await createDevicePasskey(ACCOUNT, [new Uint8Array([5])], SALTS);

    const [creation] = signal.passkeyCreations();
    expect(creation).toMatchObject({
      os: "ios",
      rpId: "passkeys.example.com",
      userName: "sattle.me 2026-12-16 13:20:05",
      excludeCredentials: ["05"],
      // "4e594f…" as its 26 characters, never as 13 bytes of hex; "Default" as its 7.
      saltInputs: ["3465353934663431353335343532353435333431346635393465", "44656661756c74"]
    });
    expect(creation.userHandle).toMatch(/^[0-9a-f]{32}$/);
    expect(creation.challenge).toMatch(/^[0-9a-f]{64}$/);
    expect(created).toEqual({
      credentialId: new Uint8Array([7, 7]),
      userId: expect.any(Uint8Array),
      prf: "enabled",
      seeds: [output(1), output(2)]
    });
    expect(hex(created?.userId ?? new Uint8Array())).toBe(creation.userHandle);
  });

  it("reads the registration's JSON on Android", async () => {
    onAndroid();
    signal.answerPasskeyCreations(async () => ({
      credentialId: new Uint8Array([7, 7]),
      prfSupported: true,
      outputs: [output(1), output(2)]
    }));

    const created = await createDevicePasskey(ACCOUNT, [], SALTS);

    const [creation] = signal.passkeyCreations();
    expect(creation).toMatchObject({
      os: "android",
      rpName: "sattle.me",
      salts: SALTS,
      saltInputs: ["3465353934663431353335343532353435333431346635393465", "44656661756c74"]
    });
    expect(created).toMatchObject({
      credentialId: new Uint8Array([7, 7]),
      prf: "enabled",
      seeds: [output(1), output(2)]
    });
    expect(hex(created?.userId ?? new Uint8Array())).toBe(creation.userHandle);
  });

  it.each([
    ["recognized PRF without evaluating it", { enabled: true }, "enabled", null],
    [
      "evaluated it, its `enabled` left out",
      { results: { first: "AQ", second: "Ag" } },
      "enabled",
      null
    ],
    ["did not recognize PRF", { enabled: false }, "unsupported", null],
    ["said nothing of PRF", undefined, "unsupported", null],
    ["answered PRF out of shape", { enabled: "yes", results: [] }, "unsupported", null],
    [
      "dropped the second output",
      { enabled: true, results: { first: base64Url(output(1)) } },
      "enabled",
      null
    ],
    [
      "gave an output of another size",
      { enabled: true, results: { first: base64Url(output(1)), second: "AQID" } },
      "enabled",
      null
    ],
    [
      "gave outputs that are not base64url",
      { enabled: true, results: { first: "not base64!", second: base64Url(output(2)) } },
      "enabled",
      null
    ],
    [
      "gave both outputs, padded",
      {
        enabled: true,
        results: { first: `${base64Url(output(1))}=`, second: base64Url(output(2)) }
      },
      "enabled",
      [output(1), output(2)]
    ]
  ])("reads a password manager that %s (Android)", async (_case, prf, expected, seeds) => {
    onAndroid();
    signal.answerPasskeyCreations(async () => ({
      raw: JSON.stringify({
        rawId: "Bwc",
        clientExtensionResults: prf === undefined ? {} : { prf }
      })
    }));

    await expect(createDevicePasskey(ACCOUNT, [], SALTS)).resolves.toMatchObject({
      credentialId: new Uint8Array([7, 7]),
      prf: expected,
      seeds
    });
  });

  it.each([
    ["recognized PRF without evaluating it", { prfSupported: true }, "enabled", null],
    ["did not recognize PRF", { prfSupported: false }, "unsupported", null],
    [
      "evaluated the first salt only",
      { prfSupported: true, prfFirst: hex(output(1)) },
      "enabled",
      null
    ],
    [
      "gave outputs that are not lowercase hex",
      { prfSupported: true, prfFirst: hex(output(0xab)).toUpperCase(), prfSecond: hex(output(2)) },
      "enabled",
      null
    ]
  ])("reads a password manager that %s (iOS)", async (_case, answer, expected, seeds) => {
    signal.answerPasskeyCreations(async () => ({ raw: { credentialId: "0707", ...answer } }));

    await expect(createDevicePasskey(ACCOUNT, [], SALTS)).resolves.toMatchObject({
      credentialId: new Uint8Array([7, 7]),
      prf: expected,
      seeds
    });
  });

  it.each([
    ["android", "not JSON"],
    ["android", JSON.stringify({ clientExtensionResults: { prf: { enabled: true } } })],
    ["android", JSON.stringify({ rawId: "" })],
    ["android", JSON.stringify({ rawId: "*" })],
    ["android", null],
    ["ios", { prfSupported: true }],
    ["ios", { credentialId: "0G07", prfSupported: true }],
    ["ios", null]
  ] as const)("fails without the passkey's id (%s: %j)", async (os, raw) => {
    if (os === "android") onAndroid();
    signal.answerPasskeyCreations(async () => ({ raw }));

    await expect(createDevicePasskey(ACCOUNT, [], SALTS)).rejects.toMatchObject({
      name: "DevicePasskeyError",
      code: "unknown"
    });
  });

  it.each([
    ["ERR_PASSKEY_CANCELLED", 1_000, "userCancelled"],
    ["ERR_PASSKEY_CANCELLED", CREATE_TIMED_OUT_AFTER_MS - 1, "userCancelled"],
    ["ERR_PASSKEY_CANCELLED", CREATE_TIMED_OUT_AFTER_MS, "userTimedOut"],
    ["ERR_PASSKEY_EXISTS", 1_000, "credentialAlreadyExists"],
    ["ERR_PASSKEY_NO_PROVIDER", 1_000, "noProvider"],
    ["ERR_PASSKEY_FAILED", 1_000, "unknown"],
    [undefined, 1_000, "unknown"]
  ])("tells the module's %s after %i ms as %s", async (nativeCode, elapsed, code) => {
    let clock = 5_000;
    jest.spyOn(Date, "now").mockImplementation(() => clock);
    signal.answerPasskeyCreations(async () => {
      clock += elapsed;
      throw Object.assign(new Error("Native"), { code: nativeCode });
    });

    await expect(createDevicePasskey(ACCOUNT, [], SALTS)).rejects.toMatchObject({
      name: "DevicePasskeyError",
      code
    });
  });

  it.each(["ios", "android"] as const)(
    "leaves the creation to the SDK in a binary whose module cannot make it (%s)",
    async (os) => {
      signal.setPasskeyCreationSupported(false);
      const createOn = loadCreation(os);

      await expect(createOn(ACCOUNT, [], SALTS)).resolves.toBeNull();
      expect(signal.passkeyCreations()).toEqual([]);
    }
  );

  it("leaves the creation to the SDK for more salts than one ceremony evaluates, and on the web", async () => {
    await expect(createDevicePasskey(ACCOUNT, [], [...SALTS, "third"])).resolves.toBeNull();
    await expect(createDevicePasskey(ACCOUNT, [], [])).resolves.toBeNull();
    jest.replaceProperty(Platform, "OS", "web");
    await expect(createDevicePasskey(ACCOUNT, [], SALTS)).resolves.toBeNull();
    expect(signal.passkeyCreations()).toEqual([]);
  });
});
