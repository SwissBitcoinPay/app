import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { bytesToBase64Url } from "@/lib/base64";
import { secureRandomBytes } from "@/lib/random";
import { within } from "@/lib/within";

import { getPasskeyRpId } from "./config";
import { PasskeyError } from "./errors";

/*
 * Same API as passkey-signal.ts: the browser's PublicKeyCredential.signalCurrentUserDetails and
 * signalUnknownCredential (Chrome and Edge 132, Safari 26; not Firefox), and its WebAuthn ceremony
 * to read a passkey's user handle. The browser checks the RP ID against the page's origin as for any ceremony, and
 * resolves a signal once its options are well formed, never telling whether a password manager
 * renamed a passkey.
 */

export type PasskeySignalOutcome = "sent" | "unsupported";

/** Same as passkey-signal.ts. */
export const PASSKEY_SIGNAL_TIMEOUT_MS = 10_000;

/** Longest prompt to read a user handle, as the browser counts it. */
const PROMPT_TIMEOUT_MS = 120_000;

type SignalApi = {
  signalCurrentUserDetails?: (options: CurrentUserDetailsOptions) => Promise<void>;
  signalUnknownCredential?: (options: UnknownCredentialOptions) => Promise<void>;
};

function signalApi(): SignalApi | undefined {
  return typeof PublicKeyCredential === "undefined" ? undefined : PublicKeyCredential;
}

/** Same as passkey-signal.ts. */
export function canSignalPasskeys(): boolean {
  return typeof signalApi()?.signalCurrentUserDetails === "function";
}

/** Same as passkey-signal.ts. */
export async function signalPasskeyName(
  userHandle: string,
  name: string
): Promise<PasskeySignalOutcome> {
  const api = signalApi();
  if (typeof api?.signalCurrentUserDetails !== "function") return "unsupported";
  const options: CurrentUserDetailsOptions = {
    rpId: getPasskeyRpId(),
    userId: bytesToBase64Url(hexToBytes(userHandle)),
    name,
    displayName: name
  };
  // Never awaited without a limit: Safari 26.0 and 26.1 left signalAllAcceptedCredentials, a
  // method of the same API, pending for good (WebKit bug 298951).
  const taken = await within(
    api.signalCurrentUserDetails(options).then(() => true),
    PASSKEY_SIGNAL_TIMEOUT_MS
  );
  if (taken === null) throw new Error("The browser did not take the passkey's new name in time");
  return "sent";
}

/** Same as passkey-signal.ts. */
export async function signalUnknownPasskey(
  credentialId: ArrayBuffer
): Promise<PasskeySignalOutcome> {
  const api = signalApi();
  if (typeof api?.signalUnknownCredential !== "function") return "unsupported";
  const options: UnknownCredentialOptions = {
    rpId: getPasskeyRpId(),
    credentialId: bytesToBase64Url(new Uint8Array(credentialId))
  };
  // Never awaited without a limit, as signalCurrentUserDetails.
  const taken = await within(
    api.signalUnknownCredential(options).then(() => true),
    PASSKEY_SIGNAL_TIMEOUT_MS
  );
  if (taken === null) throw new Error("The browser did not take the unknown passkey in time");
  return "sent";
}

/**
 * Same as passkey-signal.ts, with `navigator.credentials.get`. The browser names a dismissed
 * prompt, its timeout and a passkey it does not have alike (NotAllowedError): all `cancelled`.
 */
export async function readPasskeyUserHandle(credentialId: ArrayBuffer): Promise<string | null> {
  const credentials = typeof navigator === "undefined" ? undefined : navigator.credentials;
  if (!credentials || !signalApi()) {
    throw new PasskeyError("unsupported", "This browser has no WebAuthn");
  }
  const expected = new Uint8Array(credentialId.slice(0));
  let answer: Credential | null;
  try {
    answer = await credentials.get({
      publicKey: {
        challenge: new Uint8Array(secureRandomBytes(32)),
        rpId: getPasskeyRpId(),
        allowCredentials: [{ type: "public-key", id: expected }],
        userVerification: "preferred",
        timeout: PROMPT_TIMEOUT_MS
      }
    });
  } catch (error) {
    if (error instanceof PasskeyError) throw error;
    const name = (error as { name?: unknown } | null)?.name;
    const cancelled = name === "NotAllowedError" || name === "AbortError";
    throw new PasskeyError(
      cancelled ? "cancelled" : "failed",
      cancelled ? "The passkey prompt was dismissed" : "The passkey prompt failed",
      { cause: error }
    );
  }
  const assertion = answer as PublicKeyCredential | null;
  if (!assertion || bytesToHex(new Uint8Array(assertion.rawId)) !== bytesToHex(expected)) {
    throw new PasskeyError("failed", "Another passkey than the account's answered");
  }
  const { userHandle } = assertion.response as AuthenticatorAssertionResponse;
  return userHandle && userHandle.byteLength > 0 ? bytesToHex(new Uint8Array(userHandle)) : null;
}
