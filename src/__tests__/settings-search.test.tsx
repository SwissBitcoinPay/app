import i18n from "@/i18n";

import type { Href } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Platform, StyleSheet } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import PosLayout from "@/app/(app)/pos/_layout";
import SettingsAccount from "@/app/(app)/settings/account";
import SettingsAddress from "@/app/(app)/settings/address";
import SettingsBank from "@/app/(app)/settings/bank";
import SettingsBilling from "@/app/(app)/settings/billing";
import SettingsPromotion from "@/app/(app)/settings/promotion";
import SettingsCharging from "@/app/(app)/settings/charging";
import SettingsDisplay from "@/app/(app)/settings/display";
import SettingsDomain from "@/app/(app)/settings/domain";
import SettingsHelp from "@/app/(app)/settings/help";
import SettingsIdentity from "@/app/(app)/settings/identity";
import SettingsIndex from "@/app/(app)/settings/index";
import SettingsMerchant from "@/app/(app)/settings/merchant";
import SettingsNetwork from "@/app/(app)/settings/network";
import SettingsNode from "@/app/(app)/settings/node";
import SettingsPayouts from "@/app/(app)/settings/payouts";
import SettingsPrinting from "@/app/(app)/settings/printing/index";
import SettingsProfile from "@/app/(app)/settings/profile";
import SettingsRecovery from "@/app/(app)/settings/recovery";
import SettingsRelays from "@/app/(app)/settings/relays";
import SettingsSecurity from "@/app/(app)/settings/security";
import SettingsSplit from "@/app/(app)/settings/split";
import SettingsLayout from "@/app/(app)/settings/_layout";
import LaunchScreen from "@/app/index";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import { PREVIEWS, type Preview } from "@/features/feature-previews/registry";
import { resetImages } from "@/features/media/images";
import { resetDeviceRelays } from "@/features/relays/device-relays";
import { resetRelayStatuses } from "@/features/relays/relay-test";
import {
  settingsIndex,
  type IndexedSetting,
  type SearchAudience
} from "@/features/settings/search/settings-index";
import { inviteEmployee } from "@/features/team/owner";
import { joinTeam, previewInvite, resetMembershipCache } from "@/features/team/member";
import { resetPayRequests } from "@/features/terminal/invoice";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { inviteLinkOf } from "@/lib/team/invite";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { lightColors as colors, space } from "@/theme";

import { TEST_WALLET_ID, openCardHolderAccount, openTestAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";

// The browser's local network permission (web): none in the apps, as the real native module.
jest.mock("../lib/nostr/local-network", () => ({
  askLocalNetworkAccess: jest.fn(async () => null)
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));
jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn(),
  newDepositAddress: jest.fn(),
  isWalletConnected: () => false,
  getWalletConnectionId: () => null,
  subscribeWallet: () => () => undefined
}));
jest.mock("../features/terminal/useRate", () => ({
  useRate: () => ({
    rate: 50000,
    hour: undefined,
    loading: false,
    current: () => 50000
  })
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../config/team", () => ({
  ...jest.requireActual("../config/team"),
  getInviteOrigin: () => "https://web.example"
}));
jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: () => ({
    variant: "staging",
    version: "3.0.0",
    buildNumber: "3000000",
    commit: "f82ecab",
    updates: null
  })
}));
const mockDesktop = jest.fn(() => false);
jest.mock("@/components/layout/useIsDesktop", () => ({
  ...jest.requireActual("@/components/layout/useIsDesktop"),
  useIsDesktop: () => mockDesktop()
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": PosLayout,
  "(app)/pos/index": AmountScreen,
  "(app)/settings/_layout": SettingsLayout,
  "(app)/settings/index": SettingsIndex,
  "(app)/settings/identity": SettingsIdentity,
  "(app)/settings/address": SettingsAddress,
  "(app)/settings/billing": SettingsBilling,
  "(app)/settings/promotion": SettingsPromotion,
  "(app)/settings/display": SettingsDisplay,
  "(app)/settings/charging": SettingsCharging,
  "(app)/settings/printing/index": SettingsPrinting,
  "(app)/settings/payouts": SettingsPayouts,
  "(app)/settings/network": SettingsNetwork,
  "(app)/settings/security": SettingsSecurity,
  "(app)/settings/recovery": SettingsRecovery,
  "(app)/settings/help": SettingsHelp,
  "(app)/settings/account": SettingsAccount,
  "(app)/settings/profile": SettingsProfile,
  "(app)/settings/relays": SettingsRelays,
  "(app)/settings/node": SettingsNode,
  "(app)/settings/domain": SettingsDomain,
  "(app)/settings/split": SettingsSplit,
  "(app)/settings/bank": SettingsBank,
  "(app)/settings/merchant": SettingsMerchant
};

/** Decorative glows and spinners are hidden from screen readers: found with the hidden elements. */
const HIDDEN = { includeHiddenElements: true };

/** The owner's device, unlocked: its account open (done), its point of sale prepared. */
async function ownerDevice(patch: Parameters<typeof openTestAccount>[0] = {}) {
  await openTestAccount({ usage: "merchant", signUp: "done", ...patch });
  await saveTerminalProfile({
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  });
  resetTerminalProfileCache();
}

/** A card holder's device, unlocked. */
async function cardHolderDevice() {
  await openCardHolderAccount();
  await saveTerminalProfile({
    version: 4,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  });
  resetTerminalProfileCache();
}

/** An employee's device, joined to the owner's team as Alice. */
async function employeeDevice() {
  await ownerDevice();
  const { url } = await inviteEmployee("Alice");
  closeAccount();
  fileSystem.resetFileSystem();
  secureStore.resetSecureStore();
  resetTerminalProfileCache();
  resetMembershipCache();
  resetDeviceRelays();
  await joinTeam(await previewInvite(inviteLinkOf(url)!));
}

/** The app's router, as a screen's code moves back. */
function appRouter(): (typeof import("expo-router"))["router"] {
  return jest.requireActual<typeof import("expo-router")>("expo-router").router;
}

async function open(initialUrl: string) {
  const router = await renderRouter(routes, { initialUrl });
  return { router };
}

/** Types `query` in the search of "Settings". */
async function search(query: string) {
  await fireEvent.changeText(await screen.findByTestId("settings-search"), query);
}

/** The results' titles, in the order shown. */
function resultIds(): string[] {
  return screen
    .queryAllByTestId(/^settings-search-result-/)
    .map((row) => String(row.props.testID).replace("settings-search-result-", ""));
}

type Node = NonNullable<ReturnType<typeof screen.getByTestId>["parent"]>;

/** The block lit by a search's result: the one glow on the screen, and the view it lights. */
function litBlock(): Node {
  const glows = screen.queryAllByTestId("setting-arrival-glow", HIDDEN);
  expect(glows).toHaveLength(1);
  let node = glows[0]!.parent;
  while (node && typeof node.type !== "string") node = node.parent;
  return node!;
}

/** The parts of a row's title in umber (a search's matches). */
function highlightsOf(row: Node): string[] {
  return within(row)
    .queryAllByText(/.+/)
    .filter((text) => StyleSheet.flatten(text.props.style)?.color === colors.text.accent)
    .map((text) => String(text.props.children));
}

/** The index of the holder this device shows, as the app's screens build it (an app: iOS). */
function indexOf(audience: SearchAudience): IndexedSetting[] {
  return settingsIndex(i18n.t, {
    audience,
    settings: audience === "member" ? null : getAccountSettings(),
    appLockVisible: audience === "merchant",
    crashReportsVisible: true,
    installOffered: false
  });
}

jest.setTimeout(60_000);

beforeEach(() => {
  resetPayRequests();
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  resetImages();
  resetRelayStatuses();
  mockDesktop.mockReturnValue(false);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("Searching Settings on a phone", () => {
  it("shows the settings found in place of the cards, counted, their matches highlighted", async () => {
    await ownerDevice();
    await open("/settings");
    expect(await screen.findByTestId("settings-card-identity")).toBeTruthy();
    expect(screen.getByTestId("settings-search")).toHaveProp("placeholder", "Search settings");

    await search("account");
    expect(screen.queryByTestId("settings-card-identity")).toBeNull();
    expect(screen.queryByTestId("logout")).toBeNull();
    expect(screen.queryByTestId("settings-version")).toBeNull();
    // By their title first, then by their path ("Payouts › Bank account", "Account").
    expect(resultIds().slice(0, 4)).toEqual(["bank-account", "delete-account", "iban", "logout"]);
    expect(screen.getByTestId("settings-search-count")).toHaveTextContent(
      `${resultIds().length} settings`
    );
    const bank = screen.getByTestId("settings-search-result-bank-account");
    expect(bank).toHaveAccessibleName("Bank account");
    expect(bank).toHaveTextContent(/Bank account\s*Payouts/);
    expect(highlightsOf(bank)).toEqual(["account"]);
    expect(screen.getByTestId("settings-search-result-iban")).toHaveTextContent(
      /IBAN\s*Payouts › Bank account/
    );
    expect(highlightsOf(screen.getByTestId("settings-search-result-iban"))).toEqual([]);

    // One setting: its count in the singular.
    await search("reference currency");
    expect(resultIds()).toEqual(["currency"]);
    expect(screen.getByTestId("settings-search-count")).toHaveTextContent("1 setting");
  });

  it('says "No setting found", and the cross brings the cards back', async () => {
    await ownerDevice();
    await open("/settings");
    await search("tip jar");
    expect(await screen.findByTestId("settings-search-empty")).toHaveTextContent(
      "No setting found"
    );
    expect(screen.queryByTestId("settings-search-count")).toBeNull();
    await fireEvent.press(screen.getByLabelText("Clear the search"));
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "");
    expect(screen.getByTestId("settings-card-identity")).toBeTruthy();
    expect(screen.queryByLabelText("Clear the search")).toBeNull();
  });

  it("opens a result's page, its setting lit, and goes back to the results", async () => {
    await ownerDevice();
    const { router } = await open("/settings");
    await search("reference");
    await fireEvent.press(screen.getByTestId("settings-search-result-currency"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/billing"));
    expect(router.getSearchParams()).toEqual({ focus: "currency" });
    const page = await screen.findByTestId("settings-page-billing");
    // Room above the first block for its glow, which spreads beyond its edges.
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingTop).toBe(space[5]);
    // The block of the currency lit, nothing else.
    expect(within(litBlock()).getByTestId("display-currency")).toBeTruthy();
    expect(within(litBlock()).queryByTestId("vat-rate-field")).toBeNull();

    await fireEvent.press(screen.getByTestId("settings-page-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings"));
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "reference");
    expect(resultIds()).toEqual(["currency"]);
  });

  it("lights nothing on a page opened without a search, or with a name that is not a setting's", async () => {
    await ownerDevice();
    await open("/settings/billing?focus=seed");
    const page = await screen.findByTestId("settings-page-billing");
    expect(screen.queryAllByTestId("setting-arrival-glow", HIDDEN)).toHaveLength(0);
    expect(StyleSheet.flatten(page.props.contentContainerStyle).paddingTop).toBe(space[3]);
  });

  it("opens the sub-screens: the bank account as its row does, the relays, the node, the domain", async () => {
    await ownerDevice({ bitcoinPercent: 60, payoutAccountId: "acc-1" });
    const { router } = await open("/settings");
    for (const [query, id, path] of [
      ["iban", "iban", "/settings/bank"],
      ["add a relay", "relays-add", "/settings/relays"],
      ["my node", "node-own", "/settings/node"],
      ["domain name", "domain-name", "/settings/domain"],
      ["payout currency", "payout-currency", "/settings/split"]
    ] as const) {
      await search(query);
      await fireEvent.press(screen.getByTestId(`settings-search-result-${id}`));
      await waitFor(() => expect(router.getPathname()).toBe(path));
      // A sub-screen opens as it is: nothing lit.
      expect(screen.queryAllByTestId("setting-arrival-glow", HIDDEN)).toHaveLength(0);
      await act(() => appRouter().back());
      await waitFor(() => expect(router.getPathname()).toBe("/settings"));
    }
  });

  it("opens the split first for the bank account without a share in a currency, as its row", async () => {
    await ownerDevice();
    const { router } = await open("/settings");
    await search("iban");
    await fireEvent.press(screen.getByTestId("settings-search-result-iban"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/split"));
  });

  it('opens "Delete account" on the page "Account", lit, and "Log out" on the screen itself', async () => {
    await ownerDevice();
    const { router } = await open("/settings");
    // Not on the first screen: on the page of "Account", as on a computer in its tab.
    expect(screen.queryByTestId("delete-account")).toBeNull();
    await search("delete");
    await fireEvent.press(screen.getByTestId("settings-search-result-delete-account"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/account"));
    expect(router.getSearchParams()).toEqual({ focus: "delete-account" });
    expect(await screen.findByTestId("settings-page-account")).toBeTruthy();
    expect(within(litBlock()).getByTestId("delete-account")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("settings-page-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings"));
    expect(resultIds()).toEqual(["delete-account"]);

    // "Log out": on the screen itself, the search emptied.
    await search("log out");
    await fireEvent.press(screen.getByTestId("settings-search-result-logout"));
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "");
    expect(screen.getByTestId("settings-card-identity")).toBeTruthy();
    expect(within(litBlock()).getByTestId("logout")).toBeTruthy();
    expect(router.getPathname()).toBe("/settings");
  });

  it("never lights a block of the screen again once another search was emptied", async () => {
    await ownerDevice();
    await open("/settings");
    await search("log out");
    await fireEvent.press(screen.getByTestId("settings-search-result-logout"));
    expect(within(litBlock()).getByTestId("logout")).toBeTruthy();

    // Another search, emptied: the rubrics back, nothing lit.
    await search("theme");
    await fireEvent.press(screen.getByLabelText("Clear the search"));
    expect(screen.getByTestId("settings-card-identity")).toBeTruthy();
    expect(screen.queryAllByTestId("setting-arrival-glow", HIDDEN)).toHaveLength(0);

    // The same result chosen again lights it again.
    await search("log out");
    await fireEvent.press(screen.getByTestId("settings-search-result-logout"));
    expect(within(litBlock()).getByTestId("logout")).toBeTruthy();
  });

  it('never lights an employee\'s "Leave the business" again once another search was emptied', async () => {
    await employeeDevice();
    await open("/settings");
    await search("leave");
    await fireEvent.press(screen.getByTestId("settings-search-result-leave"));
    expect(within(litBlock()).getByTestId("leave-business")).toBeTruthy();
    await search("theme");
    await fireEvent.press(screen.getByLabelText("Clear the search"));
    expect(screen.queryAllByTestId("setting-arrival-glow", HIDDEN)).toHaveLength(0);
  });

  it('finds a card holder\'s own settings only, and lights "Create my merchant profile"', async () => {
    await cardHolderDevice();
    await open("/settings");
    await search("iban");
    expect(await screen.findByTestId("settings-search-empty")).toBeTruthy();
    await search("tolerance");
    expect(screen.getByTestId("settings-search-empty")).toBeTruthy();

    await search("merchant profile");
    await fireEvent.press(screen.getByTestId("settings-search-result-merchant-profile"));
    expect(within(litBlock()).getByTestId("merchant-create")).toBeTruthy();
  });

  it("finds an employee's settings: its profile, its relays, leaving the business", async () => {
    await employeeDevice();
    const { router } = await open("/settings");
    await search("tolerance");
    expect(await screen.findByTestId("settings-search-empty")).toBeTruthy();

    await search("photo");
    await fireEvent.press(screen.getByTestId("settings-search-result-profile"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/profile"));
    expect(within(litBlock()).getByTestId("member-photo")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("settings-page-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings"));

    await search("leave");
    await fireEvent.press(screen.getByTestId("settings-search-result-leave"));
    expect(within(litBlock()).getByTestId("leave-business")).toBeTruthy();
  });
});

describe("Searching Settings in till mode", () => {
  /** The owner's device, its account closed: "Settings" reduced (LockedSettings.tsx). */
  async function tillMode() {
    await ownerDevice();
    const business = getAccountSettings()!.businessName;
    closeAccount();
    return business;
  }

  it('greys what needs the account, opening nothing; "Help" opens, its setting lit', async () => {
    const business = await tillMode();
    const { router } = await open("/settings");
    expect(await screen.findByTestId("settings-locked")).toBeTruthy();
    await search("app");
    // The app's lock and the currencies greyed; the log and support, "Help"'s, open.
    const lock = screen.getByTestId("settings-search-result-app-lock");
    expect(lock).toBeDisabled();
    const attach = screen.getByTestId("settings-search-result-support-attach");
    expect(attach).not.toBeDisabled();
    expect(highlightsOf(attach)).toEqual(["app"]);
    // Greyed, its matches too.
    expect(highlightsOf(lock)).toEqual([]);
    // Names only: nothing of the business.
    expect(screen.getByTestId("settings-search-results")).not.toHaveTextContent(business, {
      exact: false
    });

    await fireEvent.press(lock);
    expect(router.getPathname()).toBe("/settings");

    await fireEvent.press(attach);
    await waitFor(() => expect(router.getPathname()).toBe("/settings/help"));
    expect(within(litBlock()).getByTestId("support-attach-row")).toBeTruthy();
  });

  it('opens "Help"\'s tab on a computer, its setting lit, the others greyed', async () => {
    mockDesktop.mockReturnValue(true);
    await tillMode();
    await open("/settings");
    expect(await screen.findByTestId("settings-locked")).toBeTruthy();
    await search("crash");
    expect(screen.getByTestId("settings-search-result-crash-reports")).not.toBeDisabled();
    await search("theme");
    expect(screen.getByTestId("settings-search-result-theme")).toBeDisabled();
    await search("contact");
    await fireEvent.press(screen.getByTestId("settings-search-result-support"));
    expect(screen.getByTestId("settings-tab-help")).toBeSelected();
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "");
    expect(within(litBlock()).getByTestId("support-contact")).toBeTruthy();
  });
});

describe("Searching Settings on a computer", () => {
  beforeEach(() => mockDesktop.mockReturnValue(true));

  it("drops the results under the field; a result shows its tab, lit, the field emptied", async () => {
    await ownerDevice();
    await open("/settings");
    expect(await screen.findByTestId("settings-tab-identity")).toBeSelected();
    expect(screen.queryByTestId("settings-search-menu")).toBeNull();

    await search("account");
    const menu = screen.getByTestId("settings-search-menu");
    expect(within(menu).getByTestId("settings-search-result-bank-account")).toBeTruthy();
    // The tab shown stays under the menu.
    expect(screen.getByTestId("settings-tab-identity")).toBeSelected();
    expect(screen.getByTestId("business-name-field")).toBeTruthy();

    await search("reference");
    await fireEvent.press(screen.getByTestId("settings-search-result-currency"));
    expect(screen.getByTestId("settings-tab-billing")).toBeSelected();
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "");
    expect(within(litBlock()).getByTestId("display-currency")).toBeTruthy();

    // Another tab chosen: the glow goes with the search.
    await fireEvent.press(screen.getByTestId("settings-tab-display"));
    expect(screen.queryAllByTestId("setting-arrival-glow", HIDDEN)).toHaveLength(0);
  });

  it("closes the menu on Escape or a press beside it, the text kept; the field opens it again", async () => {
    await ownerDevice();
    await open("/settings");
    await search("theme");
    expect(screen.getByTestId("settings-search-menu")).toBeTruthy();
    await fireEvent(screen.getByTestId("settings-search"), "keyPress", {
      nativeEvent: { key: "Escape" }
    });
    await waitFor(() => expect(screen.queryByTestId("settings-search-menu")).toBeNull());
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "theme");

    await fireEvent(screen.getByTestId("settings-search"), "focus");
    expect(screen.getByTestId("settings-search-menu")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("settings-search-outside"));
    await waitFor(() => expect(screen.queryByTestId("settings-search-menu")).toBeNull());
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "theme");
  });

  it('says "No setting found" in the menu, and a tab chosen empties the field', async () => {
    await ownerDevice();
    await open("/settings");
    await search("tip jar");
    expect(within(screen.getByTestId("settings-search-menu")).getByText("No setting found"));
    await fireEvent.press(screen.getByTestId("settings-tab-network"));
    expect(screen.getByTestId("settings-search")).toHaveProp("value", "");
    await waitFor(() => expect(screen.queryByTestId("settings-search-menu")).toBeNull());
  });

  it("opens the relays', the node's and the domain's dialogs in their tab", async () => {
    await ownerDevice();
    await open("/settings");
    for (const [query, id, tab, dialog] of [
      ["add a relay", "relays-add", "network", "relays-dialog"],
      ["my node", "node-own", "network", "node-dialog"],
      ["domain name", "domain-name", "identity", "domain-dialog"]
    ] as const) {
      await search(query);
      await fireEvent.press(screen.getByTestId(`settings-search-result-${id}`));
      expect(screen.getByTestId(`settings-tab-${tab}`)).toBeSelected();
      expect(await screen.findByTestId(dialog)).toBeTruthy();
      // Closed, then the tab shown again: the dialog stays closed.
      await fireEvent.press(
        screen.getByTestId(`settings-tab-${tab === "network" ? "identity" : "network"}`)
      );
      await fireEvent.press(screen.getByTestId(`settings-tab-${tab}`));
      await waitFor(() => expect(screen.queryByTestId(dialog)).toBeNull());
    }
  });

  it('lights "Log out" at the title\'s right, the tab shown kept', async () => {
    await ownerDevice();
    await open("/settings");
    await screen.findByTestId("settings-tab-identity");
    await search("log out");
    await fireEvent.press(screen.getByTestId("settings-search-result-logout"));
    expect(screen.getByTestId("settings-tab-identity")).toBeSelected();
    expect(within(litBlock()).getByTestId("logout")).toBeTruthy();
  });
});

describe("A link to a setting on a computer", () => {
  beforeEach(() => mockDesktop.mockReturnValue(true));

  const glows = () => screen.queryAllByTestId("setting-arrival-glow", HIDDEN);

  it.each([
    ["/settings/identity?focus=customer-contact", "identity", "customer-contact"],
    ["/settings/help?focus=support", "help", "support-contact"],
    ["/settings/domain", "identity", "domain-row"],
    ["/settings/relays", "network", "edit-relays"],
    ["/settings/node", "network", "node-row"]
  ])("shows %s in its tab, its block lit", async (link, tab, block) => {
    await ownerDevice();
    const { router } = await open(link);
    await waitFor(() => expect(screen.getByTestId(`settings-tab-${tab}`)).toBeSelected());
    expect(router.getPathname()).toBe("/settings");
    expect(within(litBlock().parent!).getByTestId(block)).toBeTruthy();
  });

  it("shows it once: the tab chosen next stays, the same link followed again lights it again", async () => {
    await ownerDevice();
    const { router } = await open("/settings");
    for (let time = 0; time < 2; time += 1) {
      await act(async () => appRouter().push("/settings/billing?focus=currency"));
      await waitFor(() => expect(screen.getByTestId("settings-tab-billing")).toBeSelected());
      expect(within(litBlock()).getByTestId("display-currency")).toBeTruthy();
      expect(router.getSearchParams()).toEqual({});
      await fireEvent.press(screen.getByTestId("settings-tab-display"));
      expect(screen.getByTestId("settings-tab-display")).toBeSelected();
      expect(glows()).toHaveLength(0);
    }
  });

  it("lights nothing for a name that is no setting's, and ignores a tab the holder has not", async () => {
    await ownerDevice();
    await open("/settings/billing?focus=seed");
    await waitFor(() => expect(screen.getByTestId("settings-tab-billing")).toBeSelected());
    expect(glows()).toHaveLength(0);
    await act(async () => appRouter().push("/settings?tab=profile&focus=profile"));
    expect(await screen.findByTestId("settings-tab-identity")).toBeSelected();
    expect(glows()).toHaveLength(0);
  });

  it('is where "Try it" of every preview of a setting leads', async () => {
    const actions = Object.entries(PREVIEWS as Record<string, Preview>).flatMap(
      ([id, { action, layouts }]) =>
        String(action).startsWith("/settings/") && (layouts?.includes("desktop") ?? true)
          ? [{ id, link: new URL(String(action), "https://app.example") }]
          : []
    );
    expect(actions.map(({ id }) => id)).toEqual(
      expect.arrayContaining(["promotion", "customer-contact"])
    );
    await ownerDevice();
    await open("/settings");
    for (const { link } of actions) {
      await act(async () => appRouter().push(`${link.pathname}${link.search}` as Href));
      const tab = link.pathname.replace("/settings/", "settings-tab-");
      await waitFor(() => expect(screen.getByTestId(tab)).toBeSelected());
      expect(glows()).toHaveLength(link.searchParams.has("focus") ? 1 : 0);
      // Back: the block it lit goes with its screen.
      await act(async () => appRouter().back());
    }
  });
});

describe("Every result of the search leads to its setting", () => {
  /**
   * Each setting of the holder's index found by its title and chosen: its page (a phone) or its
   * tab (a computer) shows its block lit, or its sub-screen opens.
   */
  async function everyResult(audience: SearchAudience, desktop: boolean) {
    const { router } = await open("/settings");
    await screen.findByTestId("settings-search");
    const index = indexOf(audience);
    expect(index.length).toBeGreaterThan(5);
    for (const setting of index) {
      await search(setting.title);
      await fireEvent.press(screen.getByTestId(`settings-search-result-${setting.id}`));
      const to = setting.to;
      if (to.kind === "screen") {
        const pathname = router.getPathname();
        if (desktop && ["relays", "node", "domain"].includes(to.screen)) {
          expect(screen.getByTestId(`settings-tab-${setting.rubric}`)).toBeSelected();
        } else {
          expect(pathname).not.toBe("/settings");
          await act(() => appRouter().back());
          await waitFor(() => expect(router.getPathname()).toBe("/settings"));
        }
        continue;
      }
      // Its block lit.
      expect(litBlock()).toBeTruthy();
      if (to.kind === "anchor" && !desktop) {
        expect(router.getPathname()).toBe(`/settings/${setting.rubric}`);
        await fireEvent.press(screen.getByTestId("settings-page-back"));
        await waitFor(() => expect(router.getPathname()).toBe("/settings"));
      } else if (desktop && to.anchor !== "logout") {
        expect(screen.getByTestId(`settings-tab-${setting.rubric}`)).toBeSelected();
      }
    }
  }

  it("on a merchant's phone", async () => {
    await ownerDevice();
    expect(Platform.OS).not.toBe("web");
    await everyResult("merchant", false);
  });

  it("on a merchant's computer", async () => {
    mockDesktop.mockReturnValue(true);
    await ownerDevice();
    await everyResult("merchant", true);
  });

  it("on a card holder's phone", async () => {
    await cardHolderDevice();
    await everyResult("cardHolder", false);
  });

  it("on a card holder's computer", async () => {
    mockDesktop.mockReturnValue(true);
    await cardHolderDevice();
    await everyResult("cardHolder", true);
  });

  it("on an employee's phone", async () => {
    await employeeDevice();
    await everyResult("member", false);
  });

  it("on an employee's computer", async () => {
    mockDesktop.mockReturnValue(true);
    await employeeDevice();
    await everyResult("member", true);
  });
});
