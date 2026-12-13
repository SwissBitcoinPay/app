import { MAX_SLOTS } from "@/lib/profiles/registry-format";

/**
 * Most profile slots a device keeps (src/lib/profiles/): its account and the teams it works for.
 * Its cards are lines of the account's slot and do not count. Past it, "Add a profile" says so.
 */
export const MAX_PROFILE_SLOTS = MAX_SLOTS;

/**
 * Most employee profiles an account keeps for its owner (its settings' `memberships`,
 * src/lib/settings/merchant.ts), to find them again on another device.
 */
export const MAX_SAVED_MEMBERSHIPS = 10;
