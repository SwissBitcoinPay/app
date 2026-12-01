import { PasskeyError } from "@/lib/breez/errors";
import {
  canSignalPasskeys,
  readPasskeyUserHandle,
  signalPasskeyName,
  type PasskeySignalOutcome
} from "@/lib/breez/passkey-signal";
import { logFailure } from "@/lib/log/log";
import { isPasskeyUserHandle, type MerchantSettings } from "@/lib/settings/merchant";

import {
  getAccountCredentialId,
  getAccountSettings,
  getAccountWalletId,
  isAccountOpenedByWords,
  updateAccount
} from "./session";

/**
 * What became of a rename of the account's passkey: "unknownPasskey" when the account does not know
 * its passkey's user handle (MerchantSettings.passkeyUserHandle: an account of before, or one a
 * login started), "failed" when the platform refused the report or did not answer, "cancelled"
 * when the prompt that reads the handle was dismissed; nothing was sent in any of them.
 */
export type PasskeyRename = PasskeySignalOutcome | "unknownPasskey" | "failed" | "cancelled";

/**
 * Reports the business's name as the new name of the account's passkey to the device's password
 * managers ("Business name", account-settings.ts): the one the system's prompt shows when the
 * passkey is asked. Whether a password manager renames it is never told (passkey-signal.ts). Never
 * rejects: a failure is logged, the rename of the business stays.
 */
export async function renameAccountPasskey(
  settings: Pick<MerchantSettings, "businessName" | "passkeyUserHandle">
): Promise<PasskeyRename> {
  const { passkeyUserHandle, businessName } = settings;
  if (!passkeyUserHandle) return "unknownPasskey";
  try {
    return await signalPasskeyName(passkeyUserHandle, businessName);
  } catch (error) {
    logFailure("Renaming the account's passkey failed", error);
    return "failed";
  }
}

/**
 * Whether "Business name" can offer to rename the passkey of an account that does not know its
 * user handle (renameUnknownAccountPasskey): this device can report a passkey's name, and the
 * account was opened by a passkey the platform named (getAccountCredentialId), the prompt being
 * pinned to it. Never for an account opened with its 12 words.
 */
export function canRenameUnknownPasskey(): boolean {
  const settings = getAccountSettings();
  return (
    settings !== null &&
    settings.passkeyUserHandle === null &&
    !isAccountOpenedByWords() &&
    getAccountCredentialId() !== null &&
    canSignalPasskeys()
  );
}

/**
 * Renames the passkey of an account that does not know its user handle, after the business: one
 * prompt of the system, pinned to the passkey that opened the account (readPasskeyUserHandle),
 * reads the handle, which the account keeps from then on (its settings, so its other devices
 * rename it too); then the report, as renameAccountPasskey. Only that passkey can answer: the
 * handle is the account's. Never rejects: "cancelled" for a dismissed prompt, a failure logged.
 */
export async function renameUnknownAccountPasskey(): Promise<PasskeyRename> {
  const walletId = getAccountWalletId();
  const credentialId = getAccountCredentialId();
  if (!walletId || !credentialId || isAccountOpenedByWords()) return "unknownPasskey";
  let handle: string | null;
  try {
    handle = await readPasskeyUserHandle(credentialId);
  } catch (error) {
    if (error instanceof PasskeyError && error.code === "cancelled") return "cancelled";
    logFailure("Reading the account passkey's user handle failed", error);
    return "failed";
  }
  if (!isPasskeyUserHandle(handle)) {
    logFailure("The account's passkey gave no user handle the settings can keep");
    return "failed";
  }
  // Another account opened during the prompt: the handle is not its own.
  if (getAccountWalletId() !== walletId) return "unknownPasskey";
  // One known meanwhile (another of the owner's devices) stays, unwritten: it is the same passkey's.
  const known = getAccountSettings();
  if (known?.passkeyUserHandle) return renameAccountPasskey(known);
  let settings: MerchantSettings;
  try {
    settings = await updateAccount((current) =>
      current.passkeyUserHandle ? {} : { passkeyUserHandle: handle }
    );
  } catch (error) {
    logFailure("Keeping the account passkey's user handle failed", error);
    return "failed";
  }
  return renameAccountPasskey(settings);
}
