import * as payments from "@/features/card/payments";
import type { CardPayment } from "@/features/card/payment";
import { addCardFrom, addEntriesOf, addProfile, joinInNewSlot } from "@/features/profiles/add";
import { RelaunchRefusedError, noteInvoiceWait } from "@/features/profiles/guards";
import { launchProfilesOf } from "@/features/profiles/launch";
import { leaveEmptySlot, removeActiveMemberSlot } from "@/features/profiles/remove";
import { switchRefusal, switchToLine } from "@/features/profiles/switch";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import type { DeviceProfiles } from "@/lib/profiles/registry-format";
import {
  TooManyProfilesError,
  addSlot,
  deviceProfiles,
  launchedByRelaunch,
  loadDeviceProfiles,
  noteSlotProfile,
  resetDeviceProfiles
} from "@/lib/profiles/registry";
import { loadStoredProfiles } from "@/lib/profiles/registry-store";
import { activeSlot, setActiveSlot } from "@/lib/profiles/slots";
import type { MemberTerminalProfile, OwnerTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import type * as AppReloadFake from "../../jest/app-reload";

const appReload = jest.requireMock<typeof AppReloadFake>("@/features/profiles/reload");

const OWNER: OwnerTerminalProfile = {
  version: 2,
  walletId: "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5",
  backupKey: "a".repeat(64),
  lightningAddress: "sattleme02ab12cd34@breez.tips",
  businessName: "Atelier Lumen",
  currency: "CHF"
};

const MEMBER: MemberTerminalProfile = {
  version: 3,
  team: "b".repeat(64),
  memberName: "Sam",
  lightningAddress: "sattleme0teamaddr@breez.tips",
  businessName: "Café du Port",
  currency: "EUR"
};

const CARD = "1".repeat(32);

/** A launch of the app in the slot its profiles name. */
async function launch(): Promise<DeviceProfiles> {
  resetDeviceProfiles();
  resetTerminalProfileCache();
  return loadDeviceProfiles();
}

/** The account's business in slot 0, an employee's profile in slot 1; slot 0 shown. */
async function accountAndTeam(): Promise<void> {
  await saveTerminalProfile(OWNER);
  await launch();
  await addSlot("member");
  setActiveSlot(1);
  await saveTerminalProfile(MEMBER);
  await noteSlotProfile(1, "member");
  setActiveSlot(0);
  await switchToLine({ slot: 0, cardId: null });
  appReload.reloadApp.mockClear();
  await launch();
}

describe("switching profiles", () => {
  it("within the slot shown changes the line only: no reload", async () => {
    await accountAndTeam();
    expect(activeSlot()).toBe(0);
    await expect(switchToLine({ slot: 0, cardId: CARD })).resolves.toBe("same");
    expect(deviceProfiles()?.active).toEqual({ slot: 0, cardId: CARD });
    expect(appReload.reloadApp).not.toHaveBeenCalled();
    // Back to the business: the same.
    await switchToLine({ slot: 0, cardId: null });
    expect(appReload.reloadApp).not.toHaveBeenCalled();
  });

  it("to another slot saves the line, then reloads the app in it", async () => {
    await accountAndTeam();
    await expect(switchToLine({ slot: 1, cardId: null })).resolves.toBe("reload");
    expect(appReload.reloads).toEqual(["profile switched"]);
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 1, cardId: null },
      previous: { slot: 0, cardId: null }
    });
    // The launch after the reload works in it.
    await launch();
    expect(activeSlot()).toBe(1);
  });

  it("to another slot is refused while the till's invoice waits, or a card is paid", async () => {
    await accountAndTeam();
    expect(switchRefusal({ slot: 1, cardId: null }, { invoiceWait: "open" })).toBe("invoice");
    expect(switchRefusal({ slot: 1, cardId: null }, { invoiceWait: "unconfirmed" })).toBe(
      "invoice"
    );
    const spy = jest
      .spyOn(payments, "currentCardPayment")
      .mockReturnValue({} as unknown as CardPayment);
    try {
      expect(switchRefusal({ slot: 1, cardId: null }, { invoiceWait: null })).toBe("cardPayment");
    } finally {
      spy.mockRestore();
    }
    expect(switchRefusal({ slot: 1, cardId: null }, { invoiceWait: null })).toBeNull();
    // Within the slot shown, never.
    expect(switchRefusal({ slot: 0, cardId: CARD }, { invoiceWait: "open" })).toBeNull();
  });
});

describe("adding a profile", () => {
  it("offers an invitation and a card with an account, the account's own ways without", () => {
    expect(addEntriesOf(true)).toEqual(["join", "addCard"]);
    expect(addEntriesOf(false)).toEqual(["join", "logIn", "boltCard", "create"]);
  });

  it("makes a slot of its kind with its step, keeps the line shown to go back to, and reloads", async () => {
    await saveTerminalProfile(MEMBER);
    await launch();
    await addProfile("create");
    expect(deviceProfiles()).toMatchObject({
      slots: [
        { slot: 0, kind: "member", state: "ready" },
        { slot: 1, kind: "account", state: "ready" }
      ],
      active: { slot: 1, cardId: null },
      previous: { slot: 0, cardId: null },
      pending: { kind: "create" }
    });
    expect(appReload.reloads).toEqual(["profile added"]);
    // The launch there: the account's step to take, "Back" to the others.
    await launch();
    expect(launchProfilesOf(deviceProfiles(), activeSlot())).toEqual({
      pending: { kind: "create" },
      adding: { kind: "account" }
    });
  });

  it("joins a team's link received in a new slot, the link taken up there", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    await joinInNewSlot("/join#abc.def");
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 1, cardId: null },
      pending: { kind: "join", url: "/join#abc.def" }
    });
    expect(appReload.reloads).toHaveLength(1);
  });

  it("refuses a slot past MAX_PROFILE_SLOTS, nothing changed", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    for (let index = 0; index < 7; index++) await addSlot("member");
    appReload.reloadApp.mockClear();
    await expect(addProfile("join")).rejects.toThrow(TooManyProfilesError);
    expect(appReload.reloadApp).not.toHaveBeenCalled();
  });

  it("adds a card here in the account's slot, from the account's slot elsewhere", async () => {
    await accountAndTeam();
    await expect(addCardFrom()).resolves.toBe("here");
    expect(appReload.reloadApp).not.toHaveBeenCalled();
    // From the employee's profile: the account's slot, which takes the step.
    await switchToLine({ slot: 1, cardId: null });
    await launch();
    appReload.reloadApp.mockClear();
    await expect(addCardFrom()).resolves.toBe("reload");
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 0, cardId: null },
      pending: { kind: "addCard" }
    });
    expect(appReload.reloadApp).toHaveBeenCalledTimes(1);
  });

  it("asks the BoltCard's account on a device without any", async () => {
    await saveTerminalProfile(MEMBER);
    await launch();
    await expect(addCardFrom()).resolves.toBe("noAccount");
  });

  it("left empty goes back to the profile before it, its slot gone", async () => {
    await saveTerminalProfile(OWNER);
    await launch();
    await addProfile("join");
    await launch();
    expect(activeSlot()).toBe(1);
    appReload.reloadApp.mockClear();
    await leaveEmptySlot();
    expect(deviceProfiles()).toMatchObject({
      slots: [{ slot: 0, kind: "account", state: "ready" }],
      active: { slot: 0, cardId: null }
    });
    expect(appReload.reloadApp).toHaveBeenCalledTimes(1);
  });

  it("on a device without another profile is the welcome screen, no step", async () => {
    await launch();
    expect(launchProfilesOf(deviceProfiles(), activeSlot())).toEqual({
      pending: null,
      adding: null
    });
  });
});

describe("the app's reloads", () => {
  /** A card's payment under way (payments.ts), done once `finish` is called. */
  function cardPaymentUnderWay(): { finish: () => void; restore: () => void } {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const spy = jest
      .spyOn(payments, "currentCardPayment")
      .mockReturnValue({ done: () => done } as unknown as CardPayment);
    return { finish, restore: () => spy.mockRestore() };
  }

  it("are noted for the launch after them only: it opens the start, not its first link", async () => {
    await accountAndTeam();
    await switchToLine({ slot: 1, cardId: null });
    expect(await loadStoredProfiles()).toMatchObject({ relaunchAt: expect.any(Number) });
    await launch();
    expect(launchedByRelaunch()).toBe(true);
    // Read once: a later launch is the user's.
    expect(await loadStoredProfiles()).not.toHaveProperty("relaunchAt");
    await launch();
    expect(launchedByRelaunch()).toBe(false);
  });

  it("wait for a card's payment under way: an employee's profile removed meanwhile", async () => {
    await accountAndTeam();
    await switchToLine({ slot: 1, cardId: null });
    await launch();
    appReload.reloadApp.mockClear();
    appReload.resetAppReloads();
    const payment = cardPaymentUnderWay();
    try {
      // The business removed the employee: its profile goes, the reload waits for the payment.
      const removing = removeActiveMemberSlot({ kind: "removed", business: "Café du Port" });
      for (let tick = 0; tick < 20; tick++) await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(appReload.reloads).toEqual([]);
      payment.finish();
      await removing;
      expect(appReload.reloads).toEqual(["profile removed"]);
    } finally {
      payment.restore();
    }
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 0, cardId: null },
      notice: { kind: "removed", business: "Café du Port" }
    });
  });

  it("are refused to the user while the till's invoice waits, or a card is paid: nothing changed", async () => {
    await accountAndTeam();
    const before = deviceProfiles();
    noteInvoiceWait("open");
    await expect(addProfile("join")).rejects.toEqual(new RelaunchRefusedError("invoice"));
    await expect(joinInNewSlot("/join#abc.def")).rejects.toBeInstanceOf(RelaunchRefusedError);
    await expect(switchToLine({ slot: 1, cardId: null })).rejects.toBeInstanceOf(
      RelaunchRefusedError
    );
    noteInvoiceWait(null);
    const payment = cardPaymentUnderWay();
    try {
      await expect(addProfile("join")).rejects.toEqual(new RelaunchRefusedError("cardPayment"));
    } finally {
      payment.restore();
    }
    // From the employee's profile, "Add a card" leaves for the account's slot: refused too.
    await switchToLine({ slot: 1, cardId: null });
    await launch();
    const shown = deviceProfiles();
    noteInvoiceWait("unconfirmed");
    await expect(addCardFrom()).rejects.toEqual(new RelaunchRefusedError("invoice"));
    expect(deviceProfiles()).toEqual(shown);
    expect(before?.slots).toEqual(shown?.slots);
    expect(appReload.reloads).toEqual(["profile switched"]);
  });

  it("take an account's step again in its slot left empty, rather than a second one", async () => {
    await saveTerminalProfile(MEMBER);
    await launch();
    await addProfile("create");
    // Stopped before the account was made: its slot holds nothing.
    await launch();
    await switchToLine({ slot: 0, cardId: null });
    await launch();
    appReload.resetAppReloads();
    await addProfile("logIn");
    expect(deviceProfiles()).toMatchObject({
      slots: [
        { slot: 0, kind: "member", state: "ready" },
        { slot: 1, kind: "account", state: "ready" }
      ],
      nextSlot: 2,
      active: { slot: 1, cardId: null },
      previous: { slot: 0, cardId: null },
      pending: { kind: "logIn" }
    });
    expect(appReload.reloads).toEqual(["profile added"]);
  });
});
