import i18n, { resources } from "@/i18n";

import * as Clipboard from "expo-clipboard";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { AppState, Linking, PermissionsAndroid, Platform, type AppStateStatus } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import PosLayout from "@/app/(app)/pos/_layout";
import SettingsBankCard from "@/app/(app)/settings/bank-card/index";
import SettingsBankCardKey from "@/app/(app)/settings/bank-card/key";
import SettingsBankCardLocation from "@/app/(app)/settings/bank-card/location";
import SettingsCharging from "@/app/(app)/settings/charging";
import SettingsLayout from "@/app/(app)/settings/_layout";
import SettingsIndex from "@/app/(app)/settings/index";
import LaunchScreen from "@/app/index";
import { STRIPE_API_KEYS_URL, STRIPE_KEY_CREATION_URL } from "@/config/tap-to-pay";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import { linkBankCard } from "@/features/settings/account-settings";
import { loadDeviceBankCardLink } from "@/features/tap-to-pay/device-link";
import { resetPayRequests } from "@/features/terminal/invoice";
import { getTerminalProfile, resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatPercent } from "@/lib/locale/format";
import { readerState } from "@/lib/tap-to-pay/terminal";
import { type SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount } from "../../jest/account";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as NfcFake from "../../jest/nfc-manager";
import type * as RelaysFake from "../../jest/nostr-relays";
import { addStripeAccount, revokeStripeKey, stripeCalls } from "../../jest/stripe-api";
import {
  connects,
  dropReader,
  installConfiguration,
  installStripeTerminal,
  reader as stripeReader,
  releaseConnect,
  uninstallStripeTerminal
} from "../../jest/stripe-terminal";
import { fakeStripeKey } from "../../jest/stripe-keys";

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));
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
jest.mock("expo-clipboard", () => ({
  setStringAsync: jest.fn(async () => true),
  getStringAsync: jest.fn(async () => "")
}));
/** The build's `extra` (app.config.ts): whether the iPhone app may take bank cards. */
let mockExtra: Record<string, unknown> = {};
jest.mock("expo-constants", () => ({
  __esModule: true,
  // Read at each call: the factory runs before this file's constants are set.
  default: {
    expoConfig: {
      get extra() {
        return mockExtra;
      }
    }
  }
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": PosLayout,
  "(app)/pos/index": AmountScreen,
  "(app)/settings/_layout": SettingsLayout,
  "(app)/settings/index": SettingsIndex,
  "(app)/settings/charging": SettingsCharging,
  "(app)/settings/bank-card/index": SettingsBankCard,
  "(app)/settings/bank-card/key": SettingsBankCardKey,
  "(app)/settings/bank-card/location": SettingsBankCardLocation
};

const LIVE_KEY = fakeStripeKey("rk", "live", "51QbXaaaaaaaaaaaaaaaaaaaa7Qx2");
const NEW_KEY = fakeStripeKey("rk", "live", "51QbXbbbbbbbbbbbbbbbbbbbb9Zt1");
const TEST_KEY = fakeStripeKey("rk", "test", "51QbXcccccccccccccccccccc9Lm4");

/** A text of the app, in the tests' language (keys checked by the type of `i18n.t`). */
const t = (key: string, options?: Record<string, unknown>): string =>
  (i18n.t as unknown as (key: string, options?: Record<string, unknown>) => string)(key, options);

/**
 * The owner's device, unlocked: its account open (done), with no Stripe link (the settings of the
 * device's account stay from one test to the next), its point of sale prepared.
 */
async function ownerDevice(patch: Parameters<typeof openTestAccount>[0] = {}) {
  await openTestAccount({ usage: "merchant", signUp: "done", bankCard: null, ...patch });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

async function open(initialUrl: string) {
  return renderRouter(routes, { initialUrl });
}

async function pasteKey(key: string) {
  jest.mocked(Clipboard.getStringAsync).mockResolvedValueOnce(` ${key}\n`);
  await fireEvent.press(await screen.findByTestId("bank-card-key-paste"));
  await waitFor(() => expect(screen.getByTestId("bank-card-key-field").props.value).toBe(key));
}

/** The owner's live key linked, at the bakery's location. */
async function linkLiveKey() {
  addStripeAccount({ key: LIVE_KEY, locations: [{ id: "tml_Lac", name: "Boulangerie du Lac" }] });
  await act(() =>
    linkBankCard({
      key: LIVE_KEY,
      locationId: "tml_Lac",
      locationName: "Boulangerie du Lac",
      country: "CH"
    })
  );
}

/** The app's AppState listeners: the tests say when it comes back to the foreground. */
const appStateListeners = new Set<(state: AppStateStatus) => void>();
async function appState(next: AppStateStatus) {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(next);
  });
}

const { OS, Version } = Platform;
let permission: "granted" | "denied" | "never_ask_again" = "granted";

jest.setTimeout(30_000);

beforeEach(() => {
  appStateListeners.clear();
  jest.spyOn(AppState, "addEventListener").mockImplementation((type, listener) => {
    if (type !== "change") return { remove: () => undefined };
    const changed = listener as (state: AppStateStatus) => void;
    appStateListeners.add(changed);
    return { remove: () => appStateListeners.delete(changed) };
  });
  resetPayRequests();
  closeAccount();
  relays.resetRelays();
  secureStore.resetSecureStore();
  resetTerminalProfileCache();
  mockExtra = {};
  nfc.resetNfcManager();
  Platform.OS = "android";
  Object.defineProperty(Platform, "Version", { value: 34, configurable: true });
  Object.defineProperty(Platform, "isPad", { value: false, configurable: true });
  installStripeTerminal();
  permission = "granted";
  jest.spyOn(PermissionsAndroid, "check").mockImplementation(async () => permission === "granted");
  jest
    .spyOn(PermissionsAndroid, "request")
    .mockImplementation(async () =>
      permission === "never_ask_again" ? "never_ask_again" : "granted"
    );
  jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  Platform.OS = OS;
  Object.defineProperty(Platform, "Version", { value: Version, configurable: true });
});

describe("Settings › Payments › Bank card, the owner's", () => {
  it("links Stripe: the key pasted and checked, a location chosen, then ready on this phone", async () => {
    await ownerDevice();
    addStripeAccount({
      key: LIVE_KEY,
      country: "CH",
      locations: [
        { id: "tml_Lac", name: "Boulangerie du Lac" },
        { id: "tml_Vevey", name: "Marché de Vevey", city: "Vevey" }
      ]
    });
    const router = await open("/settings/charging");
    const row = await screen.findByTestId("bank-card-row");
    expect(row).toHaveTextContent(t("bankCard.settings.rowNotLinked"), { exact: false });
    await fireEvent.press(row);
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card"));
    // Compatible and contactless on: 2 of 5.
    expect(await screen.findByTestId("bank-card-summary-notReady")).toHaveTextContent(
      t("bankCard.settings.pill.notReady", { done: 2, total: 5 }),
      { exact: false }
    );
    expect(screen.getByTestId("bank-card-location").props.accessibilityState).toMatchObject({
      disabled: true
    });
    // Android's version proven, the phone itself checked by Stripe once linked: never "compatible".
    expect(screen.getByTestId("bank-card-compatible")).toHaveTextContent(
      t("bankCard.settings.systemVersion", { system: "Android" }),
      { exact: false }
    );
    expect(screen.getByTestId("bank-card-compatible")).toHaveTextContent(
      // No release number in Jest's Platform.constants.
      t("bankCard.settings.compatibleCaptionNotLinked", { system: "Android", version: "" }),
      { exact: false }
    );
    // Nothing of Stripe without a link.
    expect(stripeCalls).toEqual([]);

    await fireEvent.press(screen.getByTestId("bank-card-link"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card/key"));
    await fireEvent.press(await screen.findByTestId("bank-card-open-stripe"));
    expect(Linking.openURL).toHaveBeenCalledWith(STRIPE_KEY_CREATION_URL);

    // A secret key: refused before Stripe is asked.
    await fireEvent.changeText(
      screen.getByTestId("bank-card-key-field"),
      fakeStripeKey("sk", "live", "51QbXaaaaaaaaaaaaaaaaaaaa7Qx2")
    );
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    expect(await screen.findByText(t("bankCard.settings.keyStep.secret"))).toBeTruthy();
    expect(stripeCalls).toEqual([]);

    await pasteKey(LIVE_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card/location"));
    // The first location chosen, the other one offered.
    expect(
      (await screen.findByTestId("bank-card-location-tml_Lac")).props.accessibilityState
    ).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByTestId("bank-card-location-tml_Vevey"));
    await fireEvent.press(screen.getByTestId("bank-card-location-continue"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card"));
    expect(getAccountSettings()?.bankCard).toEqual({
      key: LIVE_KEY,
      locationId: "tml_Vevey",
      locationName: "Marché de Vevey",
      country: "CH",
      team: true
    });
    // The key's two permissions checked: the locations read, a connection token for the location.
    expect(stripeCalls.map(({ method, path }) => `${method} ${path}`)).toEqual(
      expect.arrayContaining(["GET /v1/terminal/locations", "POST /v1/terminal/connection_tokens"])
    );
    // This device's copy, and its reader prepared at the location.
    const profile = await getTerminalProfile();
    await waitFor(async () =>
      expect(await loadDeviceBankCardLink(profile!)).toMatchObject({ locationId: "tml_Vevey" })
    );
    await waitFor(() => expect(readerState().status).toBe("ready"));
    expect(connects.at(-1)).toMatchObject({ locationId: "tml_Vevey", simulated: false });
    expect(await screen.findByTestId("bank-card-summary-ready")).toBeTruthy();
    expect(screen.getByTestId("bank-card-key")).toHaveTextContent("rk_live_…7Qx2", {
      exact: false
    });
    expect(screen.getByTestId("bank-card-team-switch").props.accessibilityState).toMatchObject({
      checked: true
    });
  });

  it("says why Stripe refused the key: unknown, a permission missing, no network", async () => {
    await ownerDevice();
    addStripeAccount({
      key: LIVE_KEY,
      permissions: ["rak_terminal_connection_token_write"]
    });
    await open("/settings/bank-card/key");
    await pasteKey(LIVE_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    expect(
      await screen.findByText(
        t("bankCard.settings.keyStep.permission", { permission: "rak_terminal_location_write" })
      )
    ).toBeTruthy();

    revokeStripeKey(LIVE_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    expect(await screen.findByText(t("bankCard.settings.keyStep.unknownKey"))).toBeTruthy();
    expect(getAccountSettings()?.bankCard).toBeNull();
  });

  it("creates the location with the business's name and address, none in Stripe yet", async () => {
    await ownerDevice({
      businessAddress: {
        street: "Rue du Lac 12",
        postalCode: "1006",
        city: "Lausanne",
        country: "CH"
      }
    });
    addStripeAccount({ key: LIVE_KEY });
    const router = await open("/settings/bank-card/key");
    await pasteKey(LIVE_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    expect(await screen.findByTestId("bank-card-locations-none")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("bank-card-location-create"));
    const creation = () =>
      stripeCalls.find(
        ({ method, path }) => method === "POST" && path === "/v1/terminal/locations"
      );
    await waitFor(() => expect(creation()).toBeTruthy());
    expect(creation()?.body).toMatchObject({
      display_name: getAccountSettings()!.businessName,
      "address[line1]": "Rue du Lac 12",
      "address[postal_code]": "1006",
      "address[city]": "Lausanne",
      "address[country]": "CH"
    });
    await fireEvent.press(await screen.findByTestId("bank-card-location-continue"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card"));
    expect(getAccountSettings()?.bankCard).toMatchObject({ country: "CH", team: true });
  });

  it("offers no creation without the business's address", async () => {
    await ownerDevice({ businessAddress: null });
    addStripeAccount({ key: LIVE_KEY });
    await open("/settings/bank-card/key");
    await pasteKey(LIVE_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    const create = await screen.findByTestId("bank-card-location-create");
    expect(create).toHaveTextContent(t("bankCard.settings.locationStep.createNeedsAddress"), {
      exact: false
    });
    await fireEvent.press(create);
    expect(stripeCalls.filter(({ method }) => method === "POST")).toEqual([]);
    expect(getAccountSettings()?.bankCard).toBeNull();
    expect(
      screen.getByTestId("bank-card-location-continue").props.accessibilityState
    ).toMatchObject({ disabled: true });
  });

  it.each([
    ["production", true],
    ["staging", false]
  ])(
    "shows a test key as such in the %s app (its banner: %s), its reader simulated",
    async (variant, banner) => {
      mockExtra = { appVariant: variant };
      await ownerDevice();
      addStripeAccount({
        key: TEST_KEY,
        locations: [{ id: "tml_Lac", name: "Boulangerie du Lac" }]
      });
      await act(() =>
        linkBankCard({
          key: TEST_KEY,
          locationId: "tml_Lac",
          locationName: "Boulangerie du Lac",
          country: "CH"
        })
      );
      await open("/settings/bank-card");
      expect(await screen.findByTestId("bank-card-summary-test")).toBeTruthy();
      expect(screen.queryByTestId("bank-card-test") !== null).toBe(banner);
      await waitFor(() => expect(connects.at(-1)).toMatchObject({ simulated: true }));
    }
  );

  it("asks for the position Stripe requires, and sends to the system's settings once refused for good", async () => {
    await ownerDevice();
    addStripeAccount({ key: LIVE_KEY, locations: [{ id: "tml_Lac", name: "Boulangerie du Lac" }] });
    await act(() =>
      linkBankCard({
        key: LIVE_KEY,
        locationId: "tml_Lac",
        locationName: "Boulangerie du Lac",
        country: "CH"
      })
    );
    permission = "denied";
    await open("/settings/bank-card");
    const position = await screen.findByTestId("bank-card-position");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-position")).toHaveTextContent(
        t("bankCard.settings.positionDenied"),
        { exact: false }
      )
    );
    expect(await screen.findByTestId("bank-card-summary-toFix")).toHaveTextContent(
      t("bankCard.settings.pill.toFix", { count: 1 }),
      { exact: false }
    );
    await fireEvent.press(position);
    await waitFor(() => expect(PermissionsAndroid.request).toHaveBeenCalled());

    permission = "never_ask_again";
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    await fireEvent.press(screen.getByTestId("bank-card-position"));
    await waitFor(() => expect(openSettings).toHaveBeenCalled());
  });

  it("says when contactless is off, and opens its settings", async () => {
    await ownerDevice();
    nfc.turnNfcOff();
    await open("/settings/bank-card");
    const row = await screen.findByTestId("bank-card-nfc");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-nfc")).toHaveTextContent(t("bankCard.settings.nfcOff"), {
        exact: false
      })
    );
    expect(await screen.findByTestId("bank-card-summary-notReady")).toHaveTextContent(
      t("bankCard.settings.pill.notReady", { done: 1, total: 5 }),
      { exact: false }
    );
    await fireEvent.press(row);
    expect(nfc.calls).toContain("goToNfcSetting");
  });

  it("says when the phone's location is off though allowed, opens its settings, then is ready once on", async () => {
    await ownerDevice();
    await linkLiveKey();
    // The position allowed, the phone's location switched off in the system's settings.
    stripeReader.connectError = { code: "LOCATION_SERVICES_DISABLED" };
    await open("/settings/bank-card");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
        t("bankCard.settings.readerLocationOff"),
        { exact: false }
      )
    );
    expect(screen.getByTestId("bank-card-position")).toHaveTextContent(
      t("bankCard.settings.positionGranted"),
      { exact: false }
    );
    expect(await screen.findByTestId("bank-card-summary-toFix")).toHaveTextContent(
      t("bankCard.settings.pill.toFix", { count: 1 }),
      { exact: false }
    );

    // Android's location settings; the app's own where no activity answers them.
    const sendIntent = jest
      .spyOn(Linking, "sendIntent")
      .mockRejectedValueOnce(new Error("Could not launch Intent"));
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    await fireEvent.press(screen.getByTestId("bank-card-reader"));
    await waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
    sendIntent.mockResolvedValue();
    await fireEvent.press(screen.getByTestId("bank-card-reader"));
    await waitFor(() => expect(sendIntent).toHaveBeenCalledTimes(2));
    expect(sendIntent).toHaveBeenLastCalledWith("android.settings.LOCATION_SOURCE_SETTINGS");
    expect(openSettings).toHaveBeenCalledTimes(1);

    // Switched on there: back in the app, the reader is prepared again.
    stripeReader.connectError = null;
    await appState("active");
    expect(await screen.findByTestId("bank-card-summary-ready")).toBeTruthy();
    expect(screen.queryByTestId("bank-card-reader")).toBeNull();
  });

  it("says on an iPhone when Stripe finds the location refused or off, and opens the app's settings", async () => {
    Platform.OS = "ios";
    mockExtra = { tapToPayIos: true };
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connectError = { code: "LOCATION_SERVICES_DISABLED" };
    await open("/settings/bank-card");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
        t("bankCard.settings.readerLocationOffIos"),
        { exact: false }
      )
    );
    // No row of the position on an iPhone: Stripe's SDK asks for it itself.
    expect(screen.queryByTestId("bank-card-position")).toBeNull();
    expect(await screen.findByTestId("bank-card-summary-toFix")).toHaveTextContent(
      t("bankCard.settings.pill.toFix", { count: 1 }),
      { exact: false }
    );
    const openSettings = jest.spyOn(Linking, "openSettings").mockResolvedValue();
    await fireEvent.press(screen.getByTestId("bank-card-reader"));
    await waitFor(() => expect(openSettings).toHaveBeenCalled());
    expect(Linking.sendIntent).not.toHaveBeenCalled();
  });

  it("says why Stripe refuses this phone for good, without a retry, the account's link kept", async () => {
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connectError = { code: "TAP_TO_PAY_DEVICE_TAMPERED" };
    await open("/settings/bank-card");
    const refused = await screen.findByTestId("bank-card-refused");
    expect(refused).toHaveTextContent(t("bankCard.failure.modifiedSystem"), { exact: false });
    // Stripe's requirements, and the other phones not concerned.
    expect(refused).toHaveTextContent(
      t("bankCard.settings.deviceRefusedHint").replace(/<\/?strong>/g, ""),
      { exact: false }
    );
    expect(screen.getByTestId("bank-card-summary-refused")).toHaveTextContent(
      t("bankCard.settings.pill.deviceRefused"),
      { exact: false }
    );
    // The phone is not ticked, and its reader offers no retry.
    expect(screen.queryByTestId("bank-card-compatible-done")).toBeNull();
    const reader = screen.getByTestId("bank-card-reader");
    expect(reader).toHaveTextContent(t("bankCard.settings.readerRefused"), { exact: false });
    expect(reader).not.toHaveTextContent(t("bankCard.settings.readerRetry"), { exact: false });
    // The link is the account's: its team, its key and its disconnection stay.
    expect(screen.getByTestId("bank-card-team")).toBeTruthy();
    expect(screen.getByTestId("bank-card-replace")).toBeTruthy();
    expect(screen.getByTestId("bank-card-disconnect")).toBeTruthy();

    // Back in the foreground, the reader prepared again: the refusal stays until Stripe answers.
    stripeReader.connect = "hold";
    await appState("active");
    await waitFor(() => expect(readerState().status).toBe("preparing"));
    expect(screen.getByTestId("bank-card-refused")).toBeTruthy();
    expect(screen.getByTestId("bank-card-summary-refused")).toBeTruthy();
    // A model without the hardware security Stripe requires: its own reason.
    stripeReader.connectError = { code: "TAP_TO_PAY_UNSUPPORTED_DEVICE" };
    stripeReader.connect = "now";
    await act(async () => releaseConnect());
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-refused")).toHaveTextContent(
        t("bankCard.failure.unsupportedDevice"),
        { exact: false }
      )
    );
  });

  it("keeps the retry of a security update too old, and connects anew once pressed", async () => {
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connectError = {
      code: "STRIPE_API_ERROR",
      apiCode: "terminal_unsupported_android_patch"
    };
    await open("/settings/bank-card");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
        t("bankCard.failure.securityUpdate"),
        { exact: false }
      )
    );
    expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
      t("bankCard.settings.readerRetry"),
      { exact: false }
    );
    expect(screen.queryByTestId("bank-card-refused")).toBeNull();
    expect(screen.getByTestId("bank-card-compatible-done")).toBeTruthy();
    expect(screen.getByTestId("bank-card-summary-toFix")).toBeTruthy();
    const tries = connects.length;
    stripeReader.connectError = null;
    await fireEvent.press(screen.getByTestId("bank-card-reader"));
    await waitFor(() => expect(connects).toHaveLength(tries + 1));
    expect(await screen.findByTestId("bank-card-summary-ready")).toBeTruthy();
  });

  it("says ready only once the reader is: checking while it is prepared, or once dropped", async () => {
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connect = "hold";
    await open("/settings/bank-card");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
        t("bankCard.settings.readerPreparing"),
        { exact: false }
      )
    );
    expect(screen.getByTestId("bank-card-summary-checking")).toHaveTextContent(
      t("bankCard.settings.pill.checking"),
      { exact: false }
    );
    // Tap to Pay on iPhone being configured meanwhile: its progress, as the SDK reports it.
    await act(async () => installConfiguration(0, 0.42));
    expect(screen.getByTestId("bank-card-reader")).toHaveTextContent(
      `${t("bankCard.settings.readerPreparing")} ${formatPercent(42, getDeviceLocale().languageTag)}`,
      { exact: false }
    );
    stripeReader.connect = "now";
    await act(async () => releaseConnect());
    expect(await screen.findByTestId("bank-card-summary-ready")).toBeTruthy();

    // Dropped by the system (the app in the background on iPhone): idle, not ready.
    await act(async () => dropReader());
    expect(readerState().status).toBe("idle");
    expect(await screen.findByTestId("bank-card-summary-checking")).toBeTruthy();
    await appState("active");
    expect(await screen.findByTestId("bank-card-summary-ready")).toBeTruthy();
  });

  it("says ready in Payments' list only once the reader is, linked before", async () => {
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connect = "hold";
    await open("/settings/charging");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-row")).toHaveTextContent(
        t("bankCard.settings.rowLinked", { location: "Boulangerie du Lac" }),
        { exact: false }
      )
    );
    stripeReader.connect = "now";
    await act(async () => releaseConnect());
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-row")).toHaveTextContent(
        t("bankCard.settings.rowReady", { location: "Boulangerie du Lac" }),
        { exact: false }
      )
    );
  });

  it("says in Payments' list when Stripe refuses this phone", async () => {
    await ownerDevice();
    await linkLiveKey();
    stripeReader.connectError = { code: "TAP_TO_PAY_UNSUPPORTED_DEVICE" };
    await open("/settings/charging");
    await waitFor(() =>
      expect(screen.getByTestId("bank-card-row")).toHaveTextContent(
        t("bankCard.settings.rowDeviceRefused"),
        { exact: false }
      )
    );
  });

  it("replaces the key, keeping the location, then reminds to delete the old one", async () => {
    await ownerDevice();
    addStripeAccount({ key: LIVE_KEY, locations: [{ id: "tml_Lac", name: "Boulangerie du Lac" }] });
    const account = addStripeAccount({ key: NEW_KEY });
    account.locations.push({
      id: "tml_Lac",
      display_name: "Boulangerie du Lac",
      address: { line1: "Rue du Lac 1", city: "Lausanne", postal_code: "1000", country: "CH" }
    });
    await act(() =>
      linkBankCard(
        { key: LIVE_KEY, locationId: "tml_Lac", locationName: "Boulangerie du Lac", country: "CH" },
        false
      )
    );
    const router = await open("/settings/bank-card");
    await fireEvent.press(await screen.findByTestId("bank-card-replace"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card/key"));
    await pasteKey(NEW_KEY);
    await fireEvent.press(screen.getByTestId("bank-card-key-verify"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card"));
    expect(getAccountSettings()?.bankCard).toEqual({
      key: NEW_KEY,
      locationId: "tml_Lac",
      locationName: "Boulangerie du Lac",
      country: "CH",
      team: false
    });
    expect(await screen.findByTestId("bank-card-replaced")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("bank-card-old-keys"));
    expect(Linking.openURL).toHaveBeenCalledWith(STRIPE_API_KEYS_URL);
  });

  it("turns the employees' phones off and on, and disconnects Stripe", async () => {
    await ownerDevice();
    addStripeAccount({ key: LIVE_KEY, locations: [{ id: "tml_Lac", name: "Boulangerie du Lac" }] });
    await act(() =>
      linkBankCard({
        key: LIVE_KEY,
        locationId: "tml_Lac",
        locationName: "Boulangerie du Lac",
        country: "CA"
      })
    );
    await open("/settings/bank-card");
    // A Canadian account: Interac's refunds told.
    expect(await screen.findByTestId("bank-card-canada")).toBeTruthy();
    await fireEvent(await screen.findByTestId("bank-card-team-switch"), "valueChange", false);
    await waitFor(() => expect(getAccountSettings()?.bankCard?.team).toBe(false));

    await fireEvent.press(screen.getByTestId("bank-card-disconnect"));
    await fireEvent.press(await screen.findByTestId("bank-card-disconnect-confirm"));
    await waitFor(() => expect(getAccountSettings()?.bankCard).toBeNull());
    expect(await screen.findByTestId("bank-card-summary-notReady")).toBeTruthy();
    const profile = await getTerminalProfile();
    await waitFor(async () => expect(await loadDeviceBankCardLink(profile!)).toBeNull());
  });

  it("says why a build cannot take bank cards: one without Stripe's SDK", async () => {
    await ownerDevice();
    uninstallStripeTerminal();
    const router = await open("/settings/charging");
    const row = await screen.findByTestId("bank-card-row");
    expect(row).toHaveTextContent(t("bankCard.settings.rowUnavailable"), { exact: false });
    await fireEvent.press(row);
    await waitFor(() => expect(router.getPathname()).toBe("/settings/bank-card"));
    expect(await screen.findByTestId("bank-card-summary-unavailable")).toHaveTextContent(
      t("bankCard.settings.unavailable.notInBuild"),
      { exact: false }
    );
    expect(screen.queryByTestId("bank-card-link")).toBeNull();
    // No language keeps a text of the F-Droid build, which had no Stripe SDK.
    for (const [language, { translation }] of Object.entries(resources)) {
      expect({ language, fdroid: /"fdroid\w*":/i.test(JSON.stringify(translation)) }).toEqual({
        language,
        fdroid: false
      });
    }
  });

  it("has no row on an iPad", async () => {
    Platform.OS = "ios";
    Object.defineProperty(Platform, "isPad", { value: true, configurable: true });
    await ownerDevice();
    await open("/settings/charging");
    expect(await screen.findByTestId("onchain-row")).toBeTruthy();
    expect(screen.queryByTestId("bank-card-row")).toBeNull();
  });
});
