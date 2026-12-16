/**
 * Fake of the app's PasskeySignal module for Jest (modules/passkey-signal, the apps): the reports
 * it was given, in order (`passkeySignals`, `unknownPasskeySignals`), the prompts it showed to read
 * a passkey's user handle (`passkeyPrompts`), and the passkeys it created (`passkeyCreations`).
 * Each report is taken at once unless a test answers otherwise (`answerPasskeySignals`: no such API
 * on the OS, a refusal, no answer); each prompt is answered by the passkey asked, with
 * PASSKEY_USER_HANDLE, unless a test answers otherwise (`answerPasskeyPrompts`: another passkey, no
 * handle, dismissed, a failure).
 *
 * A creation is the fake Breez SDK's (`platform.createPasskey` of
 * jest/breez-passkey-prf-provider.ts), so that tests of the SDK's creation drive this one too: its
 * password manager recognizes PRF, and evaluated it unless that answer's `seeds` are null; its
 * failures are the module's (dismissed, already there, failed). A test answers otherwise with
 * `answerPasskeyCreations` (no PRF, a malformed answer, no password manager to save it:
 * `noPasskeyProvider`), and makes a binary without the creation with `setPasskeyCreationSupported`.
 * Each answer is written as the module writes it: a dictionary of hex on iOS, the registration's
 * JSON on Android.
 */

export type PasskeyReport = { rpId: string; userHandle: string; name: string };
export type UnknownPasskeyReport = { rpId: string; credentialId: string };
export type PasskeyPrompt = { rpId: string; credentialId: string; challenge: string };
type PasskeyAnswer = { credentialId: string; userHandle?: string };

/** A fictitious user handle: the Breez SDK draws 16 random bytes. */
export const PASSKEY_USER_HANDLE = "8a7b6c5d4e3f20110213243546576879";

/** How the next reports answer; by default, taken. */
let answer: () => Promise<boolean> = async () => true;
/** How the next prompts answer; by default, the passkey asked, with PASSKEY_USER_HANDLE. */
let promptAnswer: (prompt: PasskeyPrompt) => Promise<PasskeyAnswer> = async (prompt) => ({
  credentialId: prompt.credentialId,
  userHandle: PASSKEY_USER_HANDLE
});
let supported = true;
let signals: PasskeyReport[] = [];
let unknownSignals: UnknownPasskeyReport[] = [];
let prompts: PasskeyPrompt[] = [];

/** A creation asked of the module, decoded: bytes in lowercase hex, salts as their text. */
export type PasskeyCreation = {
  os: "ios" | "android";
  rpId: string;
  /** Android only: iOS takes none. */
  rpName?: string;
  userName: string;
  userHandle: string;
  challenge: string;
  excludeCredentials: string[];
  salts: string[];
  /** The bytes the PRF extension evaluates for each salt, in lowercase hex. */
  saltInputs: string[];
  /** Android: the request's JSON as the module got it. */
  requestJson?: string;
};

/**
 * What the device's password manager answers a creation: the passkey's id, whether it recognized
 * PRF and the outputs it evaluated. `raw`: the module's answer as is instead (iOS: its dictionary,
 * Android: the registration's JSON), for an answer out of shape.
 */
export type CreatedPasskey =
  { credentialId: Uint8Array; prfSupported: boolean; outputs: Uint8Array[] } | { raw: unknown };

let creations: PasskeyCreation[] = [];
let creationSupported = true;
let creationAnswer: ((creation: PasskeyCreation) => Promise<CreatedPasskey>) | null = null;

/** The fake SDK's creation, as the module answers it. */
async function sdkCreation(creation: PasskeyCreation): Promise<CreatedPasskey> {
  /* eslint-disable @typescript-eslint/no-require-imports -- the module registry of the test */
  const sdk =
    require("@breeztech/breez-sdk-spark-react-native/passkey-prf-provider") as typeof import("./breez-passkey-prf-provider");
  /* eslint-enable @typescript-eslint/no-require-imports */
  let created: Awaited<ReturnType<typeof sdk.platform.createPasskey>>;
  try {
    created = await sdk.platform.createPasskey(
      creation.excludeCredentials.map(fromHex),
      creation.salts
    );
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    throw Object.assign(new Error((error as Error).message), {
      code:
        code === "userCancelled" || code === "userTimedOut"
          ? "ERR_PASSKEY_CANCELLED"
          : code === "credentialAlreadyExists"
            ? "ERR_PASSKEY_EXISTS"
            : "ERR_PASSKEY_FAILED"
    });
  }
  return {
    credentialId: created.credential.credentialId,
    prfSupported: true,
    outputs: created.seeds ?? []
  };
}

async function create(creation: PasskeyCreation): Promise<CreatedPasskey> {
  creations.push(creation);
  return (creationAnswer ?? sdkCreation)(creation);
}

function iosCreation(
  rpId: string,
  userName: string,
  userHandle: string,
  challenge: string,
  excludeCredentials: string[],
  salts: string[]
): Promise<unknown> {
  return create({
    os: "ios",
    rpId,
    userName,
    userHandle,
    challenge,
    excludeCredentials,
    salts: salts.map((salt) => Buffer.from(fromHex(salt)).toString("utf8")),
    saltInputs: salts
  }).then((created) => {
    if ("raw" in created) return created.raw;
    const [first, second] = created.outputs;
    return {
      credentialId: toHex(created.credentialId),
      prfSupported: created.prfSupported,
      ...(first ? { prfFirst: toHex(first) } : {}),
      ...(second ? { prfSecond: toHex(second) } : {})
    };
  });
}

function androidCreation(requestJson: string): Promise<unknown> {
  const request = JSON.parse(requestJson) as {
    challenge: string;
    rp: { id: string; name: string };
    user: { id: string; name: string };
    excludeCredentials?: { id: string }[];
    extensions: { prf: { eval: { first: string; second?: string } } };
  };
  const { first, second } = request.extensions.prf.eval;
  const inputs = [first, ...(second ? [second] : [])].map(fromBase64Url);
  return create({
    os: "android",
    rpId: request.rp.id,
    rpName: request.rp.name,
    userName: request.user.name,
    userHandle: toHex(fromBase64Url(request.user.id)),
    challenge: toHex(fromBase64Url(request.challenge)),
    excludeCredentials: (request.excludeCredentials ?? []).map(({ id }) =>
      toHex(fromBase64Url(id))
    ),
    salts: inputs.map((input) => Buffer.from(input).toString("utf8")),
    saltInputs: inputs.map(toHex),
    requestJson
  }).then((created) => {
    if ("raw" in created) return created.raw;
    const [first, second] = created.outputs;
    const id = toBase64Url(created.credentialId);
    return JSON.stringify({
      id,
      rawId: id,
      type: "public-key",
      response: { clientDataJSON: "e30", attestationObject: "o2NmbXRkbm9uZQ" },
      clientExtensionResults: {
        prf: {
          enabled: created.prfSupported,
          ...(first
            ? {
                results: {
                  first: toBase64Url(first),
                  ...(second ? { second: toBase64Url(second) } : {})
                }
              }
            : {})
        }
      }
    });
  });
}

function signalUnknown(rpId: string, credentialId: string): Promise<boolean> {
  unknownSignals.push({ rpId, credentialId });
  return answer();
}

type CreationFunctions = {
  createPasskey?: typeof iosCreation;
  createPasskeyFromJson?: typeof androidCreation;
};

export const PasskeySignal: {
  isSupported(): boolean;
  signalCurrentUserDetails(rpId: string, userHandle: string, name: string): Promise<boolean>;
  signalUnknownCredential?(rpId: string, credentialId: string): Promise<boolean>;
  readUserHandle(rpId: string, credentialId: string, challenge: string): Promise<PasskeyAnswer>;
} & CreationFunctions = {
  isSupported: (): boolean => supported,
  signalCurrentUserDetails: (rpId: string, userHandle: string, name: string): Promise<boolean> => {
    signals.push({ rpId, userHandle, name });
    return answer();
  },
  signalUnknownCredential: signalUnknown,
  createPasskey: iosCreation,
  createPasskeyFromJson: androidCreation,
  readUserHandle: (
    rpId: string,
    credentialId: string,
    challenge: string
  ): Promise<PasskeyAnswer> => {
    const prompt = { rpId, credentialId, challenge };
    prompts.push(prompt);
    return promptAnswer(prompt);
  }
};

/** The reports given since the test started, in order. */
export function passkeySignals(): PasskeyReport[] {
  return [...signals];
}

/** The passkeys reported as unknown since the test started, in order. */
export function unknownPasskeySignals(): UnknownPasskeyReport[] {
  return [...unknownSignals];
}

/** The creations asked since the test started, in order. */
export function passkeyCreations(): PasskeyCreation[] {
  return [...creations];
}

/** How the creations answer from now on, until the test ends (by default, the fake SDK's). */
export function answerPasskeyCreations(
  next: (creation: PasskeyCreation) => Promise<CreatedPasskey>
): void {
  creationAnswer = next;
}

/**
 * Whether the binary's module can create a passkey and report one as unknown, from now on until
 * the test ends (by default, it can): without, the module of a binary built before them. Set it
 * before the code under test is loaded: jest-expo copies a module's functions when the code looks
 * the module up.
 */
export function setPasskeyCreationSupported(value: boolean): void {
  creationSupported = value;
  installCreation();
}

function installCreation(): void {
  if (creationSupported) {
    PasskeySignal.createPasskey = iosCreation;
    PasskeySignal.createPasskeyFromJson = androidCreation;
    PasskeySignal.signalUnknownCredential = signalUnknown;
  } else {
    delete PasskeySignal.createPasskey;
    delete PasskeySignal.createPasskeyFromJson;
    delete PasskeySignal.signalUnknownCredential;
  }
}

/** The prompts shown since the test started, in order. */
export function passkeyPrompts(): PasskeyPrompt[] {
  return [...prompts];
}

/** How the reports answer from now on, until the test ends. */
export function answerPasskeySignals(next: () => Promise<boolean>): void {
  answer = next;
}

/** How the prompts answer from now on, until the test ends. */
export function answerPasskeyPrompts(
  next: (prompt: PasskeyPrompt) => Promise<PasskeyAnswer>
): void {
  promptAnswer = next;
}

/** A dismissed prompt, as the module rejects it. */
export function dismissedPrompt(): Error {
  return Object.assign(new Error("The passkey prompt was dismissed"), {
    code: "ERR_PASSKEY_CANCELLED"
  });
}

/**
 * A creation no password manager of the device offered to save (Android), as the module rejects it:
 * for `answerPasskeyCreations`.
 */
export function noPasskeyProvider(): Error {
  return Object.assign(new Error("No credential provider can save the passkey"), {
    code: "ERR_PASSKEY_NO_PROVIDER"
  });
}

/** Whether the OS has the Signal API, from now on until the test ends (by default, it has). */
export function setPasskeySignalSupported(value: boolean): void {
  supported = value;
}

export function resetPasskeySignal(): void {
  signals = [];
  unknownSignals = [];
  prompts = [];
  creations = [];
  creationAnswer = null;
  setPasskeyCreationSupported(true);
  supported = true;
  answer = async () => true;
  promptAnswer = async (prompt) => ({
    credentialId: prompt.credentialId,
    userHandle: PASSKEY_USER_HANDLE
  });
}

/** Registers the module, as `requireOptionalNativeModule` finds a native one. */
export function installPasskeySignal(): void {
  globalThis.expo.modules.PasskeySignal = PasskeySignal;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
}

function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64url");
}

function fromBase64Url(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, "base64url"));
}
