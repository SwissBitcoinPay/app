import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import { secureRandomBytes } from "@/lib/random";

/*
 * The creation of the account's passkey through the system's prompt, asked of the app's own module
 * (modules/passkey-signal) instead of the Breez SDK's, the apps only (the web's provider reads it
 * already, passkey.web.ts). The SDK's creation (Breez SDK 0.32.0, checked in its sources) never
 * reads whether the password manager recognized the PRF extension: neither `prf.isSupported` of
 * the iOS registration (PasskeyAssertionCore.swift, `PasskeyDelegate`) nor
 * `clientExtensionResults.prf.enabled` of Android's (CredentialManagerPrfCore.kt,
 * `readRegistrationPrfResults`). A password manager without PRF (Bitwarden, KeePassium on iOS)
 * then looks like one that did not evaluate it at creation: an assertion follows, a second prompt,
 * that fails as a missing passkey. Read here, it is said at once (prf-provider.ts).
 *
 * The request is the SDK's own (`register()` in both of its cores): same RP, same user name, a
 * fresh 16-byte user handle and 32-byte challenge, resident key and user verification required,
 * ES256 then RS256, PRF evaluated for the salts. Each salt's input is the UTF-8 bytes of its text,
 * never decoded, as the SDK's assertions use it: another encoding would give another wallet than
 * signing in with the same passkey.
 */

/** The account a passkey is created for, as given to the SDK's provider (passkey.ts). */
export type CreationAccount = { rpId: string; rpName: string; userName: string };

/** A passkey created on this device. */
export type DevicePasskey = {
  credentialId: Uint8Array;
  /** Its user handle, drawn here (the platform never echoes it). */
  userId: Uint8Array;
  /**
   * "unsupported": its password manager did not recognize the PRF extension at creation, so it can
   * never give a wallet (the web provider's rule too).
   */
  prf: "enabled" | "unsupported";
  /** One 32-byte output per salt when the creation evaluated them all, else null. */
  seeds: Uint8Array[] | null;
};

/**
 * The codes of the SDK's `PasskeyPrfException` a creation can end with, and the app's own
 * "noProvider": no password manager of the device offered to save the passkey (Android only,
 * nothing was created).
 */
export type DevicePasskeyFailure =
  "userCancelled" | "userTimedOut" | "credentialAlreadyExists" | "noProvider" | "unknown";

/** A creation that failed: no passkey was made, or none whose id the platform gave. */
export class DevicePasskeyError extends Error {
  readonly code: DevicePasskeyFailure;

  constructor(code: DevicePasskeyFailure, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "DevicePasskeyError";
    this.code = code;
    // By hand, like WalletError.
    if (options && "cause" in options) this.cause = options.cause;
  }
}

/**
 * A dismissed prompt this long after it was asked is the system's inactivity timeout: both end the
 * same way (Breez SDK 0.32.0's threshold, `classifyCanceled` on iOS, `classifyCancellation` on
 * Android).
 */
export const CREATE_TIMED_OUT_AFTER_MS = 55_000;

/** A PRF output: HMAC-SHA-256. */
const PRF_OUTPUT_BYTES = 32;
const USER_HANDLE_BYTES = 16;
const CHALLENGE_BYTES = 32;

/** What the module answers on iOS: bytes in lowercase hex, outputs absent when none. */
type IosRegistration = {
  credentialId?: unknown;
  prfSupported?: unknown;
  prfFirst?: unknown;
  prfSecond?: unknown;
};

type CreationModule = {
  /** iOS: AuthenticationServices. */
  createPasskey?(
    rpId: string,
    userName: string,
    userHandle: string,
    challenge: string,
    excludeCredentials: string[],
    salts: string[]
  ): Promise<IosRegistration>;
  /** Android: Credential Manager; the registration's JSON as its provider gave it. */
  createPasskeyFromJson?(requestJson: string): Promise<string>;
};

// The app's own module (modules/passkey-signal): absent from a binary built before it, its
// creation from one built before that.
const native = requireOptionalNativeModule<CreationModule>("PasskeySignal");

/**
 * Creates a passkey for `account` through the system's prompt, its PRF evaluated for `salts` (one
 * or two) when its password manager can. Null when this binary cannot (no such function in its
 * module, the web, more salts than the extension evaluates): the SDK's creation then. Rejects with
 * a DevicePasskeyError when no passkey was created, or none whose id the platform gave.
 */
export async function createDevicePasskey(
  account: CreationAccount,
  excludeCredentials: readonly Uint8Array[],
  salts: readonly string[]
): Promise<DevicePasskey | null> {
  const module = native;
  const os = Platform.OS;
  if (!module || salts.length < 1 || salts.length > 2) return null;
  const able =
    os === "android"
      ? typeof module.createPasskeyFromJson === "function"
      : os === "ios" && typeof module.createPasskey === "function";
  if (!able) return null;
  const userId = secureRandomBytes(USER_HANDLE_BYTES);
  const challenge = secureRandomBytes(CHALLENGE_BYTES);
  const inputs = salts.map((salt) => utf8ToBytes(salt));
  const startedAt = Date.now();
  let answer: unknown;
  try {
    answer =
      os === "android"
        ? await module.createPasskeyFromJson?.(
            creationRequestJson(account, userId, challenge, excludeCredentials, inputs)
          )
        : await module.createPasskey?.(
            account.rpId,
            account.userName,
            bytesToHex(userId),
            bytesToHex(challenge),
            excludeCredentials.map((id) => bytesToHex(id)),
            inputs.map((input) => bytesToHex(input))
          );
  } catch (error) {
    throw creationError(error, Date.now() - startedAt);
  }
  const created =
    os === "android"
      ? readAndroidRegistration(answer, salts.length)
      : readIosRegistration(answer, salts.length);
  return { ...created, userId };
}

/**
 * WebAuthn's PublicKeyCredentialCreationOptions as Credential Manager takes them, as the SDK's
 * `register()` writes them (same members, same order): bytes in unpadded base64url.
 */
export function creationRequestJson(
  account: CreationAccount,
  userId: Uint8Array,
  challenge: Uint8Array,
  excludeCredentials: readonly Uint8Array[],
  saltInputs: readonly Uint8Array[]
): string {
  const [first, second] = saltInputs;
  return JSON.stringify({
    challenge: bytesToBase64Url(challenge),
    rp: { id: account.rpId, name: account.rpName },
    user: { id: bytesToBase64Url(userId), name: account.userName, displayName: account.userName },
    pubKeyCredParams: [
      { type: "public-key", alg: -7 },
      { type: "public-key", alg: -257 }
    ],
    ...(excludeCredentials.length > 0
      ? {
          excludeCredentials: excludeCredentials.map((id) => ({
            type: "public-key",
            id: bytesToBase64Url(id)
          }))
        }
      : {}),
    authenticatorSelection: {
      residentKey: "required",
      requireResidentKey: true,
      userVerification: "required"
    },
    extensions: {
      prf: {
        eval: {
          first: bytesToBase64Url(first),
          ...(second ? { second: bytesToBase64Url(second) } : {})
        }
      }
    }
  });
}

/**
 * The registration's JSON (WebAuthn's RegistrationResponseJSON), from the device's password
 * manager: untrusted. Its id is required; past it, the passkey exists, so nothing else throws
 * (a creation that failed would leave it behind): what cannot be read is no PRF output.
 */
function readAndroidRegistration(
  answer: unknown,
  saltCount: number
): Omit<DevicePasskey, "userId"> {
  let response: unknown = null;
  try {
    response = typeof answer === "string" ? JSON.parse(answer) : null;
  } catch {
    response = null;
  }
  const rawId = field(response, "rawId");
  const credentialId = typeof rawId === "string" ? fromBase64Url(rawId) : null;
  if (!credentialId) throw new DevicePasskeyError("unknown", "No passkey id in the registration");
  const prf = field(field(response, "clientExtensionResults"), "prf");
  const results = field(prf, "results");
  return {
    credentialId,
    ...readPrf(
      field(prf, "enabled") === true,
      [field(results, "first"), field(results, "second")],
      fromBase64Url,
      saltCount
    )
  };
}

/** The module's answer on iOS: the passkey's id is required, as on Android. */
function readIosRegistration(answer: unknown, saltCount: number): Omit<DevicePasskey, "userId"> {
  const registration = (answer ?? {}) as IosRegistration;
  const credentialId =
    typeof registration.credentialId === "string" ? fromHex(registration.credentialId) : null;
  if (!credentialId) throw new DevicePasskeyError("unknown", "No passkey id in the registration");
  return {
    credentialId,
    ...readPrf(
      registration.prfSupported === true,
      [registration.prfFirst, registration.prfSecond],
      fromHex,
      saltCount
    )
  };
}

/**
 * PRF is recognized when the platform says so or gave a first output. The outputs count only as a
 * whole set of 32-byte ones, one per salt: some password managers drop the second.
 */
function readPrf(
  supported: boolean,
  outputs: readonly unknown[],
  decode: (text: string) => Uint8Array | null,
  saltCount: number
): Pick<DevicePasskey, "prf" | "seeds"> {
  const [first] = outputs;
  const enabled = supported || (typeof first === "string" && first.length > 0);
  const seeds = outputs
    .slice(0, saltCount)
    .map((output) => (typeof output === "string" ? decode(output) : null));
  const complete = seeds.every((seed) => seed?.length === PRF_OUTPUT_BYTES);
  return {
    prf: enabled ? "enabled" : "unsupported",
    seeds: enabled && complete ? (seeds as Uint8Array[]) : null
  };
}

/** The module's codes (modules/passkey-signal) to the SDK's. */
function creationError(error: unknown, elapsedMs: number): DevicePasskeyError {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "ERR_PASSKEY_CANCELLED") {
    return elapsedMs >= CREATE_TIMED_OUT_AFTER_MS
      ? new DevicePasskeyError("userTimedOut", "The passkey prompt timed out", { cause: error })
      : new DevicePasskeyError("userCancelled", "The passkey prompt was dismissed", {
          cause: error
        });
  }
  if (code === "ERR_PASSKEY_EXISTS") {
    return new DevicePasskeyError("credentialAlreadyExists", "A passkey is already there", {
      cause: error
    });
  }
  if (code === "ERR_PASSKEY_NO_PROVIDER") {
    return new DevicePasskeyError("noProvider", "No password manager can save the passkey", {
      cause: error
    });
  }
  return new DevicePasskeyError("unknown", "The passkey's creation failed", { cause: error });
}

/** `value[name]` of a JSON object, else undefined. */
function field(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)[name]
    : undefined;
}

/** Bytes of base64url text, padded or not; null when it holds none or is not base64url. */
function fromBase64Url(text: string): Uint8Array | null {
  const bytes = base64UrlToBytes(text.replace(/=+$/, ""));
  return bytes && bytes.length > 0 ? bytes : null;
}

/** Bytes of lowercase hex; null when it holds none or is not lowercase hex. */
function fromHex(text: string): Uint8Array | null {
  if (!/^(?:[0-9a-f]{2})+$/.test(text)) return null;
  const bytes = new Uint8Array(text.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}
