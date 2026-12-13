import { MAX_SAVED_MEMBERSHIPS } from "@/config/profiles";
import { membershipsOnDevice, mergeMemberships } from "@/features/profiles/memberships";
import {
  addSlot,
  loadDeviceProfiles,
  noteSlotProfile,
  resetDeviceProfiles
} from "@/lib/profiles/registry";
import { setActiveSlot } from "@/lib/profiles/slots";
import { saveStoredRelays } from "@/lib/relays/store";
import { parseMembership } from "@/lib/team/membership";
import { saveMembership } from "@/lib/team/membership-store";
import type { SavedMembership } from "@/lib/team/saved-membership";
import type { MemberTerminalProfile, OwnerTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

const OWNER: OwnerTerminalProfile = {
  version: 2,
  walletId: "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5",
  backupKey: "a".repeat(64),
  lightningAddress: "sattleme02ab12cd34@breez.tips",
  businessName: "Atelier Lumen",
  currency: "CHF"
};

const saved = (team: string, overrides: Partial<SavedMembership> = {}): SavedMembership => ({
  team: team.repeat(64),
  secret: "c".repeat(64),
  name: "Sam",
  deviceId: "d".repeat(32),
  joinedAt: 1_790_000_000,
  businessName: `Business ${team}`,
  relays: ["wss://relay.port.example"],
  holder: "e".repeat(32),
  savedAt: 1_790_000_100,
  ...overrides
});

describe("the employee's profiles kept with the account", () => {
  it("add the device's that the account does not keep, after the others", () => {
    const kept = [saved("1")];
    const { memberships, left } = mergeMemberships(kept, [saved("1"), saved("2")]);
    expect(memberships.map((membership) => membership.businessName)).toEqual([
      "Business 1",
      "Business 2"
    ]);
    // The one it kept, as it kept it (its date included): nothing changed.
    expect(memberships[0]).toBe(kept[0]);
    expect(left).toEqual([]);
  });

  it("take what the device holds of a team the account keeps, for the same holder: its relays", () => {
    const kept = [saved("1")];
    const here = saved("1", { relays: ["wss://relay.new.example"], businessName: "Port" });
    expect(mergeMemberships(kept, [here]).memberships).toEqual([here]);
    // Kept before holders were named: the device's holder taken.
    const unnamed = [saved("1", { holder: null })];
    expect(mergeMemberships(unnamed, [here]).memberships).toEqual([here]);
  });

  it("keep the account's when it names another holder: this device's copy is the one before", () => {
    const kept = [saved("1", { holder: "f".repeat(32), relays: ["wss://relay.b.example"] })];
    const stale = saved("1", { relays: ["wss://relay.old.example"] });
    const { memberships } = mergeMemberships(kept, [stale]);
    expect(memberships[0]).toBe(kept[0]);
  });

  it("keep MAX_SAVED_MEMBERSHIPS at most, telling those left out", () => {
    const kept = Array.from({ length: MAX_SAVED_MEMBERSHIPS }, (_, index) =>
      saved(index.toString(16))
    );
    const extra = saved("f");
    const { memberships, left } = mergeMemberships(kept, [extra]);
    expect(memberships).toHaveLength(MAX_SAVED_MEMBERSHIPS);
    expect(left).toEqual([extra]);
  });

  it("are read from the device's employee's slots, with their business and relays", async () => {
    await saveTerminalProfile(OWNER);
    resetDeviceProfiles();
    await loadDeviceProfiles();
    await addSlot("member");
    setActiveSlot(1);
    const profile: MemberTerminalProfile = {
      version: 3,
      team: "b".repeat(64),
      memberName: "Sam",
      lightningAddress: "sattleme0teamaddr@breez.tips",
      businessName: "Café du Port",
      currency: "EUR"
    };
    await saveTerminalProfile(profile);
    await saveStoredRelays(["wss://relay.port.example"]);
    await saveMembership({
      version: 1,
      team: profile.team,
      secret: "c".repeat(64),
      name: "Sam",
      deviceId: "d".repeat(32),
      joinedAt: 1_790_000_000,
      holder: "e".repeat(32)
    });
    await noteSlotProfile(1, "member");
    setActiveSlot(0);
    expect(await membershipsOnDevice(1_790_000_500)).toEqual([
      {
        team: profile.team,
        secret: "c".repeat(64),
        name: "Sam",
        deviceId: "d".repeat(32),
        joinedAt: 1_790_000_000,
        businessName: "Café du Port",
        relays: ["wss://relay.port.example"],
        holder: "e".repeat(32),
        savedAt: 1_790_000_500
      }
    ]);
  });
});

describe("a membership's holder", () => {
  const membership = {
    version: 1,
    team: "b".repeat(64),
    secret: "c".repeat(64),
    name: "Sam",
    deviceId: "d".repeat(32),
    joinedAt: 1_790_000_000
  };

  it("is optional, the format unchanged: a membership of before reads as it was", () => {
    expect(parseMembership(membership)).toEqual(membership);
    expect(
      parseMembership({ ...membership, holder: "e".repeat(32), arrivedAt: 1_790_000_100 })
    ).toEqual({ ...membership, holder: "e".repeat(32), arrivedAt: 1_790_000_100 });
  });

  it("is refused out of shape, and so is an arrival before the membership's start", () => {
    expect(parseMembership({ ...membership, holder: "nope" })).toBeNull();
    expect(parseMembership({ ...membership, arrivedAt: 1_700_000_000 })).toBeNull();
  });
});
