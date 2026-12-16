import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import { noteInvoiceWait } from "@/features/profiles/guards";
import {
  RestoreError,
  checkSavedMembership,
  membershipsOnDevice,
  noteAccountLogin,
  restoreMembership,
  restorePendingMemberships,
  retryPendingMembership,
  saveDeviceMemberships
} from "@/features/profiles/memberships";
import { resetDeviceRelays } from "@/features/relays/device-relays";
import {
  LeaveError,
  departTeam,
  joinTeam,
  previewInvite,
  resetMembershipCache
} from "@/features/team/member";
import { inviteEmployee } from "@/features/team/owner";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import * as appInfo from "@/lib/app-info";
import { walletSecret } from "@/lib/breez/seed";
import { FEATURE_PREVIEWS_KEY, parseStoredPreviews } from "@/lib/feature-previews/state-format";
import {
  TooManyProfilesError,
  addSlot,
  deviceProfiles,
  loadDeviceProfiles,
  noteSlotProfile,
  resetDeviceProfiles
} from "@/lib/profiles/registry";
import { MAX_SLOTS } from "@/lib/profiles/registry-format";
import { setActiveSlot } from "@/lib/profiles/slots";
import { saveStoredRelays } from "@/lib/relays/store";
import { inviteLinkOf } from "@/lib/team/invite";
import { deriveMemberKeys, deriveTeamKeys, memberSecret } from "@/lib/team/keys";
import * as memberRecords from "@/lib/team/member-records";
import { loadMembership, saveMembership } from "@/lib/team/membership-store";
import type { MemberTerminalProfile, SavedTerminalProfile } from "@/lib/terminal/model";
import { loadTerminalProfile, saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import type * as AppReloadFake from "../../jest/app-reload";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";

jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn()
}));
jest.mock("../config/team", () => ({
  ...jest.requireActual("../config/team"),
  getInviteOrigin: () => "https://web.example"
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const appReload = jest.requireMock<typeof AppReloadFake>("@/features/profiles/reload");

const ADDRESS = "sattleme02c6047f94@breez.tips";

jest.setTimeout(20_000);

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

/** The owner's device: its account open, its point of sale prepared (slot 0). */
async function ownerDevice(): Promise<void> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: ADDRESS,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

/** Another device, launched: the relays stay, nothing of this device's storage does. */
async function newDevice(): Promise<void> {
  closeAccount();
  fileSystem.resetFileSystem();
  secureStore.resetSecureStore();
  resetTerminalProfileCache();
  resetMembershipCache();
  resetDeviceRelays();
  resetDeviceProfiles();
  await loadDeviceProfiles();
}

/** The business's invitation of `name`, then a device of the employee's that joined with it. */
async function employeeDevice(name = "Alice") {
  await ownerDevice();
  const { url, member } = await inviteEmployee(name);
  const keys = deriveMemberKeys(memberSecret(deriveTeamKeys(walletSecret(testSeed())), member.id));
  await newDevice();
  await joinTeam(await previewInvite(inviteLinkOf(url)!));
  // Noted as the profile was published (profile-cache.ts): settled first.
  await noteSlotProfile(0, "member");
  const membership = (await loadMembership())!;
  const [saved] = await membershipsOnDevice();
  return { member, keys, membership, saved: saved! };
}

/** The device record of `member` as a majority of the relays give it. */
async function deviceRecordOf(id: string, keys: ReturnType<typeof deriveMemberKeys>) {
  return (await memberRecords.fetchDevices([{ id, keys }], DEFAULT_RELAYS))?.get(id) ?? null;
}

describe("an employee's profile kept with the account", () => {
  it("is read from the device's employee's slot as the account keeps it", async () => {
    const { membership, saved } = await employeeDevice();
    expect(saved).toMatchObject({
      team: membership.team,
      secret: membership.secret,
      deviceId: membership.deviceId,
      joinedAt: membership.joinedAt,
      holder: membership.holder
    });
  });

  it("opens again on another phone: a slot of its own, its record naming this installation", async () => {
    const { member, keys, membership, saved } = await employeeDevice();
    await newDevice();
    await expect(checkSavedMembership(saved)).resolves.toMatchObject({ status: "active" });
    await expect(restoreMembership(saved)).resolves.toBe("restored");
    // Beside the profile shown, which stays: no reload.
    expect(appReload.reloads).toEqual([]);
    expect(deviceProfiles()!.active).toEqual({ slot: 0, cardId: null });
    const slot = 1;
    expect(deviceProfiles()!.slots).toEqual([{ slot, kind: "member", state: "ready" }]);
    // Its membership and point of sale in that slot, the same device id, another holder.
    const restored = (await loadMembership(slot))!;
    expect(restored).toMatchObject({ team: membership.team, deviceId: membership.deviceId });
    expect(restored.holder).toMatch(/^[0-9a-f]{32}$/);
    expect(restored.holder).not.toBe(membership.holder);
    expect(await loadTerminalProfile(slot)).toMatchObject({ team: membership.team });
    // The installation that held it before leaves at its next read (member.ts): its record names
    // this one now.
    await expect(deviceRecordOf(member.id, keys)).resolves.toMatchObject({
      deviceId: membership.deviceId,
      holder: restored.holder
    });
  });

  it("starts the feature previews from the app's version, in the slot it came to", async () => {
    const version = jest.spyOn(appInfo, "getAppInfo").mockReturnValue({
      version: "3.2.0",
      variant: "production",
      buildNumber: null,
      commit: null,
      updates: null
    });
    const previewsIn = (key: string) => parseStoredPreviews(secureStore.items.get(key) ?? null);
    try {
      // Joined: the device's slot in use.
      const { saved } = await employeeDevice();
      expect(previewsIn(FEATURE_PREVIEWS_KEY)).toEqual({ since: "3.2.0", seen: [] });
      // Opened again on another phone, in a slot of its own.
      await newDevice();
      await expect(restoreMembership(saved)).resolves.toBe("restored");
      expect(previewsIn(`${FEATURE_PREVIEWS_KEY}.1`)).toEqual({ since: "3.2.0", seen: [] });
      expect(previewsIn(FEATURE_PREVIEWS_KEY)).toBeNull();
    } finally {
      version.mockRestore();
    }
  });

  it("changes nothing when its team is on the device already, publishing nothing", async () => {
    const { saved } = await employeeDevice();
    const before = deviceProfiles();
    await addSlot("member");
    setActiveSlot(1);
    const published = jest.spyOn(memberRecords, "publishMemberRecordToMajority");
    try {
      await expect(restoreMembership(saved)).resolves.toBe("here");
      expect(published).not.toHaveBeenCalled();
    } finally {
      published.mockRestore();
    }
    expect(deviceProfiles()?.slots).toHaveLength(before!.slots.length + 1);
    expect(appReload.reloads).toEqual([]);
  });

  it("opens one at a time: a second ask waits, then finds it on the device", async () => {
    const { saved } = await employeeDevice();
    await newDevice();
    await expect(
      Promise.all([restoreMembership(saved), restoreMembership(saved)])
    ).resolves.toEqual(["restored", "here"]);
    expect(deviceProfiles()?.slots).toHaveLength(1);
  });

  it("is told ended, never opened, once the employee left: its departure on the relays", async () => {
    const { saved } = await employeeDevice();
    await departTeam();
    await newDevice();
    await expect(checkSavedMembership(saved)).resolves.toEqual({ status: "gone" });
    await expect(restoreMembership(saved)).rejects.toEqual(
      new RestoreError("inactive", "The profile ended")
    );
    expect(deviceProfiles()?.slots).toEqual([]);
    expect(appReload.reloads).toEqual([]);
  });

  it("is unchecked when no majority told its device's record: a departure may be missing", async () => {
    const { saved } = await employeeDevice();
    await newDevice();
    const devices = jest.spyOn(memberRecords, "fetchDevices").mockResolvedValue(null);
    try {
      await expect(checkSavedMembership(saved)).resolves.toEqual({ status: "unchecked" });
      await expect(restoreMembership(saved)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      devices.mockRestore();
    }
    expect(deviceProfiles()?.slots).toEqual([]);
  });

  it("changes nothing when no majority took its record again", async () => {
    const { member, keys, membership, saved } = await employeeDevice();
    await newDevice();
    const publish = jest
      .spyOn(memberRecords, "publishMemberRecordToMajority")
      .mockRejectedValue(new Error("No majority"));
    try {
      await expect(restoreMembership(saved)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      publish.mockRestore();
    }
    expect(deviceProfiles()?.slots).toEqual([]);
    expect(appReload.reloads).toEqual([]);
    await expect(deviceRecordOf(member.id, keys)).resolves.toMatchObject({
      holder: membership.holder
    });
  });

  it("is refused past the slots a device keeps: nothing published", async () => {
    const { saved } = await employeeDevice();
    await newDevice();
    const publish = jest.spyOn(memberRecords, "publishMemberRecordToMajority");
    try {
      // A sale under way does not keep it from opening: nothing reloads.
      noteInvoiceWait("open");
      for (let index = 0; index < MAX_SLOTS; index++) await addSlot("member");
      await expect(restoreMembership(saved)).rejects.toThrow(TooManyProfilesError);
      expect(publish).not.toHaveBeenCalled();
    } finally {
      publish.mockRestore();
    }
    expect(appReload.reloads).toEqual([]);
  });
});

describe("the employee's profiles coming back after a login", () => {
  /** Alice's profile kept with the account, then the account logged in on another phone. */
  async function loggedInElsewhere() {
    const employee = await employeeDevice();
    await newDevice();
    await ownerDevice();
    await noteSlotProfile(0, "account");
    const { updateAccount } = jest.requireActual<typeof import("@/features/account/session")>(
      "@/features/account/session"
    );
    await updateAccount({ memberships: [employee.saved] });
    return employee;
  }

  it("opens each one again by itself beside the account, once after the login", async () => {
    const { member, keys, membership } = await loggedInElsewhere();
    await noteAccountLogin(TEST_WALLET_ID);
    expect(deviceProfiles()?.pendingMemberships).toEqual({
      account: TEST_WALLET_ID.toLowerCase(),
      teams: null
    });
    await restorePendingMemberships(TEST_WALLET_ID);
    // The account's profile shown still: its point of sale goes on, nothing reloads.
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 0, cardId: null },
      slots: [
        { slot: 0, kind: "account", state: "ready" },
        { slot: 1, kind: "member", state: "ready" }
      ]
    });
    expect(deviceProfiles()?.pendingMemberships).toBeUndefined();
    expect(appReload.reloads).toEqual([]);
    const restored = (await loadMembership(1))!;
    await expect(deviceRecordOf(member.id, keys)).resolves.toMatchObject({
      deviceId: membership.deviceId,
      holder: restored.holder
    });
    // The account names this installation now.
    expect(getAccountSettings()?.memberships).toEqual([
      expect.objectContaining({ team: membership.team, holder: restored.holder })
    ]);
  });

  it("opens none at an opening that follows no login: another device holds it", async () => {
    await loggedInElsewhere();
    const published = jest.spyOn(memberRecords, "publishMemberRecordToMajority");
    try {
      await restorePendingMemberships(TEST_WALLET_ID);
      expect(published).not.toHaveBeenCalled();
    } finally {
      published.mockRestore();
    }
    expect(deviceProfiles()?.slots).toHaveLength(1);
  });

  it("keeps waiting for one its relays did not tell, tried again later or from its row", async () => {
    const { membership, saved } = await loggedInElsewhere();
    await noteAccountLogin(TEST_WALLET_ID);
    const devices = jest.spyOn(memberRecords, "fetchDevices").mockResolvedValue(null);
    try {
      await restorePendingMemberships(TEST_WALLET_ID);
    } finally {
      devices.mockRestore();
    }
    expect(deviceProfiles()?.pendingMemberships).toEqual({
      account: TEST_WALLET_ID.toLowerCase(),
      teams: [membership.team]
    });
    expect(deviceProfiles()?.slots).toHaveLength(1);
    // "Try again" of its row in "Settings": opened, waiting no more.
    await expect(retryPendingMembership(TEST_WALLET_ID, saved)).resolves.toBe("restored");
    expect(deviceProfiles()?.pendingMemberships).toBeUndefined();
    expect(deviceProfiles()?.slots).toHaveLength(2);
  });

  it("forgets one its business ended, waiting for it no more", async () => {
    const { saved } = await loggedInElsewhere();
    await noteAccountLogin(TEST_WALLET_ID);
    const check = jest
      .spyOn(memberRecords, "fetchDevices")
      .mockResolvedValue(new Map([[saved.deviceId, null]]));
    const channel = jest.requireActual<typeof import("@/lib/team/channel")>("@/lib/team/channel");
    const fetched = jest.spyOn(channel, "fetchChannel").mockResolvedValue({ status: "deleted" });
    try {
      await restorePendingMemberships(TEST_WALLET_ID);
    } finally {
      check.mockRestore();
      fetched.mockRestore();
    }
    expect(getAccountSettings()?.memberships).toEqual([]);
    expect(deviceProfiles()?.pendingMemberships).toBeUndefined();
    expect(deviceProfiles()?.slots).toHaveLength(1);
  });
});

describe("the account keeping the device's employee's profiles", () => {
  const MEMBER: MemberTerminalProfile = {
    version: 3,
    team: "b".repeat(64),
    memberName: "Sam",
    lightningAddress: "sattleme0teamaddr@breez.tips",
    businessName: "Café du Port",
    currency: "EUR"
  };

  /** The owner's device, with an employee's profile of another business in slot 1. */
  async function ownerWithTeam(): Promise<void> {
    resetDeviceProfiles();
    await ownerDevice();
    await loadDeviceProfiles();
    await addSlot("member");
    setActiveSlot(1);
    await saveTerminalProfile(MEMBER);
    await saveStoredRelays(["wss://relay.port.example"]);
    await saveMembership({
      version: 1,
      team: MEMBER.team,
      secret: "c".repeat(64),
      name: "Sam",
      deviceId: "d".repeat(32),
      joinedAt: 1_790_000_000,
      holder: "e".repeat(32)
    });
    await noteSlotProfile(1, "member");
    setActiveSlot(0);
  }

  /** Every relay refuses the account's backups from now on. */
  function backupsRefused(): () => void {
    const author = getAccountBackupKey()!;
    relays.refusedAuthors.add(author);
    return () => relays.refusedAuthors.delete(author);
  }

  it('adds them, published: "Log out" loses none', async () => {
    await ownerWithTeam();
    await expect(saveDeviceMemberships()).resolves.toEqual({ notKept: [] });
    expect(getAccountSettings()?.memberships).toEqual([
      expect.objectContaining({ team: MEMBER.team, businessName: "Café du Port" })
    ]);
  });

  it("says them not kept when no majority took the backup", async () => {
    await ownerWithTeam();
    const restore = backupsRefused();
    try {
      await expect(saveDeviceMemberships()).resolves.toEqual({ notKept: ["Café du Port"] });
    } finally {
      restore();
    }
  });

  it('backs them up again for "Log out", kept already: an earlier backup may have failed', async () => {
    await ownerWithTeam();
    const restore = backupsRefused();
    try {
      // Kept, but the backup never reached the relays.
      await saveDeviceMemberships();
      // Nothing changed since: told kept unless published again.
      await expect(saveDeviceMemberships()).resolves.toEqual({ notKept: [] });
      await expect(saveDeviceMemberships({ publish: true })).resolves.toEqual({
        notKept: ["Café du Port"]
      });
    } finally {
      restore();
    }
    await expect(saveDeviceMemberships({ publish: true })).resolves.toEqual({ notKept: [] });
  });

  it("keeps a kept profile another installation holds now: this device's copy is older", async () => {
    await ownerWithTeam();
    await saveDeviceMemberships();
    const elsewhere = "f".repeat(32);
    const { updateAccount } = jest.requireActual<typeof import("@/features/account/session")>(
      "@/features/account/session"
    );
    await updateAccount((settings) => ({
      memberships: settings.memberships.map((kept) => ({
        ...kept,
        holder: elsewhere,
        relays: ["wss://relay.b.example"]
      }))
    }));
    await saveDeviceMemberships();
    expect(getAccountSettings()?.memberships).toEqual([
      expect.objectContaining({ holder: elsewhere, relays: ["wss://relay.b.example"] })
    ]);
  });
});

describe("an employee's profile leaving", () => {
  it("is refused when no majority tells which installation holds it: nothing published", async () => {
    const { member, keys, membership } = await employeeDevice();
    const devices = jest.spyOn(memberRecords, "fetchDevices").mockResolvedValue(null);
    try {
      await expect(departTeam()).rejects.toEqual(
        new LeaveError("unreachable", "No majority of the relays told who holds the profile")
      );
    } finally {
      devices.mockRestore();
    }
    // Kept: the profile may go on on another installation, a departure would end it there.
    expect(await loadMembership()).toMatchObject({ team: membership.team });
    expect((await deviceRecordOf(member.id, keys))?.leftAt).toBeUndefined();
  });
});

describe("an invitation of a team the device works for in another profile", () => {
  it("is refused, as one of the profile shown", async () => {
    await ownerDevice();
    const alice = await inviteEmployee("Alice");
    const bob = await inviteEmployee("Bob");
    await newDevice();
    await joinTeam(await previewInvite(inviteLinkOf(alice.url)!));
    // A new profile being added: its invitation, of the same team.
    await addSlot("member");
    setActiveSlot(1);
    resetTerminalProfileCache();
    resetMembershipCache();
    await expect(previewInvite(inviteLinkOf(bob.url)!)).rejects.toMatchObject({
      code: "alreadySetUp"
    });
  });
});
