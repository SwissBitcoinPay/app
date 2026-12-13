/*
 * The accounts this device migrated whose v2 IBAN is not released yet (src/features/migration/
 * bank-release.ts): the v2 server wires what the v2 account still owed in fiat to that IBAN, then
 * frees it at Mt Pelerin, from a moment it said (`retry_after`). Noted when the merchant starts in
 * bitcoin meanwhile, forgotten once a bank account is saved for the account or the merchant
 * hides the reminder. Their wallet ids (public keys, already on the device) and that moment only:
 * nothing of the bank account (neither IBAN nor amount). In the secure storage as the app's other
 * values (bank-release-store.ts; the browser's localStorage on the web).
 *
 * IRREVERSIBLE: the key's name (wiped by "Log out", device-wipe.ts) and the format: a change
 * needs a new `version`, and a value of a newer one is never written over.
 */

/** The secure storage's key. */
export const LEGACY_BANK_RELEASE_KEY = "legacy-v2-bank-release";

/** 1: `{ version, accounts: [{ wallet, from }] }`, `from` in Unix seconds. */
export const LEGACY_BANK_RELEASE_VERSION = 1;

/** More accounts than one device migrates: the oldest go beyond. */
export const MAX_BANK_RELEASES = 16;

const WALLET_ID = /^[0-9a-f]{2,130}$/;

/** When the IBAN of the v2 account of `wallet` (lower case) is free, in Unix seconds. */
export type BankRelease = { wallet: string; from: number };

/** A value of a newer version than this app writes. */
export class NewerBankReleaseError extends Error {
  constructor() {
    super("A newer app's list of the v2 IBANs to release");
    this.name = "NewerBankReleaseError";
  }
}

function isRelease(value: unknown): value is BankRelease {
  if (value === null || typeof value !== "object") return false;
  const { wallet, from } = value as Record<string, unknown>;
  return (
    typeof wallet === "string" &&
    WALLET_ID.test(wallet) &&
    typeof from === "number" &&
    Number.isSafeInteger(from) &&
    from > 0
  );
}

/** One entry per wallet, the last one kept, at most MAX_BANK_RELEASES, the newest kept. */
function deduplicated(releases: readonly BankRelease[]): BankRelease[] {
  const byWallet = new Map<string, BankRelease>();
  for (const release of releases) {
    byWallet.delete(release.wallet);
    byWallet.set(release.wallet, { wallet: release.wallet, from: release.from });
  }
  return [...byWallet.values()].slice(-MAX_BANK_RELEASES);
}

/**
 * The stored releases; empty when none or out of shape (one entry out of shape: left out);
 * NewerBankReleaseError when of a newer version.
 */
export function parseBankReleases(text: string | null): BankRelease[] {
  if (text === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return [];
  }
  if (value === null || typeof value !== "object") return [];
  const stored = value as Record<string, unknown>;
  if (typeof stored.version === "number" && stored.version > LEGACY_BANK_RELEASE_VERSION) {
    throw new NewerBankReleaseError();
  }
  if (stored.version !== LEGACY_BANK_RELEASE_VERSION || !Array.isArray(stored.accounts)) return [];
  return deduplicated(stored.accounts.filter(isRelease));
}

/** The value stored for `releases` (lower-case wallet ids, at most MAX_BANK_RELEASES). */
export function bankReleasesText(releases: readonly BankRelease[]): string {
  return JSON.stringify({
    version: LEGACY_BANK_RELEASE_VERSION,
    accounts: deduplicated(releases)
  });
}
