import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import { logFailure } from "@/lib/log/log";

import { SecurityKeyError, failureOf } from "./failures";

/*
 * Passkeys on iOS 26.4 and later through one system sheet that offers the device's passkeys and a
 * FIDO2 security key (modules/security-key/ios): before 26.4, the system gives no PRF of a security
 * key. iOS asks the key's PIN or fingerprint itself. The seeds are the Breez SDK's for the same
 * passkey: same RP, PRF with user verification, which the native module checks for a key.
 */

/** What made the passkey: the device's password manager, or a security key. */
export type AppleAuthenticator = "platform" | "securityKey";

type AppleAnswer = { kind: AppleAuthenticator; credentialId: string; seeds?: string[] | null };

type AppleSecurityKeyModule = {
  available(): boolean;
  create(request: {
    rpId: string;
    userName: string;
    excludeCredentials: string[];
    salts: string[];
  }): Promise<AppleAnswer>;
  signIn(request: {
    rpId: string;
    allowCredentials: string[];
    salts: string[];
    securityKeyOnly: boolean;
  }): Promise<AppleAnswer>;
};

// Absent from Android, the web, and a binary built before the module.
const native =
  Platform.OS === "ios"
    ? requireOptionalNativeModule<AppleSecurityKeyModule>("AppleSecurityKey")
    : null;

/** Whether the system's sheet can offer a security key, with its PRF (iOS 26.4 and later). */
export function appleSecurityKeysAvailable(): boolean {
  if (!native) return false;
  try {
    return native.available() === true;
  } catch (error) {
    logFailure("Asking whether the system gives a security key's PRF failed", error);
    return false;
  }
}

/** A passkey and its seeds; `seeds` null when the ceremony gave no complete set. */
export type AppleCeremony = {
  kind: AppleAuthenticator;
  credentialId: ArrayBuffer;
  seeds: ArrayBuffer[] | null;
};

/** Creates a passkey where the user chooses in the system's sheet: the device, or a security key. */
export async function createOnApple(
  account: { rpId: string; userName: string },
  request: { salts: string[]; excludeCredentials: ArrayBuffer[] }
): Promise<AppleCeremony> {
  const module = requireNative();
  return answer(() =>
    module.create({
      rpId: account.rpId,
      userName: account.userName,
      excludeCredentials: request.excludeCredentials.map(toBase64Url),
      salts: request.salts
    })
  );
}

/**
 * Signs in with a passkey of `allowCredentials` (any of the RP's when empty), of the device or of
 * a security key; `securityKeyOnly` offers the key alone.
 */
export async function signInOnApple(
  account: { rpId: string },
  request: { salts: string[]; allowCredentials: ArrayBuffer[]; securityKeyOnly: boolean }
): Promise<AppleCeremony> {
  const module = requireNative();
  return answer(() =>
    module.signIn({
      rpId: account.rpId,
      allowCredentials: request.allowCredentials.map(toBase64Url),
      salts: request.salts,
      securityKeyOnly: request.securityKeyOnly
    })
  );
}

/** Whether two sets of seeds are the same, byte for byte. */
export function sameSeeds(a: readonly ArrayBuffer[], b: readonly ArrayBuffer[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((seed, index) => {
    const left = new Uint8Array(seed);
    const right = new Uint8Array(b[index]);
    return left.length === right.length && left.every((byte, at) => byte === right[at]);
  });
}

async function answer(run: () => Promise<AppleAnswer>): Promise<AppleCeremony> {
  let found: AppleAnswer;
  try {
    found = await run();
  } catch (error) {
    const failure = failureOf(error);
    if (failure === "failed") logFailure("A passkey ceremony of the system's sheet failed", error);
    throw new SecurityKeyError(failure);
  }
  if (found.kind !== "platform" && found.kind !== "securityKey") {
    throw new SecurityKeyError("failed", "The system's sheet answered no known authenticator");
  }
  return {
    kind: found.kind,
    credentialId: fromBase64Url(found.credentialId),
    seeds: found.seeds ? found.seeds.map(fromBase64Url) : null
  };
}

function requireNative(): AppleSecurityKeyModule {
  if (!native) throw new SecurityKeyError("failed", "No security key module in this binary");
  return native;
}

function toBase64Url(buffer: ArrayBuffer): string {
  return bytesToBase64Url(new Uint8Array(buffer));
}

function fromBase64Url(text: string): ArrayBuffer {
  const bytes = base64UrlToBytes(text);
  if (!bytes) throw new SecurityKeyError("failed", "The security key module answered no base64url");
  return new Uint8Array(bytes).buffer;
}
