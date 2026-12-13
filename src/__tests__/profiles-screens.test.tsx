import "@/i18n";

import { fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Text } from "react-native";

import { render } from "@testing-library/react-native";

import LaunchScreen from "@/app/index";
import JoinScreen from "@/app/join";
import AddProfileScreen from "@/app/profiles/add";
import { NotificationsProvider } from "@/features/notifications/NotificationsProvider";
import { noteInvoiceWait } from "@/features/profiles/guards";
import * as session from "@/features/account/session";
import * as memberships from "@/features/profiles/memberships";
import { SavedMembershipsBlock } from "@/features/profiles/SavedMemberships";
import { saveStoredRelays } from "@/lib/relays/store";
import { saveMembership } from "@/lib/team/membership-store";
import type { SavedMembership } from "@/lib/team/saved-membership";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import {
  addSlot,
  deviceProfiles,
  loadDeviceProfiles,
  noteSlotProfile,
  resetDeviceProfiles
} from "@/lib/profiles/registry";
import { setActiveSlot } from "@/lib/profiles/slots";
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

const routes = {
  "profiles/add": AddProfileScreen,
  join: JoinScreen,
  index: () => <Text testID="launch">Launch</Text>,
  "cards/index": () => <Text testID="cards">Cards</Text>
};

/** A launch of the app on the device's profiles, slot 0 shown. */
async function launch(profile: OwnerTerminalProfile | MemberTerminalProfile) {
  await saveTerminalProfile(profile);
  resetDeviceProfiles();
  resetTerminalProfileCache();
  await loadDeviceProfiles();
}

const SLOW = { timeout: 8000 };

describe('"Add a profile"', () => {
  it("offers an invitation and a card on a device with an account, nothing of a second account", async () => {
    await launch(OWNER);
    await renderRouter(routes, { initialUrl: "/profiles/add" });
    expect(await screen.findByTestId("add-profile-join", {}, SLOW)).toHaveAccessibleName(
      "An invitation, Join by invitation"
    );
    expect(screen.getByTestId("add-profile-addCard")).toHaveAccessibleName(
      "A BoltCard, Add a card"
    );
    expect(screen.queryByTestId("add-profile-logIn")).toBeNull();
    expect(screen.queryByTestId("add-profile-create")).toBeNull();
    expect(
      screen.getByText(
        "Your other profiles stay on this device: switch between them from the bottom bar."
      )
    ).toBeTruthy();
  });

  it("offers the account's own ways on a device without one, one account per device", async () => {
    await launch(MEMBER);
    await renderRouter(routes, { initialUrl: "/profiles/add" });
    expect(await screen.findByTestId("add-profile-join", {}, SLOW)).toBeTruthy();
    expect(screen.getByTestId("add-profile-logIn")).toHaveAccessibleName(
      "A sattle.me account, Log in"
    );
    expect(screen.getByTestId("add-profile-boltCard")).toHaveAccessibleName(
      "A BoltCard, Manage my BoltCard"
    );
    expect(
      within(screen.getByTestId("add-profile-create")).getByText("Create my account")
    ).toBeTruthy();
    expect(screen.getByText("One account per device.")).toBeTruthy();
  });

  it('makes an account\'s slot for "Create my account", then reloads the app there', async () => {
    await launch(MEMBER);
    await renderRouter(routes, { initialUrl: "/profiles/add" });
    await fireEvent.press(await screen.findByTestId("add-profile-create", {}, SLOW));
    await waitFor(() => expect(appReload.reloads).toEqual(["profile added"]), SLOW);
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 1, cardId: null },
      pending: { kind: "create" }
    });
  });

  it("says when the device keeps as many profiles as it may, its rows greyed but a card's", async () => {
    await launch(OWNER);
    for (let index = 1; index < 8; index++) {
      await addSlot("member");
      setActiveSlot(index);
      await saveTerminalProfile({ ...MEMBER, team: index.toString(16).repeat(64) });
      await noteSlotProfile(index, "member");
    }
    setActiveSlot(0);
    await renderRouter(routes, { initialUrl: "/profiles/add" });
    const limit = await screen.findByTestId("add-profile-limit", {}, SLOW);
    expect(within(limit).getByText("8 profiles at most")).toBeTruthy();
    expect(
      within(limit).getByText(
        "This device already has 8 profiles. Leave a business to add another one."
      )
    ).toBeTruthy();
    expect(screen.getByTestId("add-profile-join")).toBeDisabled();
    // A card of the account takes no profile of its own: added all the same, where the account is.
    expect(screen.getByTestId("add-profile-addCard")).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId("add-profile-addCard"));
    await waitFor(() => expect(screen).toHavePathname("/cards"), SLOW);
  });

  it("in a profile being added, goes back to the profile before it, its slot gone", async () => {
    await launch(OWNER);
    await addSlot("member");
    // The launch in the new slot, its profile not joined yet.
    resetDeviceProfiles();
    resetTerminalProfileCache();
    await loadDeviceProfiles();
    await renderRouter(routes, { initialUrl: "/profiles/add" });
    await fireEvent.press(await screen.findByTestId("add-profile-back", {}, SLOW));
    await waitFor(() => expect(appReload.reloads).toEqual(["profile not added"]), SLOW);
    expect(deviceProfiles()).toMatchObject({
      slots: [{ slot: 0, kind: "account", state: "ready" }],
      active: { slot: 0, cardId: null }
    });
  });
});

/** Fills the device with employee's profiles up to MAX_PROFILE_SLOTS, slot 0 shown. */
async function fullDevice(): Promise<void> {
  for (let index = 1; index < 8; index++) {
    await addSlot("member");
    setActiveSlot(index);
    await saveTerminalProfile({ ...MEMBER, team: index.toString(16).repeat(64) });
    await noteSlotProfile(index, "member");
  }
  setActiveSlot(0);
}

describe("an invitation's link on a device that takes payments", () => {
  it("is joined in a profile of its own: the app reloads there, the link taken up once", async () => {
    await launch(OWNER);
    await renderRouter(routes, { initialUrl: "/join#abc.def" });
    await waitFor(() => expect(appReload.reloads).toEqual(["profile added"]), SLOW);
    expect(deviceProfiles()).toMatchObject({
      active: { slot: 1, cardId: null },
      previous: { slot: 0, cardId: null },
      pending: { kind: "join", url: "/join#abc.def" }
    });
    expect(screen.getByTestId("join-elsewhere")).toBeTruthy();
  });

  it("says why when the device keeps as many profiles as it may, and goes back", async () => {
    await launch(OWNER);
    await fullDevice();
    await renderRouter(routes, { initialUrl: "/join#abc.def" });
    const failed = await screen.findByTestId("join-elsewhere-failed", {}, SLOW);
    expect(within(failed).getByText("8 profiles at most")).toBeTruthy();
    expect(
      within(failed).getByText(
        "This device already has 8 profiles. Leave a business to add another one."
      )
    ).toBeTruthy();
    expect(appReload.reloads).toEqual([]);
    await fireEvent.press(screen.getByTestId("join-elsewhere-back"));
    await waitFor(() => expect(screen).toHavePathname("/"), SLOW);
  });

  it("waits for the sale while the till's invoice waits: nothing added", async () => {
    await launch(OWNER);
    const before = deviceProfiles();
    noteInvoiceWait("open");
    await renderRouter(routes, { initialUrl: "/join#abc.def" });
    const failed = await screen.findByTestId("join-elsewhere-failed", {}, SLOW);
    expect(within(failed).getByText("Invoice pending")).toBeTruthy();
    expect(
      within(failed).getByText("Finish or cancel the sale before switching profiles.")
    ).toBeTruthy();
    expect(deviceProfiles()).toEqual(before);
    expect(appReload.reloads).toEqual([]);
  });
});

describe('"Businesses I work for" of the account\'s settings', () => {
  const kept = (team: string, businessName: string): SavedMembership => ({
    team: team.repeat(64),
    secret: "c".repeat(64),
    name: "Sam",
    deviceId: "d".repeat(32),
    joinedAt: 1_790_000_000,
    businessName,
    relays: ["wss://relay.port.example"],
    holder: "e".repeat(32),
    savedAt: 1_790_000_100
  });
  const HERE = kept("b", "Café du Port");
  const AWAY = kept("7", "Boulangerie Nord");

  /** The block, for an account that keeps `saved`; the device holds HERE in slot 1. */
  async function block(saved: SavedMembership[]) {
    await launch(OWNER);
    await addSlot("member");
    setActiveSlot(1);
    await saveTerminalProfile(MEMBER);
    await saveStoredRelays(HERE.relays);
    await saveMembership({
      version: 1,
      team: HERE.team,
      secret: HERE.secret,
      name: HERE.name,
      deviceId: HERE.deviceId,
      joinedAt: HERE.joinedAt,
      holder: HERE.holder!
    });
    await noteSlotProfile(1, "member");
    setActiveSlot(0);
    const settings = { memberships: saved } as unknown as MerchantSettings;
    await render(
      <NotificationsProvider>
        <SavedMembershipsBlock settings={settings} />
      </NotificationsProvider>
    );
  }

  const row = (membership: SavedMembership) =>
    screen.getByTestId(`saved-membership-${membership.team.slice(0, 8)}`);

  /** The account open (OWNER's), and the profiles waiting for this device, if any. */
  async function accountOpen(pending?: { teams: string[] | null }) {
    jest.spyOn(session, "getAccountWalletId").mockReturnValue(OWNER.walletId);
    if (!pending) return;
    const { updateDeviceProfiles } =
      jest.requireActual<typeof import("@/lib/profiles/registry")>("@/lib/profiles/registry");
    await updateDeviceProfiles((current) => ({
      ...current,
      pendingMemberships: { account: OWNER.walletId, teams: pending.teams }
    }));
  }

  it("says where each one is: on this device, or on another one, nothing to press", async () => {
    await accountOpen();
    await block([HERE, AWAY]);
    await waitFor(() => expect(within(row(HERE)).getByText("On this device")).toBeTruthy());
    expect(within(row(AWAY)).getByText("On another device")).toBeTruthy();
    expect(screen.queryByTestId("saved-membership-retry")).toBeNull();
    expect(
      screen.getByText(
        "Kept with your account: after logging out or on a new phone, they come back as soon as you log in, without a new invitation."
      )
    ).toBeTruthy();
  });

  it("says those being opened after a login", async () => {
    await launch(OWNER);
    await accountOpen({ teams: null });
    await block([HERE, AWAY]);
    await waitFor(() => expect(within(row(AWAY)).getByText("Checking…")).toBeTruthy());
    expect(within(row(HERE)).getByText("On this device")).toBeTruthy();
  });

  it("offers to try again one that could not come back yet", async () => {
    await launch(OWNER);
    await accountOpen({ teams: [AWAY.team] });
    const retry = jest.spyOn(memberships, "retryPendingMembership").mockResolvedValue("restored");
    await block([HERE, AWAY]);
    await waitFor(() => expect(within(row(AWAY)).getByText("Not on this device yet")).toBeTruthy());
    await fireEvent.press(within(row(AWAY)).getByTestId("saved-membership-retry"));
    expect(retry).toHaveBeenCalledWith(OWNER.walletId, AWAY);
  });

  it("says why a try failed: the relays, or the profile ended", async () => {
    await launch(OWNER);
    await accountOpen({ teams: [AWAY.team] });
    jest
      .spyOn(memberships, "retryPendingMembership")
      .mockRejectedValueOnce(new memberships.RestoreError("unreachable", "No answer"))
      .mockRejectedValueOnce(new memberships.RestoreError("inactive", "Ended"));
    await block([AWAY]);
    await fireEvent.press(await screen.findByTestId("saved-membership-retry"));
    // A notification's text without its final period.
    expect(await screen.findByText("Boulangerie Nord not restored")).toBeTruthy();
    expect(
      screen.getByText(
        "The Nostr relays did not answer. Check your internet connection, then try again"
      )
    ).toBeTruthy();
    await fireEvent.press(await screen.findByTestId("saved-membership-retry"));
    expect(
      await screen.findByText(
        "The business ended this employee profile: a new invitation will be needed"
      )
    ).toBeTruthy();
  });
});

describe("the welcome screen after the app reloaded", () => {
  /** A launch whose device's profiles carry `notice` (relaunch.ts), no profile on the device. */
  async function welcome(notice: Record<string, unknown>) {
    resetDeviceProfiles();
    await loadDeviceProfiles();
    const { updateDeviceProfiles } =
      jest.requireActual<typeof import("@/lib/profiles/registry")>("@/lib/profiles/registry");
    await updateDeviceProfiles((current) => ({ ...current, notice: notice as never }));
    resetDeviceProfiles();
    resetTerminalProfileCache();
    await loadDeviceProfiles();
    await renderRouter({ ...routes, index: LaunchScreen }, { initialUrl: "/" });
  }

  it("says the account deleted on another device, once", async () => {
    await welcome({ kind: "deleted", business: "Fine Bakery" });
    expect(await screen.findByTestId("account-deleted", {}, SLOW)).toHaveTextContent(/Fine Bakery/);
    // Taken: the next launch says nothing.
    expect(deviceProfiles()?.notice).toBeUndefined();
  });

  it("says the employee's last profile removed by its business", async () => {
    await welcome({ kind: "removed", business: "Café du Port" });
    expect(await screen.findByTestId("team-removed", {}, SLOW)).toHaveTextContent(
      /no longer part of the Café du Port team/
    );
  });

  it("tells the deletion done on this device", async () => {
    await welcome({ kind: "deletedHere" });
    expect(await screen.findByText("Your account has been deleted", {}, SLOW)).toBeTruthy();
  });
});
