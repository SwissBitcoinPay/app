import { finishSlotRemovals, removeSlot } from "@/features/profiles/remove";
import { wipeDevice, wipeSlot } from "@/features/settings/device-wipe";
import { savePosMode } from "@/features/terminal/pos-mode-store";
import { storedAccountSlot } from "@/lib/profiles/account-slot";
import { loadProfileList } from "@/features/profiles/lines";
import { launchProfilesOf } from "@/features/profiles/launch";
import { PROFILE_CARDS_KEY } from "@/lib/profiles/card-summary";
import {
  DEVICE_PROFILES_KEY,
  DEVICE_PROFILES_VERSION,
  MAX_SLOTS,
  UNKNOWN_SLOTS,
  parseDeviceProfiles,
  type DeviceProfiles
} from "@/lib/profiles/registry-format";
import {
  NewerProfilesError,
  TooManyProfilesError,
  accountSlot,
  addSlot,
  deviceProfiles,
  loadDeviceProfiles,
  noteSlotProfile,
  profilesOfNewerApp,
  refreshDeviceProfiles,
  resetDeviceProfiles,
  setActiveLine,
  shownLine
} from "@/lib/profiles/registry";
import * as registryStore from "@/lib/profiles/registry-store";
import { activeSlot, setActiveSlot, slotKey } from "@/lib/profiles/slots";
import { loadStoredRelays, saveStoredRelays } from "@/lib/relays/store";
import { RELAYS_KEY } from "@/lib/relays/stored";
import { loadMembership, saveMembership } from "@/lib/team/membership-store";
import {
  TERMINAL_PROFILE_KEY,
  type MemberTerminalProfile,
  type OwnerTerminalProfile
} from "@/lib/terminal/model";
import { loadTerminalProfile, saveTerminalProfile } from "@/lib/terminal/profile";

import type * as SecureStoreFake from "../../jest/expo-secure-store";

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

const OWNER: OwnerTerminalProfile = {
  version: 2,
  walletId: "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5",
  backupKey: "a".repeat(64),
  lightningAddress: "sattleme02ab12cd34@breez.tips",
  businessName: "Atelier Lumen",
  currency: "CHF"
};

const TEAM = "b".repeat(64);
const MEMBER: MemberTerminalProfile = {
  version: 3,
  team: TEAM,
  memberName: "Sam",
  lightningAddress: "sattleme0teamaddr@breez.tips",
  businessName: "Café du Port",
  currency: "EUR"
};

const MEMBERSHIP = {
  version: 1 as const,
  team: TEAM,
  secret: "c".repeat(64),
  name: "Sam",
  deviceId: "d".repeat(32),
  joinedAt: 1_790_000_000
};

/** The device's profiles as stored (the card items: no app group under Jest). */
function stored(): unknown {
  const raw = secureStore.items.get(DEVICE_PROFILES_KEY);
  return raw === undefined ? undefined : JSON.parse(raw);
}

/** A launch of the app: what it read of the device's profiles forgotten, read again. */
async function launch(): Promise<DeviceProfiles> {
  resetDeviceProfiles();
  return loadDeviceProfiles();
}

/** The account in slot 0, an employee's profile in slot 1 (its data saved), slot 1 worked in. */
async function twoProfiles(): Promise<void> {
  await saveTerminalProfile(OWNER);
  await saveStoredRelays(["wss://relay.atelier.example"]);
  await launch();
  await addSlot("member");
  setActiveSlot(1);
  await saveTerminalProfile(MEMBER);
  await saveStoredRelays(["wss://relay.port.example"]);
  await saveMembership(MEMBERSHIP);
}

describe("profile slots", () => {
  it("keep slot 0 under the names installed apps used, the others under `.<n>`", () => {
    expect(slotKey(TERMINAL_PROFILE_KEY, 0)).toBe("terminal-profile");
    expect(slotKey(TERMINAL_PROFILE_KEY, 3)).toBe("terminal-profile.3");
    expect(slotKey(RELAYS_KEY, 12)).toBe("nostr-relays.12");
    // The active one by default.
    setActiveSlot(2);
    expect(slotKey(TERMINAL_PROFILE_KEY)).toBe("terminal-profile.2");
    expect(() => slotKey(TERMINAL_PROFILE_KEY, -1)).toThrow();
    expect(() => setActiveSlot(1.5)).toThrow();
  });

  it("keep the device's profiles and the cards' summary under names installed apps read", () => {
    // Read by the iOS extension too (card-keychain.ts): never renamed.
    expect(DEVICE_PROFILES_KEY).toBe("device-profiles");
    expect(PROFILE_CARDS_KEY).toBe("profile-cards");
  });

  it("write a second slot under its own names only, slot 0 untouched", async () => {
    await saveTerminalProfile(OWNER);
    await saveStoredRelays(["wss://relay.atelier.example"]);
    setActiveSlot(1);
    await saveTerminalProfile(MEMBER);
    await saveStoredRelays(["wss://relay.port.example"]);
    await saveMembership(MEMBERSHIP);
    await savePosMode("articles");

    expect(JSON.parse(secureStore.items.get("terminal-profile")!)).toEqual(OWNER);
    expect(JSON.parse(secureStore.items.get("terminal-profile.1")!)).toEqual(MEMBER);
    expect(secureStore.items.has("team-membership")).toBe(false);
    expect(secureStore.items.has("team-membership.1")).toBe(true);
    expect(secureStore.items.has("terminal-pos-mode")).toBe(false);
    expect(secureStore.items.has("terminal-pos-mode.1")).toBe(true);
    // Each read in its slot, or named.
    expect(await loadTerminalProfile()).toEqual(MEMBER);
    expect(await loadTerminalProfile(0)).toEqual(OWNER);
    expect(await loadStoredRelays(0)).toEqual(["wss://relay.atelier.example"]);
    expect(await loadStoredRelays()).toEqual(["wss://relay.port.example"]);
    expect(await loadMembership(0)).toBeNull();
    expect(await loadMembership(1)).toEqual(MEMBERSHIP);
  });
});

describe("the device's profiles", () => {
  it("are slot 0 of its profile's kind on a device that kept none, written at the first launch", async () => {
    await saveTerminalProfile(MEMBER);
    const profiles = await launch();
    expect(profiles).toEqual({
      version: DEVICE_PROFILES_VERSION,
      slots: [{ slot: 0, kind: "member", state: "ready" }],
      nextSlot: 1,
      active: { slot: 0, cardId: null }
    });
    expect(stored()).toEqual(profiles);
    expect(activeSlot()).toBe(0);
    expect(accountSlot()).toBeNull();
  });

  it("are none but slot 0 on a new device, which a profile saved there claims", async () => {
    const profiles = await launch();
    expect(profiles.slots).toEqual([]);
    expect(profiles.active).toEqual({ slot: 0, cardId: null });
    await saveTerminalProfile(OWNER);
    await noteSlotProfile(0, "account");
    expect(deviceProfiles()?.slots).toEqual([{ slot: 0, kind: "account", state: "ready" }]);
    expect(accountSlot()).toBe(0);
  });

  it("open on the line chosen last, its slot the one this run works in", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    await addSlot("member");
    expect(deviceProfiles()?.active).toEqual({ slot: 1, cardId: null });
    expect(deviceProfiles()?.previous).toEqual({ slot: 0, cardId: null });
    // Still slot 0 until the app reloads.
    expect(activeSlot()).toBe(0);
    await launch();
    expect(activeSlot()).toBe(1);
  });

  it("never number two slots alike, nor keep two accounts", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    await addSlot("member");
    await expect(addSlot("account")).rejects.toThrow();
    await removeSlot(1);
    const next = await addSlot("member");
    // Slot 1 removed: never used again.
    expect(next.active.slot).toBe(2);
    expect(next.nextSlot).toBe(3);
    // A second account slot noted is refused, the record stays readable.
    await noteSlotProfile(2, "account");
    expect(deviceProfiles()?.slots.filter((slot) => slot.kind === "account")).toHaveLength(1);
    expect(parseDeviceProfiles(stored())).not.toBeNull();
  });

  it("hold MAX_SLOTS slots at most", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    for (let index = 1; index < MAX_SLOTS; index++) await addSlot("member");
    await expect(addSlot("member")).rejects.toThrow(TooManyProfilesError);
  });

  it("refuse a record that breaks its own rules, and are slot 0 only then", async () => {
    const good: DeviceProfiles = {
      version: 1,
      slots: [
        { slot: 0, kind: "account", state: "ready" },
        { slot: 2, kind: "member", state: "ready" }
      ],
      nextSlot: 3,
      active: { slot: 2, cardId: null }
    };
    expect(parseDeviceProfiles(good)).toEqual(good);
    expect(
      parseDeviceProfiles({
        ...good,
        slots: [...good.slots, { slot: 1, kind: "account", state: "ready" }]
      })
    ).toBeNull();
    expect(parseDeviceProfiles({ ...good, nextSlot: 2 })).toBeNull();
    expect(parseDeviceProfiles({ ...good, slots: [...good.slots, good.slots[0]] })).toBeNull();
    expect(parseDeviceProfiles({ ...good, active: { slot: 2, cardId: "nope" } })).toBeNull();
    // Its optional parts dropped when unreadable, the rest kept.
    expect(parseDeviceProfiles({ ...good, pending: { kind: "teleport" } })).toEqual(good);
    expect(parseDeviceProfiles({ ...good, version: 2 })).toBe("newer");

    await saveTerminalProfile(OWNER);
    secureStore.items.set(DEVICE_PROFILES_KEY, "{not json");
    const profiles = await launch();
    expect(profiles.slots).toEqual([{ slot: 0, kind: "account", state: "ready" }]);
    expect(activeSlot()).toBe(0);
    // The slots it may have named are never used again: their data may still be there.
    expect(profiles.nextSlot).toBe(UNKNOWN_SLOTS);
    expect(stored()).toMatchObject({ nextSlot: UNKNOWN_SLOTS });
    await expect(addSlot("member")).resolves.toMatchObject({
      active: { slot: UNKNOWN_SLOTS, cardId: null }
    });
  });

  it("are never written over when the storage could not read them: nothing added nor switched", async () => {
    await twoProfiles();
    const stored = secureStore.items.get(DEVICE_PROFILES_KEY);
    const read = jest
      .spyOn(registryStore, "loadStoredProfiles")
      .mockRejectedValueOnce(new Error("The keychain is locked"));
    try {
      const profiles = await launch();
      expect(profiles.slots).toEqual([{ slot: 0, kind: "account", state: "ready" }]);
      expect(profilesOfNewerApp()).toBe(true);
    } finally {
      read.mockRestore();
    }
    await expect(addSlot("member")).rejects.toThrow(NewerProfilesError);
    expect(secureStore.items.get(DEVICE_PROFILES_KEY)).toBe(stored);
  });

  it("written by a newer app meanwhile (another tab) are never written over", async () => {
    await twoProfiles();
    const newer = JSON.stringify({ version: DEVICE_PROFILES_VERSION + 1, whatever: true });
    secureStore.items.set(DEVICE_PROFILES_KEY, newer);
    await expect(addSlot("member")).rejects.toThrow(NewerProfilesError);
    await expect(setActiveLine({ slot: 1, cardId: null })).rejects.toThrow(NewerProfilesError);
    expect(secureStore.items.get(DEVICE_PROFILES_KEY)).toBe(newer);
  });

  it("keep the line this run shows when another tab chose another one", async () => {
    await twoProfiles();
    await setActiveLine({ slot: 0, cardId: null });
    await launch();
    expect(shownLine()).toEqual({ slot: 0, cardId: null });
    // Another tab of the web app opened the employee's profile: what opens next, not here.
    secureStore.items.set(
      DEVICE_PROFILES_KEY,
      JSON.stringify({ ...deviceProfiles(), active: { slot: 1, cardId: null } })
    );
    await refreshDeviceProfiles();
    expect(deviceProfiles()?.active).toEqual({ slot: 1, cardId: null });
    expect(shownLine()).toEqual({ slot: 0, cardId: null });
    expect((await loadProfileList()).active?.line).toEqual({ slot: 0, cardId: null });
    // A card chosen here, within this run's slot: shown here.
    await setActiveLine({ slot: 0, cardId: "1".repeat(32) }, false);
    expect(shownLine()).toEqual({ slot: 0, cardId: "1".repeat(32) });
  });

  it("of a newer app are never written over: slot 0 only, nothing added", async () => {
    await saveTerminalProfile(OWNER);
    const newer = JSON.stringify({ version: 2, whatever: true });
    secureStore.items.set(DEVICE_PROFILES_KEY, newer);
    await launch();
    expect(activeSlot()).toBe(0);
    await expect(addSlot("member")).rejects.toThrow();
    await expect(setActiveLine({ slot: 0, cardId: null })).rejects.toThrow();
    expect(secureStore.items.get(DEVICE_PROFILES_KEY)).toBe(newer);
  });

  it("tell the iOS extension's engine where the account is, slot 0 without a record", async () => {
    expect(await storedAccountSlot()).toBe(0);
    await saveTerminalProfile(MEMBER);
    await launch();
    setActiveSlot(1);
    await addSlot("account");
    await noteSlotProfile(1, "account");
    expect(await storedAccountSlot()).toBe(1);
  });
});

describe("removing a profile", () => {
  it("removes its slot's data only, and opens the profile before it", async () => {
    await twoProfiles();
    const next = await removeSlot(1, { notice: { kind: "removed", business: "Café du Port" } });
    expect(next).toEqual({ slot: 0, cardId: null });
    expect(secureStore.items.has("terminal-profile.1")).toBe(false);
    expect(secureStore.items.has("team-membership.1")).toBe(false);
    expect(secureStore.items.has("nostr-relays.1")).toBe(false);
    // The account's slot untouched.
    expect(JSON.parse(secureStore.items.get("terminal-profile")!)).toEqual(OWNER);
    expect(await loadStoredRelays(0)).toEqual(["wss://relay.atelier.example"]);
    expect(deviceProfiles()).toMatchObject({
      slots: [{ slot: 0, kind: "account", state: "ready" }],
      active: { slot: 0, cardId: null },
      notice: { kind: "removed", business: "Café du Port" }
    });
  });

  it("opens the welcome screen in a slot never used when no other profile is left", async () => {
    await saveTerminalProfile(MEMBER);
    await launch();
    expect(await removeSlot(0, { notice: { kind: "removed", business: "Café du Port" } })).toBe(
      null
    );
    // Numbers never used twice: the next run's welcome screen tells why, in slot 1.
    expect(deviceProfiles()).toMatchObject({
      slots: [],
      active: { slot: 1, cardId: null },
      nextSlot: 2,
      notice: { kind: "removed", business: "Café du Port" }
    });
    await expect(launch()).resolves.toMatchObject({ active: { slot: 1, cardId: null } });
    expect(activeSlot()).toBe(1);
  });

  it("never removes the account's slot", async () => {
    await twoProfiles();
    await expect(removeSlot(0)).rejects.toThrow();
    expect(JSON.parse(secureStore.items.get("terminal-profile")!)).toEqual(OWNER);
  });

  it("is finished at the next launch when a stop cut it short", async () => {
    await twoProfiles();
    // Marked, then stopped before its data went.
    const marked = deviceProfiles()!;
    secureStore.items.set(
      DEVICE_PROFILES_KEY,
      JSON.stringify({
        ...marked,
        slots: marked.slots.map((entry) =>
          entry.slot === 1 ? { ...entry, state: "wiping" } : entry
        )
      })
    );
    const profiles = await launch();
    // Never opened on a slot being removed.
    expect(profiles.active).toEqual({ slot: 0, cardId: null });
    await finishSlotRemovals();
    expect(secureStore.items.has("terminal-profile.1")).toBe(false);
    expect(deviceProfiles()?.slots).toEqual([{ slot: 0, kind: "account", state: "ready" }]);
  });

  it("of a slot by its number, never another's (wipeSlot)", async () => {
    await twoProfiles();
    await wipeSlot(0);
    expect(secureStore.items.has("terminal-profile")).toBe(false);
    expect(secureStore.items.has("terminal-profile.1")).toBe(true);
  });
});

describe("Log out", () => {
  it("wipes every slot and the device's profiles", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    await addSlot("member");
    await addSlot("member");
    setActiveSlot(2);
    await saveTerminalProfile(MEMBER);
    await saveStoredRelays(["wss://relay.port.example"]);
    await saveMembership(MEMBERSHIP);
    await wipeDevice();
    expect([...secureStore.items.keys()].filter((key) => key !== "release-notes-seen")).toEqual([]);
    // In memory too, before the reload: nothing of the account's is left.
    expect(deviceProfiles()).toMatchObject({ slots: [], active: { slot: 0, cardId: null } });
    expect(accountSlot()).toBeNull();
    // A new device again.
    const profiles = await launch();
    expect(profiles).toMatchObject({ slots: [], nextSlot: 1, active: { slot: 0, cardId: null } });
  });

  it("leaves the welcome screen of a device without profile, before any reload", async () => {
    await twoProfiles();
    await wipeDevice();
    // No launch since: the run that logged out, until it reloads.
    expect(launchProfilesOf(deviceProfiles(), 0)).toEqual({ pending: null, adding: null });
    const list = await loadProfileList();
    expect(list).toMatchObject({ lines: [], hasAccount: false });
    // "Join by invitation" then: the team's profile in the slot shown, no account's slot left.
    await saveTerminalProfile(MEMBER);
    await noteSlotProfile(0, "member");
    expect(deviceProfiles()?.slots).toEqual([{ slot: 0, kind: "member", state: "ready" }]);
    expect(accountSlot()).toBeNull();
    expect(stored()).toMatchObject({ slots: [{ slot: 0, kind: "member" }] });
  });
});

describe("the web app's other tabs (web-tabs.web.ts)", () => {
  const web = jest.requireActual<typeof import("@/features/profiles/web-tabs.web")>(
    "@/features/profiles/web-tabs.web"
  );
  const appReload = jest.requireMock<typeof import("../../jest/app-reload")>(
    "@/features/profiles/reload"
  );

  it("reload a tab whose profile another one removed, never one whose profile stays", async () => {
    let heard: ((event: { key: string | null; newValue: string | null }) => void) | null = null;
    const window = globalThis as unknown as { addEventListener?: unknown };
    const before = window.addEventListener;
    window.addEventListener = (type: string, listener: typeof heard) => {
      if (type === "storage") heard = listener;
    };
    try {
      await twoProfiles();
      await launch();
      expect(activeSlot()).toBe(1);
      web.followProfilesOfOtherTabs();
      const tell = async (key: string | null, record: unknown) => {
        const newValue = record === null ? null : JSON.stringify(record);
        if (newValue === null) secureStore.items.delete(DEVICE_PROFILES_KEY);
        else secureStore.items.set(DEVICE_PROFILES_KEY, newValue);
        heard!({ key, newValue });
        for (let tick = 0; tick < 10; tick++)
          await new Promise((resolve) => setTimeout(resolve, 0));
      };
      // Another tab opened the account's business: this tab keeps its own.
      await tell(DEVICE_PROFILES_KEY, { ...deviceProfiles(), active: { slot: 0, cardId: null } });
      // Another key of the storage: nothing read.
      await tell("theme", deviceProfiles());
      expect(appReload.reloads).toEqual([]);
      expect(shownLine()).toEqual({ slot: 1, cardId: null });
      // "Leave the business" there: this tab's profile is gone.
      await tell(DEVICE_PROFILES_KEY, {
        ...deviceProfiles(),
        slots: deviceProfiles()!.slots.filter((entry) => entry.slot !== 1)
      });
      expect(appReload.reloads).toEqual(["profile removed in another tab"]);
      // "Log out" there: the whole storage cleared.
      await tell(null, null);
      expect(appReload.reloads).toEqual([
        "profile removed in another tab",
        "profile removed in another tab"
      ]);
    } finally {
      window.addEventListener = before;
    }
  });
});
