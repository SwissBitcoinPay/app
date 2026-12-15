import {
  accountRecord,
  loadAccountRecord,
  saveAccountRecord,
  useAccountRecord
} from "@/features/terminal/account-record";
import { sameBankCardLink, type BankCardLink } from "@/lib/tap-to-pay/link";
import { BANK_CARD_RECORD_VERSION } from "@/lib/tap-to-pay/store-format";
import { loadBankCardRecord, saveBankCardRecord } from "@/lib/tap-to-pay/store";
import type { TerminalProfile } from "@/lib/terminal/model";

/*
 * The Stripe link this device takes bank cards with, for the account of its point of sale: the
 * owner's devices save it from the account's settings (applyToThisDevice of account-settings.ts),
 * an employee's from its channel (member.ts), so that the point of sale takes bank cards in till
 * mode too, the account closed. None (null) once the settings or the channel no longer carry it:
 * "Disconnect Stripe", the employees' switch turned off, the employee removed.
 */

const links = accountRecord<BankCardLink | null>({
  read: async () => {
    const saved = await loadBankCardRecord();
    return saved ? { account: saved.account, value: saved.link } : null;
  },
  write: (account, link) =>
    saveBankCardRecord({ version: BANK_CARD_RECORD_VERSION, account, link }),
  same: sameBankCardLink
});

/** Saves the Stripe link of `account` (profileAccount), null for none, unless it is the one saved. */
export function saveDeviceBankCardLink(account: string, link: BankCardLink | null): Promise<void> {
  return saveAccountRecord(links, account, link);
}

/** The Stripe link of `profile`'s account on this device, null without. */
export function loadDeviceBankCardLink(profile: TerminalProfile): Promise<BankCardLink | null> {
  return loadAccountRecord(links, profile);
}

/** The Stripe link of `profile`'s account: undefined while it is read, null without. */
export function useDeviceBankCardLink(profile: TerminalProfile): BankCardLink | null | undefined {
  return useAccountRecord(links, profile);
}
