import "@/i18n";

import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Linking } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import PosLayout from "@/app/(app)/pos/_layout";
import SettingsBilling from "@/app/(app)/settings/billing";
import SettingsIdentity from "@/app/(app)/settings/identity";
import SettingsIndex from "@/app/(app)/settings/index";
import SettingsPromotion from "@/app/(app)/settings/promotion";
import SettingsLayout from "@/app/(app)/settings/_layout";
import LaunchScreen from "@/app/index";
import { BTC_MAP_ADD_URL } from "@/config/promotion";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import { inviteEmployee } from "@/features/team/owner";
import { joinTeam, previewInvite, resetMembershipCache } from "@/features/team/member";
import { resetDeviceRelays } from "@/features/relays/device-relays";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { inviteLinkOf } from "@/lib/team/invite";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openCardHolderAccount, openTestAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * "Settings › Promotion" (src/features/promotion/): a merchant's owner's only, its two ways ticked
 * from the start, its form started from the account, the mail opened in the merchant's mail app,
 * its text copied, BTC Map's page opened by the same tap; nothing saved.
 */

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
  useRate: () => ({ rate: 50000, hour: undefined, loading: false, current: () => 50000 })
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../config/team", () => ({
  ...jest.requireActual("../config/team"),
  getInviteOrigin: () => "https://web.example"
}));
const mockCopy = jest.fn(async (_text: string) => true);
jest.mock("expo-clipboard", () => ({ setStringAsync: (text: string) => mockCopy(text) }));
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
  "(app)/settings/billing": SettingsBilling,
  "(app)/settings/promotion": SettingsPromotion
};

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

async function open(initialUrl: string) {
  const router = await renderRouter(routes, { initialUrl });
  return { router };
}

/** A field's value, as typed. */
const valueOf = (testID: string) => screen.getByTestId(testID).props.value as string;

/** The subject and the body of a `mailto:` link, decoded. */
function decodeMailto(link: string): { to: string; subject: string; body: string } {
  const [to, query] = link.replace(/^mailto:/, "").split("?") as [string, string];
  const params = new Map(
    query.split("&").map((pair) => {
      const [key, value] = pair.split("=") as [string, string];
      return [key, decodeURIComponent(value)] as const;
    })
  );
  return { to, subject: params.get("subject")!, body: params.get("body")! };
}

let openURL: jest.SpyInstance;

jest.setTimeout(30_000);

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  secureStore.resetSecureStore();
  resetTerminalProfileCache();
  mockDesktop.mockReturnValue(false);
  mockCopy.mockReset();
  mockCopy.mockImplementation(async () => true);
  openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('"Promotion" in Settings', () => {
  it("is a merchant's rubric of its business, on a phone, after its billing", async () => {
    await ownerDevice();
    await open("/settings");
    const row = await screen.findByTestId("settings-card-promotion");
    expect(row).toHaveAccessibleName("Promotion, Get known for free");
    const business = screen
      .getAllByTestId(/^settings-card-/)
      .map((card) => String(card.props.testID));
    expect(business.slice(0, 4)).toEqual([
      "settings-card-identity",
      "settings-card-address",
      "settings-card-billing",
      "settings-card-promotion"
    ]);
    await fireEvent.press(row);
    const page = await screen.findByTestId("settings-page-promotion");
    expect(within(page).getByText("Promote my business for free")).toBeTruthy();
    expect(within(page).getByTestId("promotion-choices")).toBeTruthy();
  });

  it("is a tab of a merchant's computer", async () => {
    mockDesktop.mockReturnValue(true);
    await ownerDevice();
    await open("/settings");
    await fireEvent.press(await screen.findByTestId("settings-tab-promotion"));
    const panel = await screen.findByTestId("settings-panel-promotion");
    expect(within(panel).getByTestId("promotion-block")).toBeTruthy();
    expect(within(panel).getByTestId("promotion-choices")).toBeTruthy();
  });

  it("is never a card holder's: its link leads back to Settings", async () => {
    await openCardHolderAccount();
    await saveTerminalProfile({
      version: 4,
      walletId: TEST_WALLET_ID,
      backupKey: getAccountBackupKey()!,
      businessName: getAccountSettings()?.businessName ?? "",
      currency: "CHF"
    });
    resetTerminalProfileCache();
    const { router } = await open("/settings/promotion");
    await waitFor(() => expect(router.getPathname()).toBe("/settings"));
    await screen.findByTestId("settings-card-display");
    expect(screen.queryByTestId("settings-card-promotion")).toBeNull();
    expect(screen.queryByTestId("promotion-block")).toBeNull();
  });

  it("is never an employee's", async () => {
    await ownerDevice();
    const { url } = await inviteEmployee("Alice");
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetMembershipCache();
    resetDeviceRelays();
    await joinTeam(await previewInvite(inviteLinkOf(url)!));
    const { router } = await open("/settings/promotion");
    await waitFor(() => expect(router.getPathname()).toBe("/settings"));
    await screen.findByTestId("settings-card-profile");
    expect(screen.queryByTestId("settings-card-promotion")).toBeNull();
    expect(screen.queryByTestId("promotion-block")).toBeNull();
  });
});

/** Whether a way to make the business known is ticked. */
const ticked = (testID: string) =>
  (screen.getByTestId(testID).props.accessibilityState as { checked: boolean }).checked;

/** The `mailto:` links opened, decoded. */
const mailsOpened = () =>
  openURL.mock.calls
    .map(([url]) => String(url))
    .filter((url) => url.startsWith("mailto:"))
    .map(decodeMailto);

describe("Promote my business for free", () => {
  it("starts with both ways ticked, from what the account knows: its name and its domain", async () => {
    await ownerDevice({
      businessName: "Café du Lac",
      domain: { name: "cafe-du-lac.ch", provenAt: null },
      businessAddress: { street: "Quai 1", postalCode: "1003", city: "Lausanne", country: "CH" }
    });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    expect(ticked("promotion-choice-sattle")).toBe(true);
    expect(ticked("promotion-choice-btc-map")).toBe(true);
    expect(screen.getByTestId("promotion-choice-btc-map")).toHaveAccessibleName(
      "BTC Map, The world map of bitcoin businesses, independent of sattle.me"
    );
    expect(valueOf("promotion-name")).toBe("Café du Lac");
    // The domain alone: the mail gives it with its scheme.
    expect(valueOf("promotion-website")).toBe("cafe-du-lac.ch");
    expect(valueOf("promotion-x")).toBe("");
    expect(valueOf("promotion-instagram")).toBe("");
    // No type, town nor country: found from the business's links.
    expect(screen.queryByText(/^(City|Country|Type of business)/)).toBeNull();
    // The address to send from, after the website typed; the consent; how to change or withdraw.
    expect(screen.getByTestId("promotion-sender")).toHaveTextContent(
      "Send it from the business's email address (e.g. contact@cafe-du-lac.ch): that's our proof.",
      { exact: false }
    );
    await fireEvent.changeText(screen.getByTestId("promotion-website"), "www.cafedulac.ch/fr");
    expect(screen.getByTestId("promotion-sender")).toHaveTextContent(
      "(e.g. contact@cafedulac.ch)",
      {
        exact: false
      }
    );
    await fireEvent.changeText(screen.getByTestId("promotion-website"), "");
    expect(screen.getByTestId("promotion-sender")).toHaveTextContent(
      "(e.g. contact@your-business.com)",
      { exact: false }
    );
    expect(screen.getByTestId("promotion-consent")).toHaveTextContent(
      "By sending it, you agree that sattle.me may publish this information."
    );
    expect(screen.getByTestId("promotion-manage")).toHaveTextContent(
      "To change or withdraw your listing: hello@sattle.me."
    );
    // Nothing more: no state of a listing, no date, no withdrawal.
    expect(screen.queryByText(/listed|withdraw my/i)).toBeNull();
  });

  it("says what the button opens: the mail, and BTC Map while ticked", async () => {
    await ownerDevice({ businessName: "Café du Lac", domain: { name: "cafe.ch", provenAt: null } });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    const button = () => screen.getByTestId("promotion-prepare");
    expect(button()).toHaveAccessibleName("Prepare my email, and open BTC Map");
    expect(button()).toBeEnabled();

    await fireEvent.press(screen.getByTestId("promotion-choice-btc-map"));
    expect(ticked("promotion-choice-btc-map")).toBe(false);
    // Its icon's glyph before its label.
    expect(button()).toHaveAccessibleName(/^[^A-Za-z]*Prepare my email$/);

    // BTC Map alone: no form, nothing to copy, whatever the form held.
    await fireEvent.press(screen.getByTestId("promotion-choice-btc-map"));
    await fireEvent.changeText(screen.getByTestId("promotion-name"), "");
    expect(button()).toBeDisabled();
    await fireEvent.press(screen.getByTestId("promotion-choice-sattle"));
    expect(screen.queryByTestId("promotion-form")).toBeNull();
    expect(screen.queryByTestId("promotion-copy")).toBeNull();
    expect(button()).toHaveAccessibleName(/^[^A-Za-z]*Open BTC Map$/);
    expect(button()).toBeEnabled();
    expect(screen.getByTestId("promotion-manage")).toBeTruthy();

    // None: the button waits, saying why.
    await fireEvent.press(screen.getByTestId("promotion-choice-btc-map"));
    expect(button()).toHaveAccessibleName("Choose at least one option");
    expect(button()).toBeDisabled();

    // The form back as it was left.
    await fireEvent.press(screen.getByTestId("promotion-choice-sattle"));
    expect(valueOf("promotion-name")).toBe("");
    expect(screen.getByText("Enter the business's name")).toBeTruthy();
  });

  it("waits for a name and a link, and says what is wrong in a field once left", async () => {
    await ownerDevice({ businessName: "Café du Lac" });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    // No domain: no link yet.
    expect(valueOf("promotion-website")).toBe("");
    expect(screen.getByTestId("promotion-links")).toBeTruthy();
    expect(screen.getByText("At least one link")).toBeTruthy();
    expect(screen.getByTestId("promotion-prepare")).toBeDisabled();
    expect(screen.getByTestId("promotion-copy")).toBeDisabled();

    await fireEvent.changeText(screen.getByTestId("promotion-x"), "@cafedulac");
    expect(screen.getByTestId("promotion-prepare")).toBeEnabled();
    expect(screen.getByTestId("promotion-copy")).toBeEnabled();

    await fireEvent.changeText(screen.getByTestId("promotion-website"), "the lake café");
    expect(screen.getByTestId("promotion-prepare")).toBeDisabled();
    // Not while it is typed.
    expect(
      screen.queryByText("Enter a website's address, for example your-business.com")
    ).toBeNull();
    await fireEvent(screen.getByTestId("promotion-website"), "blur");
    expect(
      screen.getByText("Enter a website's address, for example your-business.com")
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("promotion-website"), "cafe-du-lac.ch");
    expect(
      screen.queryByText("Enter a website's address, for example your-business.com")
    ).toBeNull();
    expect(screen.getByTestId("promotion-prepare")).toBeEnabled();

    await fireEvent.changeText(screen.getByTestId("promotion-name"), "  ");
    await fireEvent(screen.getByTestId("promotion-name"), "blur");
    expect(screen.getByText("Enter the business's name")).toBeTruthy();
    expect(screen.getByTestId("promotion-prepare")).toBeDisabled();
  });

  it("says at once what is wrong in a field the account filled in", async () => {
    // A verified domain longer than a website the form takes.
    const name = `${"a".repeat(60)}.${"b".repeat(40)}.ch`;
    await ownerDevice({ businessName: "Café du Lac", domain: { name, provenAt: null } });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    expect(screen.getByText("Too long: 100 characters at most")).toBeTruthy();
    expect(screen.getByTestId("promotion-prepare")).toBeDisabled();
  });

  it("opens BTC Map, then the mail app over it on the mail written, and saves nothing", async () => {
    await ownerDevice({ businessName: "Café du Lac" });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    await fireEvent.changeText(
      screen.getByTestId("promotion-instagram"),
      "instagram.com/cafe.lac/"
    );

    // The account as the app left it once open (this device registered with it).
    await waitFor(() => expect(getAccountSettings()?.devices).not.toEqual([]));
    const settings = getAccountSettings();
    const stored = new Map(secureStore.items);
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(await screen.findByText("Email ready")).toBeTruthy();
    expect(
      screen.getByText(
        "Send it from your business's email address, then put your business on BTC Map"
      )
    ).toBeTruthy();
    expect(openURL).toHaveBeenCalledTimes(2);
    expect(openURL.mock.calls[0]![0]).toBe(BTC_MAP_ADD_URL);
    const [mail] = mailsOpened();
    expect(mail!.to).toBe("hello@sattle.me");
    expect(mail!.subject).toBe("[Promotion] Café du Lac");
    expect(mail!.body.split("\r\n")).toEqual([
      "Hello,",
      "",
      "I represent this business and I agree that sattle.me may publish the information below, along with the attached logo or photo, on its social networks (X, LinkedIn, Instagram) and on sattle.me, to announce that it accepts bitcoin.",
      "",
      "Business: Café du Lac",
      "Instagram: @cafe.lac",
      "",
      "If I wish, I attach a logo or a photo of my business.",
      "",
      "This email must be sent from the business's email address."
    ]);
    // The screen stays the form, its button too: no state of a listing.
    expect(screen.getByTestId("promotion-prepare")).toHaveAccessibleName(
      "Prepare my email, and open BTC Map"
    );
    // Nothing written: neither the account's settings nor this device's storage.
    expect(getAccountSettings()).toEqual(settings);
    expect(new Map(secureStore.items)).toEqual(stored);
  });

  it("opens the mail alone when BTC Map is not ticked", async () => {
    await ownerDevice({ businessName: "Café du Lac", domain: { name: "cafe.ch", provenAt: null } });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    await fireEvent.press(screen.getByTestId("promotion-choice-btc-map"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(await screen.findByText("Email ready")).toBeTruthy();
    expect(screen.getByText("Send it from your business's email address to finish")).toBeTruthy();
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(mailsOpened()[0]!.body).toContain("\r\nWebsite: https://cafe.ch\r\n");
  });

  it("opens BTC Map alone when sattle.me is not ticked, and says nothing", async () => {
    await ownerDevice({ businessName: "Café du Lac" });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    await fireEvent.press(screen.getByTestId("promotion-choice-sattle"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(BTC_MAP_ADD_URL);
    expect(screen.queryByText("Email ready")).toBeNull();
  });

  it("says when no mail app opened, and copies the mail's text to send it otherwise", async () => {
    await ownerDevice({ businessName: "Café du Lac" });
    openURL.mockImplementation(async (url: string) => {
      if (url.startsWith("mailto:")) throw new Error("No activity found to handle Intent");
    });
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    await fireEvent.changeText(screen.getByTestId("promotion-x"), "cafedulac");

    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    expect(await screen.findByText("No email app opened")).toBeTruthy();
    expect(screen.getByText("Copy the email's text and send it to hello@sattle.me")).toBeTruthy();
    // BTC Map opened all the same.
    expect(openURL).toHaveBeenCalledWith(BTC_MAP_ADD_URL);

    await fireEvent.press(screen.getByTestId("promotion-copy"));
    expect(await screen.findByText("Email's text copied")).toBeTruthy();
    expect(mockCopy).toHaveBeenCalledTimes(1);
    const text = mockCopy.mock.calls[0]![0];
    expect(text).toMatch(
      /^To: hello@sattle\.me\nSubject: \[Promotion\] Café du Lac\n\nHello,\n\nI represent this business/
    );
    expect(text).toContain("\nX: @cafedulac\n");

    mockCopy.mockImplementation(async () => false);
    await fireEvent.press(screen.getByTestId("promotion-copy"));
    expect(await screen.findByText("Email's text not copied")).toBeTruthy();
  });

  it("opens one mail and one map for two taps in a row", async () => {
    await ownerDevice({ businessName: "Café du Lac" });
    let resolve = () => undefined as void;
    openURL.mockImplementation((url: string) =>
      url.startsWith("mailto:") ? new Promise<void>((done) => (resolve = done)) : Promise.resolve()
    );
    await open("/settings/promotion");
    await screen.findByTestId("promotion-block");
    await fireEvent.changeText(screen.getByTestId("promotion-x"), "cafedulac");
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    await fireEvent.press(screen.getByTestId("promotion-prepare"));
    await act(async () => resolve());
    expect(openURL).toHaveBeenCalledTimes(2);
    expect(mailsOpened()).toHaveLength(1);
  });

  it("shows the actions under the form on a computer, the copy beside the mail's", async () => {
    mockDesktop.mockReturnValue(true);
    await ownerDevice({ businessName: "Café du Lac", domain: { name: "cafe.ch", provenAt: null } });
    await open("/settings");
    await fireEvent.press(await screen.findByTestId("settings-tab-promotion"));
    const panel = await screen.findByTestId("settings-panel-promotion");
    expect(within(panel).getByTestId("promotion-prepare")).toHaveAccessibleName(
      "Prepare my email, and open BTC Map"
    );
    await fireEvent.press(within(panel).getByTestId("promotion-copy"));
    expect(await screen.findByText("Email's text copied")).toBeTruthy();
    await fireEvent.press(within(panel).getByTestId("promotion-prepare"));
    expect(openURL).toHaveBeenCalledWith(BTC_MAP_ADD_URL);
    expect(mailsOpened()).toHaveLength(1);
  });
});
