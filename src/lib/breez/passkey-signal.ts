import { bytesToHex } from "@noble/hashes/utils.js";
import { requireOptionalNativeModule } from "expo";

import { secureRandomBytes } from "@/lib/random";
import { withSystemUi } from "@/lib/system-ui";
import { within } from "@/lib/within";

import { getPasskeyRpId } from "./config";
import { PasskeyError } from "./errors";

/*
 * Renames a passkey of the app in the password managers of the device: the platforms' Signal API,
 * WebAuthn's signalCurrentUserDetails (modules/passkey-signal: AuthenticationServices on iOS 26+,
 * androidx.credentials on Android). The passkey is named by its user handle, which the account
 * keeps from its creation (MerchantSettings.passkeyUserHandle), or reads once with a prompt of its
 * own (readPasskeyUserHandle): the Breez SDK's logins do not give it. The same API reports a
 * passkey the app just created but can never use as unknown (signalUnknownPasskey,
 * signalUnknownCredential): a password manager may then remove it.
 *
 * A report, not a command: the platform passes it to every password manager enabled on the device
 * and never tells whether one renamed a passkey (Google Password Manager and Apple Passwords do;
 * many others, and security keys, ignore it). "sent" only means the platform took it.
 */

/** "unsupported": this platform or OS version has no such API (nothing was sent). */
export type PasskeySignalOutcome = "sent" | "unsupported";

/** Longest wait for the platform to take the report: it never asks the user anything. */
export const PASSKEY_SIGNAL_TIMEOUT_MS = 10_000;

/** What the prompt of readUserHandle answers: lowercase hex, `userHandle` absent when none. */
type PasskeyAnswer = { credentialId: string; userHandle?: string };

type PasskeySignalModule = {
  isSupported(): boolean;
  /** True once taken; false where the OS has no such API. */
  signalCurrentUserDetails(rpId: string, userHandle: string, name: string): Promise<boolean>;
  /** Same answers; absent from a binary built before it. */
  signalUnknownCredential?(rpId: string, credentialId: string): Promise<boolean>;
  /** Rejects with the code ERR_PASSKEY_CANCELLED for a dismissed prompt. */
  readUserHandle(rpId: string, credentialId: string, challenge: string): Promise<PasskeyAnswer>;
};

// The app's own native module (modules/passkey-signal): absent from Jest and from a binary built
// before it.
const native = requireOptionalNativeModule<PasskeySignalModule>("PasskeySignal");

/** Whether this device can report a passkey's new name at all (iOS 26+, Android). */
export function canSignalPasskeys(): boolean {
  try {
    return native?.isSupported() === true;
  } catch {
    return false;
  }
}

/**
 * Reports `name` as the name of the passkey of `userHandle` (lowercase hex) for the RP ID of this
 * build. Rejects when the platform refused it or did not answer within PASSKEY_SIGNAL_TIMEOUT_MS.
 */
export async function signalPasskeyName(
  userHandle: string,
  name: string
): Promise<PasskeySignalOutcome> {
  if (!native) return "unsupported";
  const taken = await within(
    native.signalCurrentUserDetails(getPasskeyRpId(), userHandle, name),
    PASSKEY_SIGNAL_TIMEOUT_MS
  );
  if (taken === null) throw new Error("The platform did not take the passkey's new name in time");
  return taken ? "sent" : "unsupported";
}

/**
 * Reports the passkey `credentialId` of the RP ID of this build as unknown: a passkey created just
 * now that can never open a wallet (PasskeyError `createdUnusable`), never the account's. Same
 * answers as signalPasskeyName.
 */
export async function signalUnknownPasskey(
  credentialId: ArrayBuffer
): Promise<PasskeySignalOutcome> {
  if (typeof native?.signalUnknownCredential !== "function") return "unsupported";
  const taken = await within(
    native.signalUnknownCredential(getPasskeyRpId(), bytesToHex(new Uint8Array(credentialId))),
    PASSKEY_SIGNAL_TIMEOUT_MS
  );
  if (taken === null) throw new Error("The platform did not take the unknown passkey in time");
  return taken ? "sent" : "unsupported";
}

/**
 * The user handle (lowercase hex) of the passkey `credentialId`, read with a prompt of the system
 * pinned to that passkey: an assertion without PRF, whose signature nobody checks (the handle only
 * names the passkey in a signal). Null when the platform gave none. Rejects with a PasskeyError:
 * `cancelled` for a dismissed prompt (or the passkey not on this device, which iOS tells the same
 * way), `failed` when another passkey answered or the prompt failed, `unsupported` from a binary
 * without the module.
 */
export async function readPasskeyUserHandle(credentialId: ArrayBuffer): Promise<string | null> {
  if (!native) throw new PasskeyError("unsupported", "No passkey signal module in this binary");
  const expected = bytesToHex(new Uint8Array(credentialId));
  let answer: PasskeyAnswer;
  try {
    const rpId = getPasskeyRpId();
    const challenge = bytesToHex(secureRandomBytes(32));
    // The system's prompt over the app: coming back from it is not leaving (system-ui.ts).
    answer = await withSystemUi(() => native.readUserHandle(rpId, expected, challenge));
  } catch (error) {
    if (error instanceof PasskeyError) throw error;
    const cancelled = (error as { code?: unknown } | null)?.code === "ERR_PASSKEY_CANCELLED";
    throw new PasskeyError(
      cancelled ? "cancelled" : "failed",
      cancelled ? "The passkey prompt was dismissed" : "The passkey prompt failed",
      { cause: error }
    );
  }
  if (answer.credentialId !== expected) {
    throw new PasskeyError("failed", "Another passkey than the account's answered");
  }
  return answer.userHandle || null;
}
