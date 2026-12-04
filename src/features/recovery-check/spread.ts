import { getAccountSettings } from "@/features/account/session";
import { applyToThisDevice } from "@/features/settings/account-settings";
import { syncTeamChannels } from "@/features/team/owner";

/**
 * Once the open account's check of the 12 words changed on this device (a deadline set as the
 * account is seen above the threshold, the words checked): this device's point of sale takes its
 * deadline (its options, applyToThisDevice: till mode too), then the members' channels carry it in
 * the background (syncTeamChannels), so that each employee's device and integration stops, or
 * takes payments again, on its own. Another of the owner's devices follows at its next unlock
 * (useTeamChannelsSync). Never rejects.
 */
export async function spreadRecoveryCheck(): Promise<void> {
  const settings = getAccountSettings();
  if (settings) await applyToThisDevice(settings);
  void syncTeamChannels();
}
