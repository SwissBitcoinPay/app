import "@/i18n";

import { fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { StyleSheet, useWindowDimensions } from "react-native";

import LaunchScreen from "@/app/index";
import MigrationLayout from "@/app/migration/_layout";
import MigrationChoiceScreen from "@/app/migration/choice";
import PendingScreen from "@/app/pending";
import { closeAccount, getAccountSettings } from "@/features/account/session";
import { resetMigration } from "@/features/migration/flow";
import { resetLegacyState } from "@/features/migration/legacy-state";
import { PasskeyError } from "@/lib/breez/errors";
import { createPasskeyWallet } from "@/lib/breez/passkey";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { darkColors, darkTheme, lightColors, ThemeContext } from "@/theme";

import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as NfcFake from "../../jest/nfc-manager";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * "What do you want to migrate?" (src/app/migration/choice.tsx), opened by the welcome screen's
 * "Migrate from Swiss Bitcoin Pay": each choice to its way. The migrations themselves are
 * migration-flow.test.tsx's (a phone) and migration-web-wallet.test.tsx's (the web app); the card
 * holder's sign-up is signup-flow.test.tsx's. The passkey and the wallet are mocked as there.
 */

jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(async () => ({
    seed: { tag: "Mnemonic", inner: { mnemonic: "test seed", passphrase: undefined } },
    credentialId: null
  })),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true)
}));
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(async () => ({})),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(async () => WALLET),
  getWalletLightningAddress: jest.fn(async () => "sattleme02c6047f94@breez.tips"),
  newDepositAddress: jest.fn(),
  walletIdOf: jest.fn(async () => WALLET)
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));
// The window's size, set by each test (a phone by default).
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: jest.fn()
}));

const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const PHONE = { width: 390, height: 844, scale: 3, fontScale: 1 };
const DESKTOP = { width: 1440, height: 900, scale: 2, fontScale: 1 };

const routes = {
  index: LaunchScreen,
  pending: PendingScreen,
  "no-account": PendingScreen,
  "pos/index": PendingScreen,
  "cards/index": PendingScreen,
  "onboarding/card": PendingScreen,
  "migration/_layout": MigrationLayout,
  "migration/index": PendingScreen,
  "migration/choice": MigrationChoiceScreen
};

type Node = ReturnType<typeof screen.getByTestId>;

const CHOICES = ["migration-choice-merchant", "migration-choice-card", "migration-choice-both"];
const ACTIONS = [...CHOICES, "migration-choice-back"];

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** The welcome screen, then its "Migrate from Swiss Bitcoin Pay": the choice. */
async function openChoice() {
  const router = await renderRouter(routes, { initialUrl: "/" });
  await fireEvent.press(await screen.findByTestId("migrate-account"));
  await waitFor(() => expect(router.getPathname()).toBe("/migration/choice"));
  await screen.findByTestId("migration-choice");
  return router;
}

function expectActions(enabled: boolean) {
  for (const id of ACTIONS) {
    if (enabled) expect(screen.getByTestId(id)).toBeEnabled();
    else expect(screen.getByTestId(id)).toBeDisabled();
  }
}

/** The view before "Back" in its parent: on a phone, the space that keeps it at the bottom. */
function beforeBack(): Node {
  const back = screen.getByTestId("migration-choice-back");
  const siblings = back.parent!.children;
  const before = siblings[siblings.indexOf(back) - 1];
  if (before === undefined || typeof before === "string") throw new Error("No view before Back");
  return before;
}

beforeEach(() => {
  jest.mocked(useWindowDimensions).mockReturnValue(PHONE);
  fileSystem.resetFileSystem();
  relays.resetRelays();
  closeAccount();
  resetLegacyState();
  resetMigration();
  nfc.resetNfcManager();
});

afterEach(() => {
  jest.mocked(useWindowDimensions).mockReset();
});

describe('"Migrate from Swiss Bitcoin Pay" on the welcome screen', () => {
  it("is said as it reads, and opens the choice without asking anything", async () => {
    await renderRouter(routes, { initialUrl: "/" });
    const entry = await screen.findByTestId("migrate-account");
    expect(entry).toHaveAccessibleName("Migrate from Swiss Bitcoin Pay");
    expect(entry).toHaveTextContent(/Migrate\sfrom/);
    await fireEvent.press(entry);
    expect(await screen.findByTestId("migration-choice")).toBeTruthy();
    expect(createPasskeyWallet).not.toHaveBeenCalled();
  });
});

describe('"What do you want to migrate?"', () => {
  it("offers a merchant account, a card or both, each said with what it is", async () => {
    await openChoice();
    expect(screen.getByTestId("migration-badge")).toBeTruthy();
    expect(screen.getByRole("header", { name: "What do you want to migrate?" })).toBeTruthy();
    expect(screen.getByText("Choose what you used with Swiss Bitcoin Pay.")).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "A merchant account. I accept payments with Swiss Bitcoin Pay"
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "A card. I pay with a Swiss Bitcoin Pay card"
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Both. My account first, then my card" })
    ).toBeTruthy();
    expectActions(true);
  });

  it('keeps "Back" at the bottom of a phone, and leads back to the welcome screen', async () => {
    const router = await openChoice();
    expect(StyleSheet.flatten(beforeBack().props.style)).toMatchObject({ flexGrow: 1 });

    await fireEvent.press(screen.getByTestId("migration-choice-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/"));
    expect(screen.getByTestId("create-account")).toBeTruthy();
  });

  it('puts "Back" right under the choices on a desktop', async () => {
    jest.mocked(useWindowDimensions).mockReturnValue(DESKTOP);
    await renderRouter(routes, { initialUrl: "/migration/choice" });
    await screen.findByTestId("migration-choice");
    expect(within(beforeBack()).getByTestId("migration-choice-both")).toBeTruthy();
  });

  it("leads back to the welcome screen when opened by a link, nothing before it", async () => {
    const router = await renderRouter(routes, { initialUrl: "/migration/choice" });
    await fireEvent.press(await screen.findByTestId("migration-choice-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/"));
  });

  it("draws its cards on the theme's surface, in the dark theme too", async () => {
    await openChoice();
    const card = screen.getByTestId("migration-choice-merchant");
    expect(StyleSheet.flatten(card.props.style).backgroundColor).toBe(
      lightColors.background.surface
    );

    await screen.unmount();
    await renderRouter(
      {
        ...routes,
        "migration/choice": () => (
          <ThemeContext value={darkTheme}>
            <MigrationChoiceScreen />
          </ThemeContext>
        )
      },
      { initialUrl: "/migration/choice" }
    );
    const dark = await screen.findByTestId("migration-choice-merchant");
    expect(StyleSheet.flatten(dark.props.style).backgroundColor).toBe(
      darkColors.background.surface
    );
  });

  it("leads a device prepared for an account to the launch screen", async () => {
    const profile: SavedTerminalProfile = {
      version: 2,
      walletId: WALLET,
      backupKey: "00".repeat(32),
      lightningAddress: "sattleme02c6047f94@breez.tips",
      businessName: "Lakeside Bakery",
      currency: "CHF"
    };
    await saveTerminalProfile(profile);
    const router = await renderRouter(routes, { initialUrl: "/migration/choice" });
    await waitFor(() => expect(router.getPathname()).toBe("/pos"));
  });

  describe('"A merchant account" and "Both"', () => {
    it.each([
      ["A merchant account", "migration-choice-merchant", { manual: "1" }],
      ["Both", "migration-choice-both", { manual: "1", cards: "1" }]
    ])('"%s" opens the owner\'s migration', async (_name, testID, params) => {
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId(testID));
      await waitFor(() => expect(router.getPathname()).toBe("/migration"));
      expect(router.getSearchParams()).toEqual(params);
      expect(createPasskeyWallet).not.toHaveBeenCalled();
    });
  });

  describe('"A card"', () => {
    it("on a phone that programs cards, creates a card holder's account, on to its card", async () => {
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(router.getPathname()).toBe("/onboarding/card"));
      expect(createPasskeyWallet).toHaveBeenCalledTimes(1);
      expect(getAccountSettings()).toMatchObject({
        usage: "card",
        signUp: "card",
        withCards: false
      });
    });

    it("where no card can be programmed, shows the app's stores, never an account", async () => {
      nfc.removeNfc();
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      expect(await screen.findByTestId("boltcard-app")).toBeTruthy();
      expect(createPasskeyWallet).not.toHaveBeenCalled();
      expect(getAccountSettings()).toBeNull();
      expect(router.getPathname()).toBe("/migration/choice");
    });

    it("greys every choice while the passkey is created, saying so, once at a double tap", async () => {
      const wallet = await createPasskeyWallet();
      jest.mocked(createPasskeyWallet).mockClear();
      const passkey = deferred<typeof wallet>();
      jest.mocked(createPasskeyWallet).mockReturnValueOnce(passkey.promise);
      const router = await openChoice();

      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(screen.getByText("Creating your passkey…")).toBeTruthy());
      expectActions(false);
      // No spinner on a choice: the wait is said above them.
      expect(
        screen.queryByTestId("migration-choice-card-waiting", { includeHiddenElements: true })
      ).toBeNull();

      passkey.resolve(wallet);
      await waitFor(() => expect(router.getPathname()).toBe("/onboarding/card"));
      expect(createPasskeyWallet).toHaveBeenCalledTimes(1);
    });

    it("says a passkey that failed above the choices, which can be pressed again", async () => {
      jest
        .mocked(createPasskeyWallet)
        .mockRejectedValueOnce(new PasskeyError("timedOut", "The prompt timed out"));
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() =>
        expect(screen.getByTestId("migration-choice-failure")).toHaveTextContent(/Timed out/)
      );
      expectActions(true);
      expect(router.getPathname()).toBe("/migration/choice");
      expect(getAccountSettings()).toBeNull();

      // Again: no failure said meanwhile.
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(router.getPathname()).toBe("/onboarding/card"));
    });

    it("tells at once a passkey created by a password manager without PRF, and names it", async () => {
      jest.mocked(createPasskeyWallet).mockRejectedValueOnce(
        new PasskeyError("createdUnusable", "Created without PRF", {
          passkeyName: "sattle.me 2026-12-16 13:20:05"
        })
      );
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      const failure = await screen.findByTestId("migration-choice-failure");
      expect(within(failure).getByText("Password manager not compatible")).toBeTruthy();
      expect(within(failure).getByRole("alert")).toHaveTextContent(
        "Turn on Apple's Passwords app in Settings > General > AutoFill & Passwords, then try " +
          "again, saving your passkey there.You can delete the passkey sattle.me 2026-12-16 " +
          "13:20:05 created just now: it is of no use."
      );
      expectActions(true);

      // Again: a new passkey.
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(router.getPathname()).toBe("/onboarding/card"));
      expect(createPasskeyWallet).toHaveBeenCalledTimes(2);
    });

    it("tells no password manager could save the passkey, then creates again", async () => {
      jest
        .mocked(createPasskeyWallet)
        .mockRejectedValueOnce(new PasskeyError("noProvider", "No create options available."));
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      const failure = await screen.findByTestId("migration-choice-failure");
      expect(within(failure).getByText("No password manager ready")).toBeTruthy();
      expect(within(failure).getByRole("alert")).toHaveTextContent(
        "Turn on Google Password Manager in the phone's settings, or install another compatible " +
          "one, such as Proton Pass, then try again.",
        { exact: false }
      );
      expectActions(true);

      // Again: a passkey created anew.
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(router.getPathname()).toBe("/onboarding/card"));
      expect(createPasskeyWallet).toHaveBeenCalledTimes(2);
    });

    it("says nothing of a dismissed prompt: the choices back", async () => {
      jest
        .mocked(createPasskeyWallet)
        .mockRejectedValueOnce(new PasskeyError("cancelled", "The prompt was dismissed"));
      const router = await openChoice();
      await fireEvent.press(screen.getByTestId("migration-choice-card"));
      await waitFor(() => expect(screen.getByTestId("migration-choice-card")).toBeEnabled());
      expect(screen.queryByTestId("migration-choice-failure")).toBeNull();
      expectActions(true);
      expect(router.getPathname()).toBe("/migration/choice");
    });
  });
});
