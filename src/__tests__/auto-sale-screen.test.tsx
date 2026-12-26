import "@/i18n";

import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import AppLayout from "@/app/(app)/_layout";
import SettingsBank from "@/app/(app)/settings/bank";
import SettingsLayout from "@/app/(app)/settings/_layout";
import SettingsPayouts from "@/app/(app)/settings/payouts";
import SettingsSplit from "@/app/(app)/settings/split";
import LaunchScreen from "@/app/index";
import { closeAccount, getAccountBackupKey, getAccountSettings } from "@/features/account/session";
import * as autoSale from "@/features/sell/auto-sale";
import { readPendingSplit } from "@/features/sell/split-release";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { PasskeyError } from "@/lib/breez/errors";
import { signInWithPasskey } from "@/lib/breez/passkey";
import type { SettingsPatch } from "@/lib/settings/merchant";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openMerchantAccount, testSeed } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The automatic sale's question over the owner's screens and its row in the settings
 * (src/features/sell/AutoSale.tsx), and the split that goes to 100 % bitcoin while a share waits for
 * its sale (src/features/settings/PayoutScreens.tsx). The sale itself: auto-sale.test.ts.
 */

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
  useRate: () => ({ rate: 100000, loading: false, current: () => 100000 })
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../features/sell/split-release", () => ({
  ...jest.requireActual("../features/sell/split-release"),
  readPendingSplit: jest.fn()
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const signIn = jest.mocked(signInWithPasskey);
const pending = jest.mocked(readPendingSplit);
const SLOW = { timeout: 5000 };

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/index": () => null,
  "(app)/settings/_layout": SettingsLayout,
  "(app)/settings/index": () => null,
  "(app)/settings/split": SettingsSplit,
  "(app)/settings/bank": SettingsBank,
  "(app)/settings/payouts": SettingsPayouts
};

/** The owner's device, unlocked, 60 % in bitcoin and 40 % in francs. */
async function open(initialUrl: string, settings: SettingsPatch = {}) {
  await openMerchantAccount({
    payoutCurrency: "CHF",
    bitcoinPercent: 60,
    payoutAccountId: "account-1",
    ...settings
  });
  await saveTerminalProfile({
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: "Example Studio",
    currency: "CHF"
  });
  resetTerminalProfileCache();
  return renderRouter(routes, { initialUrl });
}

const press = async (testID: string) =>
  fireEvent.press(await screen.findByTestId(testID, {}, SLOW));
const mode = () => getAccountSettings()?.saleMode;

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  autoSale.resetAutoSale();
  pending.mockReset().mockResolvedValue({ dueSats: 0n, feeSats: 0n, release: null });
  signIn.mockReset().mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  closeAccount();
  jest.restoreAllMocks();
});

describe("the question of the automatic sale", () => {
  it("shows once asked, stays when the passkey is dismissed, and turns the sale on", async () => {
    jest.spyOn(autoSale, "isAutoSaleAsked").mockReturnValue(true);
    await open("/settings", { saleMode: "unset" });
    expect(await screen.findByTestId("auto-sale", {}, SLOW)).toHaveTextContent(
      /Your split sets 40% in CHF/
    );
    signIn.mockRejectedValueOnce(new PasskeyError("cancelled", "Dismissed"));
    await press("auto-sale-on");
    await waitFor(() => expect(screen.getByTestId("auto-sale-on")).toBeEnabled());
    expect(mode()).toBe("unset");
    await press("auto-sale-on");
    await waitFor(() => expect(mode()).toBe("auto"), SLOW);
    await waitFor(() => expect(screen.queryByTestId("auto-sale")).toBeNull(), SLOW);
  });

  it("keeps each sale confirmed, without the passkey", async () => {
    jest.spyOn(autoSale, "isAutoSaleAsked").mockReturnValue(true);
    await open("/settings", { saleMode: "unset" });
    await press("auto-sale-manual");
    await waitFor(() => expect(mode()).toBe("manual"), SLOW);
    expect(signIn).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId("auto-sale")).toBeNull(), SLOW);
  });

  it("changes nothing once closed", async () => {
    jest.spyOn(autoSale, "isAutoSaleAsked").mockReturnValue(true);
    const closed = jest.spyOn(autoSale, "closeAutoSaleQuestion");
    await open("/settings", { saleMode: "unset" });
    await screen.findByTestId("auto-sale", {}, SLOW);
    await fireEvent.press(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(screen.queryByTestId("auto-sale")).toBeNull(), SLOW);
    expect(closed).toHaveBeenCalled();
    expect(mode()).toBe("unset");
  });
});

it("tells each sale made, wherever the owner is", async () => {
  let tell!: (event: autoSale.AutoSaleResult) => void;
  jest.spyOn(autoSale, "subscribeAutoSale").mockImplementation((listener) => {
    tell = listener;
    return () => undefined;
  });
  await open("/settings", { saleMode: "auto" });
  await act(async () =>
    tell({ kind: "sold", sats: 20_000n, amount: { units: 1664n, scale: 2 }, currency: "CHF" })
  );
  expect(await screen.findByText(/^20.000 sats sold for .*16[.,]64/, {}, SLOW)).toBeTruthy();
});

describe("the automatic sale in the settings", () => {
  it("is turned off once confirmed, then on again with the passkey", async () => {
    await open("/settings/payouts", { saleMode: "auto" });
    const row = await screen.findByTestId("auto-sale-row", {}, SLOW);
    expect(row).toHaveTextContent(/Automatic sale.*On/);
    await fireEvent.press(row);
    await press("auto-sale-off-confirm");
    await waitFor(() => expect(mode()).toBe("manual"), SLOW);
    expect(signIn).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByTestId("auto-sale-row")).toHaveTextContent(/Off/));

    await press("auto-sale-row");
    await press("auto-sale-on");
    await waitFor(() => expect(mode()).toBe("auto"), SLOW);
    expect(signIn).toHaveBeenCalledTimes(1);
  });

  it("is not there at 100 % bitcoin: nothing is sold", async () => {
    await open("/settings/payouts", { bitcoinPercent: 100, payoutAccountId: null });
    await waitFor(() => expect(screen.getAllByRole("button").length).toBeGreaterThan(0));
    expect(screen.queryByTestId("auto-sale-row")).toBeNull();
  });
});

describe("the split at 100 % bitcoin", () => {
  const release = { since: 1_790_000_000, through: 1_790_003_600, at: 1_790_003_600 };

  /** "Split" with its slider at 100 % bitcoin, "Save" pressed. */
  async function saveAllBitcoin() {
    await open("/settings/split", { saleMode: "auto" });
    await fireEvent(await screen.findByTestId("split-slider", {}, SLOW), "accessibilityAction", {
      nativeEvent: { actionName: "increment" }
    });
    for (let step = 0; step < 100 && screen.queryByTestId("split-continue"); step += 1) {
      if (/100/.test(screen.getByTestId("split-slider").props.accessibilityValue?.text ?? ""))
        break;
      await fireEvent(screen.getByTestId("split-slider"), "accessibilityAction", {
        nativeEvent: { actionName: "increment" }
      });
    }
    await press("split-continue");
  }

  it("asks about the share that waits, and keeps it in bitcoin in the same change", async () => {
    pending.mockResolvedValue({ dueSats: 12_750n, feeSats: 128n, release });
    await saveAllBitcoin();
    expect(await screen.findByTestId("keep-in-bitcoin", {}, SLOW)).toHaveTextContent(
      /12[.,]75 are waiting to be sold.*sattle\.me fee: .*128 sats/
    );
    // "Cancel": nothing changes.
    await fireEvent.press(screen.getByText("Cancel"));
    await waitFor(() => expect(screen.queryByTestId("keep-in-bitcoin")).toBeNull(), SLOW);
    expect(getAccountSettings()).toMatchObject({ bitcoinPercent: 60 });

    await press("split-continue");
    await press("keep-in-bitcoin-confirm");
    await waitFor(() => expect(getAccountSettings()?.bitcoinPercent).toBe(100), SLOW);
    expect(getAccountSettings()?.splitReleases).toContainEqual(release);
  });

  it("saves at once when nothing waits, or when it could not be read", async () => {
    pending.mockResolvedValue(null);
    await saveAllBitcoin();
    await waitFor(() => expect(getAccountSettings()?.bitcoinPercent).toBe(100), SLOW);
    expect(screen.queryByTestId("keep-in-bitcoin")).toBeNull();
    expect(getAccountSettings()?.splitReleases).not.toContainEqual(release);
  });
});
