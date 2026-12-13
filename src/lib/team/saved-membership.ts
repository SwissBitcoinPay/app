import { MAX_SAVED_MEMBERSHIPS } from "@/config/profiles";
import { parseRelayList } from "@/lib/relays/list";

import { isName, isPublicKey, isUnixSeconds } from "./shared";

/*
 * An employee's profile kept with its owner's account (the account's settings, `memberships`,
 * src/lib/settings/merchant.ts), to open it again on another device, or on this one after "Log
 * out", without a new invitation (src/features/profiles/memberships.ts). Its membership as the
 * device keeps it (membership.ts), the business's name and relays it was read from, and which
 * installation holds it (`holder`): the profile works on one device at a time, its record names
 * the holder (member-records.ts). Backed up encrypted with the account's settings: the member's
 * secret opens the member's channel and signs its sales, it can neither spend nor read the owner's
 * settings.
 */
export type SavedMembership = {
  team: string;
  /** The member's secret (hex). */
  secret: string;
  /** The member's name, as the owner typed it. */
  name: string;
  /** The device's id in the team (MemberDevice): the same on every device it opens on. */
  deviceId: string;
  joinedAt: number;
  /** The business's name when it was kept: shown before its channel is read again. */
  businessName: string;
  /** The business's relays when it was kept: where its channel is read. */
  relays: string[];
  /** The installation that holds it (hex, 16 bytes), null for one joined before holders. */
  holder: string | null;
  /** Unix seconds: when it was kept or last changed. */
  savedAt: number;
};

const HOLDER = /^[0-9a-f]{32}$/;

/** Whether `value` is an installation's holder id (16 bytes, lowercase hex). */
export function isHolder(value: unknown): value is string {
  return typeof value === "string" && HOLDER.test(value);
}

function isSavedMembership(value: unknown): value is SavedMembership {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  return (
    Object.keys(m).length === 9 &&
    isPublicKey(m.team) &&
    typeof m.secret === "string" &&
    /^[0-9a-f]{64}$/.test(m.secret) &&
    isName(m.name) &&
    typeof m.deviceId === "string" &&
    /^[0-9a-f]{32}$/.test(m.deviceId) &&
    isUnixSeconds(m.joinedAt) &&
    typeof m.businessName === "string" &&
    m.businessName.trim() !== "" &&
    m.businessName.length <= 200 &&
    parseRelayList(m.relays) !== null &&
    (m.holder === null || isHolder(m.holder)) &&
    isUnixSeconds(m.savedAt)
  );
}

/** Whether `value` is the account's kept profiles: at most MAX_SAVED_MEMBERSHIPS, a team once. */
export function isSavedMemberships(value: unknown): value is SavedMembership[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_SAVED_MEMBERSHIPS &&
    value.every(isSavedMembership) &&
    new Set(value.map((membership: SavedMembership) => membership.team)).size === value.length
  );
}
