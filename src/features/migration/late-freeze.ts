import { getAccountWalletId } from "@/features/account/session";

import { getMigration } from "./flow";
import { freezeLegacyAccount, isFreezeOwed } from "./freeze";
import { startMigratedHistory } from "./history-import";
import { heldLegacySession, takeLegacySession } from "./legacy-session";

/*
 * The end of a v2 owner's migration without its last screen: the app restarted at the bank step,
 * whose release of the v2 IBAN asked the v2 password again and holds that session
 * (bank-release.ts); the sign-up done there, the migration no longer in memory, the point of sale
 * opens. With that session, as "Your account is up to date" does (useLegacyFreeze): the v2
 * account's freeze, then the copy of its history, in the background, no screen. What fails is
 * offered by "Settings" (LegacyFreezeSetting.tsx, LegacyHistorySetting.tsx), as after any
 * migration whose end could not.
 */

/**
 * Freezes the v2 account with the session held, then copies its history with it, once this
 * device's point of sale is prepared (the freeze pays out to its Lightning address). Nothing
 * without a session held, with a migration in memory (the session is its own, for its last
 * screen), nor for an account whose freeze is not owed. Never rejects.
 */
export async function freezeWithHeldSession(): Promise<void> {
  if (!heldLegacySession() || getMigration() !== null) return;
  const walletId = getAccountWalletId();
  if (!walletId || !(await isFreezeOwed(walletId))) return;
  const session = takeLegacySession();
  if (!session) return;
  const outcome = await freezeLegacyAccount(session);
  // Never rejects; closes the session once done.
  await startMigratedHistory(outcome.session);
}
