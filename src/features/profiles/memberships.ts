import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { useEffect } from "react";
import { Platform } from "react-native";

import { MAX_PROFILE_SLOTS, MAX_SAVED_MEMBERSHIPS } from "@/config/profiles";
import {
  getAccountSettings,
  getAccountWalletId,
  subscribeAccount,
  updateAccount,
  whenAccountSynced,
  whenBackedUp,
  type BackupOutcome
} from "@/features/account/session";
import { notePreviewsArrival } from "@/lib/feature-previews/arrival";
import { logFailure } from "@/lib/log/log";
import { readySlots, type PendingMemberships } from "@/lib/profiles/registry-format";
import {
  TooManyProfilesError,
  addSlot,
  deviceProfiles,
  loadDeviceProfiles,
  updateDeviceProfiles
} from "@/lib/profiles/registry";
import { otherSlotOfTeam } from "@/lib/profiles/teams";
import { secureRandomBytes } from "@/lib/random";
import { nowUnix } from "@/lib/rates/snapshot";
import { liveRelays } from "@/lib/relays/retired";
import { loadStoredRelays, saveStoredRelays } from "@/lib/relays/store";
import { fetchChannel, type TeamChannel } from "@/lib/team/channel";
import { deriveMemberKeys } from "@/lib/team/keys";
import {
  deviceEvent,
  fetchDevices,
  hasLeft,
  publishMemberRecordToMajority
} from "@/lib/team/member-records";
import { MEMBERSHIP_VERSION, type Membership } from "@/lib/team/membership";
import { loadMembership, saveMembership } from "@/lib/team/membership-store";
import type { SavedMembership } from "@/lib/team/saved-membership";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";
import { MEMBER_PROFILE_VERSION, isMemberProfile } from "@/lib/terminal/model";
import { loadTerminalProfile, saveTerminalProfile } from "@/lib/terminal/profile";

/*
 * The employee's profiles kept with the device's account (its settings' `memberships`,
 * src/lib/team/saved-membership.ts): each time the account opens, those of the device's slots that
 * the account does not keep yet are added (saveDeviceMemberships). After "Log out", or on another
 * phone, they come back by themselves once the account is logged in there, without a new
 * invitation (restorePendingMemberships). The same device id goes on: for the business, the same
 * employee. One installation at a time holds a profile: the one that opens it again names itself in
 * its device record, the one before leaves (src/features/team/member.ts).
 */

/** The employee's profiles of the device's slots, as the account keeps them. */
export async function membershipsOnDevice(now: number = nowUnix()): Promise<SavedMembership[]> {
  const profiles = await loadDeviceProfiles();
  const kept: SavedMembership[] = [];
  for (const entry of readySlots(profiles)) {
    if (entry.kind !== "member") continue;
    const [membership, profile, relays] = await Promise.all([
      loadMembership(entry.slot),
      loadTerminalProfile(entry.slot),
      loadStoredRelays(entry.slot)
    ]);
    if (!membership || !profile || !isMemberProfile(profile) || !relays) continue;
    if (profile.team !== membership.team) continue;
    kept.push({
      team: membership.team,
      secret: membership.secret,
      name: membership.name,
      deviceId: membership.deviceId,
      joinedAt: membership.joinedAt,
      businessName: profile.businessName,
      relays,
      holder: membership.holder ?? null,
      savedAt: now
    });
  }
  return kept;
}

/** Whether two kept profiles say the same (their dates apart). */
function sameKept(a: SavedMembership, b: SavedMembership): boolean {
  return (
    a.secret === b.secret &&
    a.name === b.name &&
    a.deviceId === b.deviceId &&
    a.joinedAt === b.joinedAt &&
    a.businessName === b.businessName &&
    a.holder === b.holder &&
    a.relays.join() === b.relays.join()
  );
}

/**
 * `kept` with `onDevice` in it: a team the account keeps already takes what the device holds of
 * it now (its relays, its name), unless the account names another holder: another installation
 * opened it since, this device's copy is the one before (it leaves at its next read, member.ts). A
 * new team goes last, while there is room (MAX_SAVED_MEMBERSHIPS). Resolves with the list and the
 * device's profiles left out (no room).
 */
export function mergeMemberships(
  kept: readonly SavedMembership[],
  onDevice: readonly SavedMembership[]
): { memberships: SavedMembership[]; left: SavedMembership[] } {
  const memberships = kept.map((saved) => {
    const here = onDevice.find((membership) => membership.team === saved.team);
    if (!here || sameKept(here, saved)) return saved;
    return saved.holder !== null && here.holder !== saved.holder ? saved : here;
  });
  const left: SavedMembership[] = [];
  for (const membership of onDevice) {
    if (memberships.some((saved) => saved.team === membership.team)) continue;
    if (memberships.length < MAX_SAVED_MEMBERSHIPS) memberships.push(membership);
    else left.push(membership);
  }
  return { memberships, left };
}

/**
 * What became of the device's employee's profiles: those the account does not keep, by their
 * business's name (no room in the account, or its backup not taken by a majority of its relays).
 */
export type MembershipsKept = { notKept: string[] };

/** Whether two lists hold the same entries (the same objects, mergeMemberships), in order. */
function sameList(a: readonly SavedMembership[], b: readonly SavedMembership[]): boolean {
  return a.length === b.length && a.every((membership, index) => membership === b[index]);
}

/**
 * Keeps the device's employee's profiles with the open account (mergeMemberships), once the relays'
 * answer at its opening was handled: never over another device's newer settings, and from the
 * settings as they are when the change is written (another change meanwhile loses nothing).
 * `publish`: the settings are backed up even when they keep every one already, as "Log out" asks
 * (an earlier backup may have reached no majority: the profiles would be on this device only).
 * Resolves with those the account does not keep (MembershipsKept) once the backup went out: all of
 * the device's when no majority of the account's relays took it. Never rejects.
 */
export async function saveDeviceMemberships({
  publish = false
}: { publish?: boolean } = {}): Promise<MembershipsKept> {
  let onDevice: SavedMembership[] = [];
  const names = (memberships: readonly SavedMembership[]) =>
    memberships.map((membership) => membership.businessName);
  try {
    await whenAccountSynced();
    const settings = getAccountSettings();
    if (!settings) return { notKept: [] };
    onDevice = await membershipsOnDevice();
    if (onDevice.length === 0) return { notKept: [] };
    const now = mergeMemberships(settings.memberships, onDevice);
    if (!publish && sameList(now.memberships, settings.memberships)) {
      return { notKept: names(now.left) };
    }
    let left = now.left;
    const saved = await updateAccount((current) => {
      const merged = mergeMemberships(current.memberships, onDevice);
      left = merged.left;
      return { memberships: merged.memberships };
    });
    const outcome: BackupOutcome = await whenBackedUp(saved);
    // Not on the relays: a "Log out" would lose them.
    return { notKept: names(outcome === "published" ? left : onDevice) };
  } catch (error) {
    logFailure("Keeping the employee's profiles with the account failed", error);
    if (onDevice.length === 0) onDevice = await membershipsOnDevice().catch(() => []);
    return { notKept: names(onDevice) };
  }
}

/**
 * At each opening of the account: the employee's profiles it keeps that wait for this device come
 * back first (restorePendingMemberships), then the device's are kept with the account.
 */
export function useMembershipsKeeper(walletId: string): void {
  useEffect(() => {
    let opened: string | null = null;
    const onAccount = () => {
      const now = getAccountWalletId();
      if (now !== opened) {
        opened = now;
        if (now?.toLowerCase() === walletId.toLowerCase()) {
          void restorePendingMemberships(walletId).then(() => saveDeviceMemberships());
        }
      }
    };
    onAccount();
    return subscribeAccount(onAccount);
  }, [walletId]);
}

/** A kept profile as its business's relays tell it now. */
export type MembershipCheck =
  /** Its channel is active: it can be opened on this device. */
  | { status: "active"; channel: Extract<TeamChannel, { status: "active" }> }
  /** Removed by the business, the business deleted, or left ("Leave the business"). */
  | { status: "gone" }
  /** No majority of its relays answered: not known. */
  | { status: "unchecked" };

/**
 * Reads `saved`'s channel and device record on its relays (MembershipCheck): "unchecked" unless a
 * majority told both (a departure may be missing). Never rejects.
 */
export async function checkSavedMembership(saved: SavedMembership): Promise<MembershipCheck> {
  try {
    const keys = deriveMemberKeys(hexToBytes(saved.secret));
    const relays = liveRelays(saved.relays);
    const [found, devices] = await Promise.all([
      fetchChannel(saved.team, keys, TEAM_TIMEOUT_MS.waiting, relays),
      fetchDevices([{ id: saved.deviceId, keys }], relays)
    ]);
    if (found.status === "deleted") return { status: "gone" };
    if (found.status === "found" && found.channel.status === "removed") return { status: "gone" };
    const device = devices?.get(saved.deviceId) ?? null;
    if (device && device.deviceId === saved.deviceId && hasLeft(device)) return { status: "gone" };
    if (devices === null) return { status: "unchecked" };
    if (found.status === "found" && found.channel.status === "active") {
      return { status: "active", channel: found.channel };
    }
    return { status: "unchecked" };
  } catch (error) {
    logFailure("Checking a kept employee's profile failed", error);
    return { status: "unchecked" };
  }
}

/** Forgets the kept profile of `team` from the open account (it ended). Never rejects. */
export async function forgetSavedMembership(team: string): Promise<void> {
  try {
    await updateAccount((settings) => ({
      memberships: settings.memberships.filter((saved) => saved.team !== team)
    }));
  } catch (error) {
    logFailure("Forgetting a kept employee's profile failed", error);
  }
}

/** Why a kept profile was not opened again. */
export class RestoreError extends Error {
  readonly code: "inactive" | "unreachable";

  constructor(code: "inactive" | "unreachable", message: string) {
    super(message);
    this.name = "RestoreError";
    this.code = code;
  }
}

function devicePlatform(): "ios" | "android" | "web" {
  return Platform.OS === "ios" ? "ios" : Platform.OS === "android" ? "android" : "web";
}

/** The opening of a kept profile under way: one at a time (each makes a slot). */
let restoring: Promise<RestoreOutcome> | null = null;

/** What became of a kept profile opened again. */
export type RestoreOutcome =
  /** A slot of its own holds it now. */
  | "restored"
  /** The device holds it already. */
  | "here";

/**
 * Opens `saved` again on this device, in a slot of its own, the profile shown staying: its channel
 * read (active only), its device record published again, dated now and naming this installation (a
 * majority of its relays took it: the installation that held it before leaves at its next read),
 * then the new slot holds its membership, relays and point of sale, and the account keeps the new
 * holder. Opened, its first read of the channel (syncMembership) saves the rest (the registry key,
 * the catalogue, the options, the logo, the lot). One at a time: a second waits for the first.
 * Rejects with RestoreError ("inactive": the profile ended, the caller forgets it), or
 * TooManyProfilesError (registry.ts) past the slots a device keeps; nothing changed then.
 */
export function restoreMembership(saved: SavedMembership): Promise<RestoreOutcome> {
  const run = (restoring ?? Promise.resolve("here" as const))
    .catch(() => undefined)
    .then(() => restore(saved));
  restoring = run;
  void run
    .finally(() => {
      if (restoring === run) restoring = null;
    })
    .catch(() => undefined);
  return run;
}

async function restore(saved: SavedMembership): Promise<RestoreOutcome> {
  if ((await otherSlotOfTeam(saved.team)) !== null) return "here";
  const check = await checkSavedMembership(saved);
  if (check.status === "gone") throw new RestoreError("inactive", "The profile ended");
  if (check.status !== "active") throw new RestoreError("unreachable", "Its relays did not answer");
  const { channel } = check;
  const keys = deriveMemberKeys(hexToBytes(saved.secret));
  const holder = bytesToHex(secureRandomBytes(16));
  const arrivedAt = Math.max(nowUnix(), saved.joinedAt + 1);
  const relays = channel.relays;
  // No room for its slot: said before anything is published (addSlot would refuse it after).
  if (readySlots(await loadDeviceProfiles()).length >= MAX_PROFILE_SLOTS) {
    throw new TooManyProfilesError();
  }
  try {
    await publishMemberRecordToMajority(
      keys,
      deviceEvent(
        keys,
        {
          version: 1,
          deviceId: saved.deviceId,
          platform: devicePlatform(),
          joinedAt: saved.joinedAt,
          holder
        },
        arrivedAt
      ),
      relays
    );
  } catch (error) {
    logFailure("Publishing the device of a profile opened again failed", error);
    throw new RestoreError("unreachable", "No majority of the relays took the device");
  }
  const membership: Membership = {
    version: MEMBERSHIP_VERSION,
    team: saved.team,
    secret: saved.secret,
    name: channel.name,
    deviceId: saved.deviceId,
    joinedAt: saved.joinedAt,
    holder,
    arrivedAt
  };
  const slot = (await addSlot("member", { activate: false })).nextSlot - 1;
  const { lightningAddress, businessName, currency } = channel.profile;
  await saveStoredRelays(relays, slot);
  await saveMembership(membership, slot);
  // A profile new to the device: the feature previews of this version and earlier are not new to it.
  await notePreviewsArrival(slot);
  await saveTerminalProfile(
    {
      version: MEMBER_PROFILE_VERSION,
      team: saved.team,
      memberName: channel.name,
      lightningAddress,
      businessName,
      currency
    },
    slot
  );
  await updateAccount((settings) => ({
    memberships: settings.memberships.map((kept) =>
      kept.team === saved.team
        ? {
            ...kept,
            holder,
            relays: [...relays],
            businessName,
            name: channel.name,
            savedAt: nowUnix()
          }
        : kept
    )
  })).catch((error: unknown) => {
    // Kept as it was: its next opening on a device of the account writes it again.
    logFailure("Keeping the profile opened again with the account failed", error);
  });
  return "restored";
}

/**
 * A login of the account of `walletId` on this device: every employee's profile it keeps comes
 * back by itself at its opening (restorePendingMemberships). Never rejects.
 */
export async function noteAccountLogin(walletId: string): Promise<void> {
  try {
    await updateDeviceProfiles((current) => ({
      ...current,
      pendingMemberships: { account: walletId.toLowerCase(), teams: null }
    }));
  } catch (error) {
    logFailure("Noting the account's login failed", error);
  }
}

/** The kept profiles that wait for this device, for the account of `walletId`; null for none. */
export function pendingMembershipsOf(
  walletId: string,
  pending: PendingMemberships | undefined = deviceProfiles()?.pendingMemberships
): PendingMemberships | null {
  return pending && pending.account === walletId.toLowerCase() ? pending : null;
}

/** Those of `teams` still waiting, written for the account of `walletId` (none: forgotten). */
async function keepPending(walletId: string, teams: string[]): Promise<void> {
  try {
    await updateDeviceProfiles((current) => {
      if (!pendingMembershipsOf(walletId, current.pendingMemberships)) return null;
      return {
        ...current,
        pendingMemberships:
          teams.length > 0 ? { account: walletId.toLowerCase(), teams } : undefined
      };
    });
  } catch (error) {
    logFailure("Noting the employee's profiles to open again failed", error);
  }
}

let restoringPending: Promise<void> | null = null;

/**
 * The employee's profiles the open account (`walletId`) keeps that wait for this device (after a
 * login here: every one; then those not opened yet) opened again by themselves (restoreMembership),
 * the profile shown staying. Those ended are forgotten; those its relays, or the room left on the
 * device, kept from opening wait for the next opening of the account. One run at a time. Never
 * rejects.
 */
export function restorePendingMemberships(walletId: string): Promise<void> {
  restoringPending ??= restorePending(walletId).finally(() => {
    restoringPending = null;
  });
  return restoringPending;
}

async function restorePending(walletId: string): Promise<void> {
  try {
    const pending = pendingMembershipsOf(walletId, (await loadDeviceProfiles()).pendingMemberships);
    if (!pending) return;
    await whenAccountSynced();
    if (getAccountWalletId()?.toLowerCase() !== walletId.toLowerCase()) return;
    const kept = getAccountSettings()?.memberships ?? [];
    const waiting = kept.filter(
      (saved) => pending.teams === null || pending.teams.includes(saved.team)
    );
    const left: string[] = [];
    for (const saved of waiting) {
      try {
        await restoreMembership(saved);
      } catch (error) {
        if (error instanceof RestoreError && error.code === "inactive") {
          await forgetSavedMembership(saved.team);
          continue;
        }
        logFailure("Opening a kept employee's profile again failed", error);
        left.push(saved.team);
      }
    }
    await keepPending(walletId, left);
  } catch (error) {
    logFailure("Opening the kept employee's profiles again failed", error);
  }
}

/**
 * Opens `saved` again now (its row of "Settings", after it could not be by itself): then waits no
 * more. Rejects as restoreMembership, an ended profile forgotten.
 */
export async function retryPendingMembership(
  walletId: string,
  saved: SavedMembership
): Promise<RestoreOutcome> {
  const drop = async () => {
    const pending = pendingMembershipsOf(walletId);
    if (pending?.teams)
      await keepPending(
        walletId,
        pending.teams.filter((team) => team !== saved.team)
      );
  };
  try {
    const outcome = await restoreMembership(saved);
    await drop();
    return outcome;
  } catch (error) {
    if (error instanceof RestoreError && error.code === "inactive") {
      await forgetSavedMembership(saved.team);
      await drop();
    }
    throw error;
  }
}
