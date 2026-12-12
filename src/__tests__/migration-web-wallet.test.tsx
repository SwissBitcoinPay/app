import "@/i18n";

import { fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import vectors from "./fixtures/legacy-v2-handoff.json";

import LaunchScreen from "@/app/index";
import MigrationLayout from "@/app/migration/_layout";
import MigrationChangesScreen from "@/app/migration/changes";
import MigrationChoiceScreen from "@/app/migration/choice";
import MigrationDoneScreen from "@/app/migration/done";
import MigrationScreen from "@/app/migration/index";
import MigrationWordsScreen from "@/app/migration/words";
import OnboardingLayout from "@/app/onboarding/_layout";
import BankScreen from "@/app/onboarding/bank";
import SetupScreen from "@/app/onboarding/setup";
import SplitScreen from "@/app/onboarding/split";
import PendingScreen from "@/app/pending";
import { closeAccount, getAccountSettings } from "@/features/account/session";
import {
  beginMigration,
  endMigration,
  forgetLegacyAccount,
  legacyWalletKeys,
  migrationWalletPassword,
  readWithPassword,
  resetMigration
} from "@/features/migration/flow";
import { resetLegacyState } from "@/features/migration/legacy-state";
import { transferTypedWords } from "@/features/migration/transfer";
import { webWalletOffer } from "@/features/migration/web-wallet";

import { acceptPassword, legacyV2 } from "../../jest/legacy-v2-server";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The wallet the v2 web app created in this browser, moved at the end of a migration on the web
 * (web-wallet.ts, useWebWalletOffer.ts, done.tsx): handed over by the v2 web app as the migration's
 * choice ("A merchant account", "Both") asks (store.web.ts, tested in
 * legacy-v2-wallet-handoff.test.ts: here, its value in memory, `mockWeb`), opened with the password
 * typed for the v2 account. The passkey, the wallet and the transfer are mocked as in
 * migration-flow.test.tsx.
 */

const mockWeb = {
  /** The v2 web app's value handed over (legacyWebWallet). */
  wallet: null as string | null,
  /** What this load answers of the migration's choice (takeLegacyMigrationRequest). */
  asked: null as { cards: boolean } | null,
  /** Whether askLegacyWallet sends the browser away (the v2 web app answers such requests). */
  leaving: false,
  /** What each askLegacyWallet asked. */
  requests: [] as unknown[]
};
jest.mock("../lib/legacy-v2/store", () => ({
  ...jest.requireActual("../lib/legacy-v2/store"),
  legacyWebWallet: () => mockWeb.wallet,
  forgetLegacyWebWallet: () => {
    mockWeb.wallet = null;
  },
  takeLegacyMigrationRequest: () => {
    const asked = mockWeb.asked;
    mockWeb.asked = null;
    return asked;
  },
  askLegacyWallet: async (request: unknown) => {
    mockWeb.requests.push(request);
    return mockWeb.leaving;
  }
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(async () => ({
    seed: { tag: "Mnemonic", inner: { mnemonic: "test seed", passphrase: undefined } },
    credentialId: null
  })),
  signInWithPasskey: jest.fn(async () => ({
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
jest.mock("../features/migration/transfer", () => ({
  transferLegacyWallet: jest.fn(),
  eraseLegacyWallet: jest.fn(async () => true),
  transferTypedWords: jest.fn(),
  typedLegacyWords: jest.requireActual("../features/migration/transfer").typedLegacyWords,
  subscribeLegacyTransfers: jest.fn(() => () => undefined),
  checkLegacyWallet: jest.fn(async () => ({ status: "none" })),
  resetLegacyWalletCheck: jest.fn()
}));
jest.mock("../features/account/wallet-access", () => ({
  ...jest.requireActual("../features/account/wallet-access"),
  useAccountWallet: () => ({ connected: true, open: async () => undefined, failure: null }),
  isAccountWalletOpen: () => true
}));

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const routes = {
  index: LaunchScreen,
  pending: PendingScreen,
  "no-account": PendingScreen,
  "pos/index": PendingScreen,
  employees: PendingScreen,
  integrations: PendingScreen,
  "cards/index": PendingScreen,
  "migration/_layout": MigrationLayout,
  "migration/index": MigrationScreen,
  "migration/choice": MigrationChoiceScreen,
  "migration/done": MigrationDoneScreen,
  "migration/changes": MigrationChangesScreen,
  "migration/words": MigrationWordsScreen,
  "onboarding/_layout": OnboardingLayout,
  "onboarding/split": SplitScreen,
  "onboarding/bank": BankScreen,
  "onboarding/setup": SetupScreen
};

const SLOW = { timeout: 5000 };
const ACCOUNT_ID = "0192a3b4-c5d6-7e8f-9a0b-1c2d3e4f5a6b";
const EMAIL = "carol@example.com";
/** The browser's wallet: "abandon … about", encrypted by the password of its creation. */
const { stored: STORED, password: CREATION_PASSWORD, zpub: ZPUB } = vectors.wallet;
const WORDS = vectors.wallet.words.split(" ");
/** BIP-84's account 0 of "legal winner … yellow": a wallet of the merchant's own. */
const OTHER_ZPUB =
  "zpub6s3Buz3fYNRSZk9BFYo9RCMkAvSiknUtRVjuYYCZmDJPrxTwYEW6fBXzYwMdT3DaKaE7TxN1QQwU2tjpNzAYS3S9G2xGEPQcMsrgxQNwh47";

/**
 * The v2 account, its bitcoin paid to `deposit` (the browser's wallet by default) listed as
 * `entries` say, which holds `walletSats` by the v2 server's index.
 */
function v2Account({
  deposit = ZPUB,
  entries = [{ address: ZPUB, walletConfig: { type: "local", zpub: ZPUB } }],
  walletSats = 70_000
}: { deposit?: string; entries?: unknown[]; walletSats?: number } = {}) {
  legacyV2.balances.set(deposit, { confirmed_sat: walletSats, unconfirmed_sat: 0, complete: true });
  legacyV2.account = {
    id: ACCOUNT_ID,
    name: "Lakeside Bakery",
    currency: "CHF",
    btc_percent: 100,
    is_onchain_available: true,
    mail: EMAIL,
    deposit_address: deposit,
    verified_addresses: entries
  };
}

/**
 * From the welcome screen to "Your account is up to date", "A merchant account" chosen, the v2
 * password typed.
 */
async function migrateWithPassword(password = CREATION_PASSWORD) {
  acceptPassword(EMAIL, password);
  const router = await renderRouter(routes, { initialUrl: "/" });
  await fireEvent.press(await screen.findByTestId("migrate-account"));
  await fireEvent.press(await screen.findByTestId("migration-choice-merchant"));
  await waitFor(() => expect(router.getPathname()).toBe("/migration"));
  await typePassword(router, password);
  return router;
}

/** On the migration's card: the v2 password, then "Migrate", up to "Your account is up to date". */
async function typePassword(router: { getPathname(): string }, password = CREATION_PASSWORD) {
  acceptPassword(EMAIL, password);
  await fireEvent.changeText(await screen.findByTestId("migration-email"), EMAIL);
  await fireEvent.changeText(screen.getByTestId("migration-password"), password);
  await fireEvent.press(screen.getByTestId("migration-login-submit"));
  await waitFor(() => expect(screen.getByTestId("migration-migrate")).toBeEnabled());
  await fireEvent.press(screen.getByTestId("migration-migrate"));
  await waitFor(() => expect(router.getPathname()).toBe("/migration/done"), SLOW);
}

/** The offer's panel once it shows (measured: Jest has no layout, Sheet.tsx). */
async function showTransferSheet() {
  await waitFor(() =>
    expect(
      screen.getByTestId("migration-transfer-sheet", { includeHiddenElements: true })
    ).toBeTruthy()
  );
  await fireEvent(
    screen.getByTestId("migration-transfer-sheet", { includeHiddenElements: true }),
    "layout",
    { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 560 } } }
  );
  await waitFor(() => expect(screen.getByTestId("migration-transfer-start")).toBeTruthy());
}

/** Once every step of "Your account is up to date" ended. */
async function settled() {
  await waitFor(() => expect(screen.getByTestId("migration-finish")).toBeTruthy(), SLOW);
}

beforeEach(() => {
  fileSystem.resetFileSystem();
  relays.resetRelays();
  closeAccount();
  resetLegacyState();
  resetMigration();
  mockWeb.wallet = STORED;
  mockWeb.asked = null;
  mockWeb.leaving = false;
  mockWeb.requests = [];
  jest.mocked(transferTypedWords).mockResolvedValue({
    status: "sent",
    txid: "b".repeat(64),
    outputSats: 69_000n,
    feeSats: 1_000n,
    waitingSats: 0n
  });
});

describe('the migration\'s choice on the web ("Migrate from Swiss Bitcoin Pay")', () => {
  it.each([
    ["A merchant account", "migration-choice-merchant", false],
    ["Both", "migration-choice-both", true]
  ])(
    '"%s" asks the v2 web app for its wallet first, the choice waiting while the page leaves',
    async (_name, testID, cards) => {
      mockWeb.leaving = true;
      const router = await renderRouter(routes, { initialUrl: "/" });
      await fireEvent.press(await screen.findByTestId("migrate-account"));
      await fireEvent.press(await screen.findByTestId(testID));
      await waitFor(() => expect(mockWeb.requests).toEqual([{ cards }]));
      expect(router.getPathname()).toBe("/migration/choice");
      // Its spinner in place of its chevron; nothing else to press, no passkey asked.
      // (A spinner is hidden from screen readers: the choice says it is busy.)
      expect(screen.getByTestId(`${testID}-waiting`, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByTestId(testID)).toBeBusy();
      for (const id of [
        "migration-choice-merchant",
        "migration-choice-card",
        "migration-choice-both",
        "migration-choice-back"
      ]) {
        expect(screen.getByTestId(id)).toBeDisabled();
      }
      expect(screen.queryByRole("progressbar")).toBeNull();
      // A second tap asks nothing more.
      await fireEvent.press(screen.getByTestId(testID));
      expect(mockWeb.requests).toHaveLength(1);
    }
  );

  it("goes on to the migration when the browser comes back, once", async () => {
    mockWeb.asked = { cards: false };
    const router = await renderRouter(routes, { initialUrl: "/" });
    await waitFor(() => expect(router.getPathname()).toBe("/migration"));
    expect(router.getSearchParams()).toEqual({ manual: "1" });
    expect(screen.getByTestId("migration-email")).toBeTruthy();
    expect(mockWeb.requests).toEqual([]);
  });

  it('keeps "Both" across the v2 web app: the account holds cards, "Add my card" ends it', async () => {
    v2Account();
    mockWeb.asked = { cards: true };
    const router = await renderRouter(routes, { initialUrl: "/" });
    await waitFor(() => expect(router.getPathname()).toBe("/migration"));
    expect(router.getSearchParams()).toEqual({ manual: "1", cards: "1" });
    await typePassword(router);
    expect(getAccountSettings()).toMatchObject({ signUp: "done", withCards: true });

    await showTransferSheet();
    await fireEvent.press(screen.getByTestId("migration-transfer-start"));
    await settled();
    expect(screen.getByTestId("migration-finish")).toHaveTextContent(/Add my card/);
    await fireEvent.press(screen.getByTestId("migration-finish"));
    await waitFor(() => expect(router.getPathname()).toBe("/cards"));
    expect(router.getSearchParams()).toEqual({ add: expect.stringMatching(/^[0-9]+$/) });
  });
});

describe("the browser's wallet at the end of the migration", () => {
  it("moves in one tap, opened with the password typed, then nothing of it is kept", async () => {
    v2Account();
    await migrateWithPassword();
    await showTransferSheet();
    expect(screen.getByText("Kept by this browser")).toBeTruthy();
    expect(screen.getByTestId("migration-transfer-amount")).toHaveTextContent(/70'000\ssats/);
    // No biometrics, nothing erased from this browser, no password to type.
    expect(screen.queryByTestId("migration-transfer-erase-note")).toBeNull();
    expect(screen.queryByTestId("migration-transfer-password")).toBeNull();
    // Nothing to press meanwhile.
    expect(screen.queryByTestId("migration-finish")).toBeNull();

    await fireEvent.press(screen.getByTestId("migration-transfer-start"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
    expect(transferTypedWords).toHaveBeenCalledTimes(1);
    expect(jest.mocked(transferTypedWords).mock.calls[0]![0]).toEqual(WORDS);
    expect(screen.getByTestId("migration-transfer-sent")).toHaveTextContent(
      /0\.00069 BTC on its way to your new account/
    );
    await settled();
    expect(mockWeb.wallet).toBeNull();
    expect(migrationWalletPassword()).toBeNull();
  });

  it("asks the password of the wallet's creation when the one typed no longer opens it", async () => {
    v2Account();
    await migrateWithPassword("Changed-since-2026");
    await showTransferSheet();
    expect(screen.getByTestId("migration-transfer-password")).toHaveTextContent(
      /Your current password does not open this wallet/
    );
    expect(screen.getByTestId("migration-transfer-start")).toBeDisabled();

    await fireEvent.changeText(
      screen.getByTestId("migration-transfer-password-field"),
      "Changed-since-2026"
    );
    await fireEvent.press(screen.getByTestId("migration-transfer-start"));
    await waitFor(() => expect(screen.getByText("Wrong password: nothing was sent")).toBeTruthy());
    expect(transferTypedWords).not.toHaveBeenCalled();
    expect(screen.getByTestId("migration-transfer-start")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId("migration-transfer-password-field"),
      CREATION_PASSWORD
    );
    expect(screen.queryByText("Wrong password: nothing was sent")).toBeNull();
    await fireEvent.press(screen.getByTestId("migration-transfer-start"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
    expect(jest.mocked(transferTypedWords).mock.calls[0]![0]).toEqual(WORDS);
    expect(mockWeb.wallet).toBeNull();
  });

  it("is tried again with the same password after a transfer that failed", async () => {
    v2Account();
    jest.mocked(transferTypedWords).mockResolvedValueOnce({ status: "failed" });
    await migrateWithPassword();
    await showTransferSheet();
    await fireEvent.press(screen.getByTestId("migration-transfer-start"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-failed")).toBeTruthy());
    // Kept for "Try again".
    expect(mockWeb.wallet).toBe(STORED);
    await fireEvent.press(await screen.findByTestId("migration-transfer-retry"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
    expect(transferTypedWords).toHaveBeenCalledTimes(2);
    expect(jest.mocked(transferTypedWords).mock.calls[1]![0]).toEqual(WORDS);
    expect(mockWeb.wallet).toBeNull();
  });

  it("stays where it is when declined, confirmed: its 12 words move it later", async () => {
    v2Account();
    await migrateWithPassword();
    await showTransferSheet();
    await fireEvent.press(screen.getByTestId("migration-transfer-skip"));
    await waitFor(() => expect(screen.getByText("Don't move?")).toBeTruthy());
    expect(
      screen.getByText(
        "The 70'000 sats stay in your old Swiss Bitcoin Pay wallet. You can move them later with your 12 words, here or in any standard bitcoin wallet."
      )
    ).toBeTruthy();
    // "Back": the offer again, nothing declined.
    await fireEvent.press(screen.getByText("Back"));
    await waitFor(() => expect(screen.queryByText("Don't move?")).toBeNull());
    expect(mockWeb.wallet).toBe(STORED);

    await fireEvent.press(screen.getByTestId("migration-transfer-skip"));
    await fireEvent.press(await screen.findByTestId("migration-transfer-decline"));
    await settled();
    expect(transferTypedWords).not.toHaveBeenCalled();
    expect(mockWeb.wallet).toBeNull();
    expect(migrationWalletPassword()).toBeNull();
    expect(screen.getByTestId("migration-done-words")).toHaveTextContent(/0\.0007 BTC/);
    expect(screen.getByTestId("migration-done-type-words")).toBeTruthy();
  });

  it("is offered on a deposit wallet of no type when the words are its, and left to its words", async () => {
    v2Account({ entries: [] });
    await migrateWithPassword();
    await showTransferSheet();
    await fireEvent.press(screen.getByTestId("migration-transfer-skip"));
    await fireEvent.press(await screen.findByTestId("migration-transfer-decline"));
    await settled();
    // The v2 server lists no wallet of the v2 app: the money the offer proved is still said.
    expect(screen.getByTestId("migration-done-words")).toHaveTextContent(/0\.0007 BTC/);
  });

  it("is offered without an amount when the v2 server's index cannot say it", async () => {
    v2Account();
    legacyV2.balanceDown = true;
    await migrateWithPassword();
    await showTransferSheet();
    expect(screen.getByTestId("migration-transfer-amount")).toHaveTextContent(
      /Read when it is moved/
    );
    await fireEvent.press(screen.getByTestId("migration-transfer-skip"));
    await waitFor(() =>
      expect(
        screen.getByText(
          "What it holds stays in your old Swiss Bitcoin Pay wallet. You can move it later with your 12 words, here or in any standard bitcoin wallet."
        )
      ).toBeTruthy()
    );
  });

  it.each([
    ["an empty wallet", { walletSats: 0 }],
    ["dust", { walletSats: 700 }],
    [
      "a hardware wallet",
      { entries: [{ address: ZPUB, walletConfig: { type: "ledger", zpub: ZPUB } }] }
    ],
    ["a wallet of the merchant's own, of no type", { deposit: OTHER_ZPUB, entries: [] }],
    ["a Lightning address", { deposit: "carol@wallet.example", entries: [] }]
  ])("is not offered for %s: nothing new shows", async (_name, account) => {
    v2Account(account);
    await migrateWithPassword();
    await settled();
    expect(
      screen.queryByTestId("migration-transfer-sheet", { includeHiddenElements: true })
    ).toBeNull();
    expect(mockWeb.wallet).toBeNull();
    expect(migrationWalletPassword()).toBeNull();
  });

  it("is not offered when this browser kept none", async () => {
    mockWeb.wallet = null;
    v2Account();
    await migrateWithPassword();
    await settled();
    expect(
      screen.queryByTestId("migration-transfer-sheet", { includeHiddenElements: true })
    ).toBeNull();
    // As before: the words of the v2 app's wallet are asked.
    expect(screen.getByTestId("migration-done-words")).toBeTruthy();
  });
});

describe("the password kept for the browser's wallet", () => {
  const MANUAL = { role: "owner" as const, account: null, tokens: null, hasWallet: false };

  it("is kept only while the browser's wallet is here, and forgotten at every end", async () => {
    v2Account();
    acceptPassword(EMAIL, CREATION_PASSWORD);
    mockWeb.wallet = null;
    beginMigration(MANUAL);
    await expect(readWithPassword(EMAIL, CREATION_PASSWORD)).resolves.toEqual({ ok: true });
    expect(migrationWalletPassword()).toBeNull();

    mockWeb.wallet = STORED;
    beginMigration(MANUAL);
    await expect(readWithPassword(EMAIL, CREATION_PASSWORD)).resolves.toEqual({ ok: true });
    expect(migrationWalletPassword()).toBe(CREATION_PASSWORD);
    // The deposit wallet's key is one the words typed may be of.
    expect(legacyWalletKeys()).toEqual([ZPUB]);
    forgetLegacyAccount();
    expect(migrationWalletPassword()).toBeNull();

    beginMigration(MANUAL);
    await readWithPassword(EMAIL, CREATION_PASSWORD);
    endMigration();
    expect(migrationWalletPassword()).toBeNull();
    expect(mockWeb.wallet).toBeNull();
  });

  it("offers nothing without it, and forgets the browser's wallet", async () => {
    v2Account();
    beginMigration(MANUAL);
    await expect(webWalletOffer()).resolves.toEqual({ status: "none" });
    expect(mockWeb.wallet).toBeNull();
  });
});
