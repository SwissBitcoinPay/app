import "@/i18n";

import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { AppState, Linking, PermissionsAndroid, Platform, type AppStateStatus } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import PosLayout from "@/app/(app)/pos/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import SettingsLayout from "@/app/(app)/settings/_layout";
import SettingsIndex from "@/app/(app)/settings/index";
import SettingsPrintingBluetooth from "@/app/(app)/settings/printing/bluetooth";
import SettingsPrinting from "@/app/(app)/settings/printing/index";
import SettingsPrintingNetwork from "@/app/(app)/settings/printing/network";
import LaunchScreen from "@/app/index";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import {
  PRINTER_KEY,
  parsePrinterSetting,
  serializePrinterSetting,
  type PrinterSetting
} from "@/features/receipt/printer-format";
import { resetDeviceRelays } from "@/features/relays/device-relays";
import { joinTeam, previewInvite, resetMembershipCache } from "@/features/team/member";
import { inviteEmployee } from "@/features/team/owner";
import { resetPayRequests } from "@/features/terminal/invoice";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { inviteLinkOf } from "@/lib/team/invite";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openCardHolderAccount, openTestAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as PrintFake from "../../jest/expo-print";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";
import {
  installReceiptPrinter,
  printerState,
  receiptPrints,
  textsOf
} from "../../jest/receipt-printer";

/*
 * "Printing" of "Settings" (src/features/receipt/PrintingSettings.tsx): this device's receipt
 * printer, its test, and the Bluetooth and network printers.
 */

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
const { files } = jest.requireMock<typeof PrintFake>("expo-print");

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": PosLayout,
  "(app)/pos/index": AmountScreen,
  "(app)/settings/_layout": SettingsLayout,
  "(app)/settings/index": SettingsIndex,
  "(app)/settings/printing/index": SettingsPrinting,
  "(app)/settings/printing/bluetooth": SettingsPrintingBluetooth,
  "(app)/settings/printing/network": SettingsPrintingNetwork
};

const PRINTER = { address: "00:11:22:AA:BB:CC", name: "MTP-II" };
const { OS, Version } = Platform;
type AppListener = (state: AppStateStatus) => void;

/** The owner's device, unlocked. */
async function ownerDevice() {
  await openTestAccount({ usage: "merchant", signUp: "done" });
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

async function open(initialUrl = "/settings/printing") {
  const router = await renderRouter(routes, { initialUrl });
  return { router };
}

const store = (setting: PrinterSetting) =>
  secureStore.items.set(PRINTER_KEY, serializePrinterSetting(setting));
const stored = () => parsePrinterSetting(secureStore.items.get(PRINTER_KEY) ?? null);
const nameShown = () => screen.findByTestId("printer-name");

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  resetPayRequests();
  mockDesktop.mockReturnValue(false);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  Platform.OS = "android";
  Object.defineProperty(Platform, "Version", { value: 34, configurable: true });
  jest.spyOn(PermissionsAndroid, "check").mockResolvedValue(true);
  jest.spyOn(PermissionsAndroid, "request").mockResolvedValue("granted");
  jest.spyOn(Linking, "sendIntent").mockResolvedValue(undefined);
});

afterEach(() => {
  Platform.OS = OS;
  Object.defineProperty(Platform, "Version", { value: Version, configurable: true });
  jest.restoreAllMocks();
});

describe("who chooses the printer", () => {
  it("is the merchant, from Settings", async () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    await ownerDevice();
    const { router } = await open("/settings");
    const row = await screen.findByTestId("settings-card-printing");
    await waitFor(() => expect(row).toHaveTextContent("Built-in printer", { exact: false }));
    await fireEvent.press(row);
    expect(router.getPathname()).toBe("/settings/printing");
    expect(await nameShown()).toHaveTextContent("Built-in printer");
  });

  it("is an employee on its own device", async () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    await employeeDevice();
    await open();
    expect(await nameShown()).toHaveTextContent("Built-in printer");
    await fireEvent.press(screen.getByTestId("printer-test"));
    await waitFor(() => expect(receiptPrints).toHaveLength(1));
    const [print] = receiptPrints;
    expect(textsOf(print.to === "builtIn" ? print.rows : [])).toEqual(
      expect.arrayContaining(["Taken by Alice", "Test receipt"])
    );
  });

  it("is never a card holder", async () => {
    await cardHolderDevice();
    const { router } = await open("/settings");
    expect(await screen.findByTestId("settings-card-display")).toBeTruthy();
    expect(screen.queryByTestId("settings-card-printing")).toBeNull();
    expect(router.getPathname()).toBe("/settings");
  });
});

describe("a terminal's own printer", () => {
  it("is ready without any choice: its paper, its test, its automatic printing", async () => {
    installReceiptPrinter({ builtIn: "sunmi", dots: 384 });
    await ownerDevice();
    await open();
    expect(await screen.findByText("Ready")).toBeTruthy();
    expect(screen.getByTestId("printer-caption")).toHaveTextContent("Sunmi · 58 mm paper");
    expect(stored()).toBeNull();

    await fireEvent(screen.getByTestId("printer-auto"), "valueChange", true);
    await waitFor(() => expect(stored()).toEqual({ printer: { kind: "builtIn" }, auto: true }));

    await fireEvent.press(screen.getByTestId("printer-test"));
    expect(await screen.findByText("Test receipt printed")).toBeTruthy();
    expect(receiptPrints).toHaveLength(1);
  });

  it("tells why it does not print, and tries again", async () => {
    installReceiptPrinter({ builtIn: "nyx", failure: "paper" });
    await ownerDevice();
    await open();
    expect(await screen.findByTestId("printer-failure")).toHaveTextContent("Out of paper", {
      exact: false
    });
    expect(screen.getByTestId("printer-caption")).toHaveTextContent("Bitcoinize");
    // No sale here: nothing is said of one.
    expect(screen.getByTestId("printer-failure")).not.toHaveTextContent("The sale is paid", {
      exact: false
    });
    printerState.failure = null;
    await fireEvent.press(screen.getByTestId("printer-retry"));
    await waitFor(() => expect(screen.queryByTestId("printer-failure")).toBeNull());
    expect(receiptPrints).toHaveLength(1);
  });

  it("can be turned off", async () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    await ownerDevice();
    await open();
    await fireEvent.press(await screen.findByTestId("printer-use-none"));
    await waitFor(() => expect(stored()).toEqual({ printer: { kind: "none" }, auto: false }));
    expect(await nameShown()).toHaveTextContent("No printer");
    expect(screen.queryByTestId("printer-test")).toBeNull();
    // Its way back.
    expect(screen.getByTestId("printer-use-builtIn")).toBeTruthy();
  });
});

describe("without the printing module (iPhone, computer, an older app)", () => {
  it("offers the system's printing alone, which never prints by itself", async () => {
    Platform.OS = "ios";
    await ownerDevice();
    await open();
    expect(await nameShown()).toHaveTextContent("No printer");
    expect(screen.queryByTestId("printer-use-bluetooth")).toBeNull();
    expect(screen.queryByTestId("printer-use-network")).toBeNull();
    await fireEvent.press(screen.getByTestId("printer-use-system"));
    await waitFor(() =>
      expect(stored()).toEqual({ printer: { kind: "system", paper: 80 }, auto: false })
    );
    expect(await screen.findByTestId("printer-test")).toBeTruthy();
    expect(screen.queryByTestId("printer-auto")).toBeNull();
    await fireEvent.press(screen.getByTestId("printer-test"));
    await waitFor(() => expect(files).toHaveLength(1));
    expect(files[0].html).toContain("Test receipt");
    // What came of the dialog is not known: nothing says it printed.
    expect(screen.queryByText("Test receipt printed")).toBeNull();
  });

  it("leads a link to a printer's page back to Printing", async () => {
    await ownerDevice();
    const { router } = await open("/settings/printing/network");
    await waitFor(() => expect(router.getPathname()).toBe("/settings/printing"));
  });
});

describe("a Bluetooth printer", () => {
  it("is one of the paired devices, with its paper", async () => {
    installReceiptPrinter({ bonded: [PRINTER, { address: "AA:AA:AA:AA:AA:AA", name: "Buds" }] });
    await ownerDevice();
    const { router } = await open();
    await fireEvent.press(await screen.findByTestId("printer-use-bluetooth"));
    expect(router.getPathname()).toBe("/settings/printing/bluetooth");
    const device = await screen.findByTestId(`printer-device-${PRINTER.address}`);
    expect(screen.getByTestId("printer-save")).toBeDisabled();
    await fireEvent.press(device);
    await fireEvent.press(screen.getByText("58 mm"));
    await fireEvent.press(screen.getByTestId("printer-save"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/printing"));
    expect(stored()).toEqual({
      printer: { kind: "bluetooth", ...PRINTER, paper: 58 },
      auto: false
    });
    expect(await nameShown()).toHaveTextContent("MTP-II");
  });

  it("asks for the devices around, and leads to Android's settings once refused", async () => {
    installReceiptPrinter({ bonded: [PRINTER] });
    jest.mocked(PermissionsAndroid.check).mockResolvedValue(false);
    jest.mocked(PermissionsAndroid.request).mockResolvedValue("never_ask_again");
    await ownerDevice();
    await open("/settings/printing/bluetooth");
    expect(await screen.findByTestId("printer-bluetooth-denied")).toBeTruthy();
    expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
    expect(PermissionsAndroid.request).toHaveBeenCalledWith("android.permission.BLUETOOTH_CONNECT");
    expect(screen.queryByTestId("printer-save")).toBeNull();
  });

  it("says Bluetooth is off, and reads the devices once back from Android's settings", async () => {
    const listeners = jest.spyOn(AppState, "addEventListener");
    installReceiptPrinter({ bonded: [PRINTER], failure: "bluetoothOff" });
    await ownerDevice();
    await open("/settings/printing/bluetooth");
    expect(await screen.findByTestId("printer-bluetooth-off")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("printer-settings"));
    expect(Linking.sendIntent).toHaveBeenCalledWith("android.settings.BLUETOOTH_SETTINGS");
    printerState.failure = null;
    const back = listeners.mock.calls.filter(([type]) => type === "change");
    await act(async () => back.forEach(([, listener]) => (listener as AppListener)("active")));
    expect(await screen.findByTestId(`printer-device-${PRINTER.address}`)).toBeTruthy();
  });

  it("says how to pair one when no device is", async () => {
    installReceiptPrinter();
    await ownerDevice();
    await open("/settings/printing/bluetooth");
    expect(await screen.findByTestId("printer-no-device")).toHaveTextContent("No paired device", {
      exact: false
    });
  });
});

describe("a network printer", () => {
  it("is saved once its address and its port are ones", async () => {
    installReceiptPrinter();
    store({ printer: null, auto: true });
    await ownerDevice();
    const { router } = await open("/settings/printing");
    await fireEvent.press(await screen.findByTestId("printer-use-network"));
    await fireEvent.changeText(await screen.findByTestId("printer-host"), "192.168.1");
    await fireEvent.changeText(screen.getByTestId("printer-port"), "0");
    await fireEvent.press(screen.getByTestId("printer-save"));
    expect(await screen.findByText("Invalid address")).toBeTruthy();
    expect(screen.getByText("Invalid port")).toBeTruthy();
    expect(stored()?.printer).toBeNull();

    await fireEvent.changeText(screen.getByTestId("printer-host"), "192.168.1.50");
    await fireEvent.changeText(screen.getByTestId("printer-port"), "9100");
    expect(screen.queryByText("Invalid address")).toBeNull();
    await fireEvent.press(screen.getByTestId("printer-save"));
    await waitFor(() => expect(router.getPathname()).toBe("/settings/printing"));
    // "Automatic printing" stays as it was.
    expect(stored()).toEqual({
      printer: { kind: "network", host: "192.168.1.50", port: 9100, paper: 80 },
      auto: true
    });
    expect(await screen.findByTestId("printer-address")).toHaveTextContent("192.168.1.50", {
      exact: false
    });
  });

  it("is edited in a dialog on a computer's layout", async () => {
    mockDesktop.mockReturnValue(true);
    installReceiptPrinter();
    await ownerDevice();
    await open("/settings?tab=printing");
    await fireEvent.press(await screen.findByTestId("printer-use-network"));
    await fireEvent.changeText(await screen.findByTestId("printer-host"), "tm-t20.local");
    await fireEvent.press(screen.getByTestId("printer-save"));
    await waitFor(() =>
      expect(stored()?.printer).toEqual({
        kind: "network",
        host: "tm-t20.local",
        port: 9100,
        paper: 80
      })
    );
    expect(await screen.findByTestId("printer-address")).toBeTruthy();
  });

  it("is kept as it was, and says so, when the choice is not saved", async () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    await ownerDevice();
    await open();
    await screen.findByText("Ready");
    secureStore.setItemAsync.mockRejectedValueOnce(new Error("Keychain unavailable"));
    await fireEvent.press(screen.getByTestId("printer-use-none"));
    expect(
      await screen.findByText("This choice could not be saved on this device. Try again")
    ).toBeTruthy();
    expect(await nameShown()).toHaveTextContent("Built-in printer");
  });
});
