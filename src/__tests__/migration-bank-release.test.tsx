import i18n from "@/i18n";

import { render } from "@testing-library/react-native";
import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import * as SecureStore from "expo-secure-store";
import type { ReactNode } from "react";
import { View } from "react-native";

import BankScreen from "@/app/onboarding/bank";
import OnboardingLayout from "@/app/onboarding/_layout";
import SetupScreen from "@/app/onboarding/setup";
import SplitScreen from "@/app/onboarding/split";
import PendingScreen from "@/app/pending";
import * as AccountSession from "@/features/account/session";
import { closeAccount } from "@/features/account/session";
import {
  RELEASE_POLL_LIMIT_MS,
  RELEASE_POLL_MS,
  askBankRelease,
  checkBankRelease,
  forgetBankRelease,
  noteBankTransfer,
  readBankRelease,
  releaseDue,
  resetBankTransfer,
  toldBankTransfer,
  transferAmountText
} from "@/features/migration/bank-release";
import { bankStep } from "@/features/migration/end-steps";
import { isFreezeOwed, noteFreezeOwed } from "@/features/migration/freeze";
import {
  heldLegacySession,
  holdLegacySession,
  takeLegacySession
} from "@/features/migration/legacy-session";
import { useBankReleaseNotice } from "@/features/migration/useBankReleaseNotice";
import { wipeDevice } from "@/features/settings/device-wipe";
import {
  LEGACY_BANK_RELEASE_KEY,
  LEGACY_BANK_RELEASE_VERSION,
  MAX_BANK_RELEASES,
  NewerBankReleaseError,
  bankReleasesText,
  parseBankReleases
} from "@/lib/legacy-v2/bank-release-format";
import { loadMerchantSettings } from "@/lib/settings/store";

import { TEST_WALLET_ID, openTestAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import { acceptPassword, acceptSession, hold, legacyV2 } from "../../jest/legacy-v2-server";
import type * as MtPelerinFake from "../../jest/mtpelerin";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The release of the v2 IBAN at the bank step of a v2 owner's migration
 * (src/features/migration/bank-release.ts): the device's note of when it is free
 * (bank-release-format.ts, IRREVERSIBLE: its key's name and format locked here), the questions to
 * the v2 server with the session held, the bank step's screens for each answer
 * (src/app/onboarding/bank.tsx), the reminder of "Wallet" and the migration's last step. Over the
 * fake v2 server (jest/legacy-v2-server.ts) and the fake Mt Pelerin of the tests.
 */

jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true)
}));
jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(async () => ({})),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(async () => mockWalletId),
  getWalletLightningAddress: jest.fn(async () => "sattleme02c6047f94@breez.tips"),
  newDepositAddress: jest.fn(),
  walletIdOf: jest.fn(async () => mockWalletId)
}));
// jest.mock's factory runs before the imports: the account's wallet id (TEST_WALLET_ID) again.
const mockWalletId = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fake = jest.requireMock<typeof MtPelerinFake>("@/lib/mtpelerin/transport");

const PREPARE = "/v1/accounts/migrate/prepare";
const REFRESH = "refresh-of-the-owner-0001";
const AUTH = "auth-of-the-owner-00000001";
const IBAN = "CH9300762011623852957";
const SLOW = { timeout: 5000 };
/** 20.12.2026 at noon, Swiss time: the IBAN free from that day. */
const FROM = Date.parse("2026-12-20T12:00:00+01:00") / 1000;
const TRANSFERRING = {
  status: "transferring",
  amount: "37.40",
  currency: "CHF",
  iban_last4: "9012",
  retry_after: FROM
};

/** The v2 server answers `bodies` to the release, in order (the last one repeated). */
function answers(...bodies: unknown[]) {
  legacyV2.prepareAnswers = bodies.map((body) =>
    typeof body === "number" ? { status: body, body: { error: "x" } } : { body }
  );
}

const prepareCalls = () => legacyV2.calls.filter(({ path }) => path === PREPARE);

beforeEach(() => {
  // Dropped, not closed: the fake server is new for each test.
  takeLegacySession();
  resetBankTransfer();
  acceptSession(REFRESH, AUTH);
});

describe("the device's note of the v2 IBAN's release", () => {
  afterEach(() => forgetBankRelease(TEST_WALLET_ID));

  it("keeps its name and its format: the date only, never the bank account", async () => {
    expect(LEGACY_BANK_RELEASE_KEY).toBe("legacy-v2-bank-release");
    expect(LEGACY_BANK_RELEASE_VERSION).toBe(1);
    await noteBankTransfer(TEST_WALLET_ID, {
      amount: "37.40",
      currency: "CHF",
      ibanLast4: "9012",
      retryAfter: FROM
    });
    const stored = await SecureStore.getItemAsync(LEGACY_BANK_RELEASE_KEY);
    expect(JSON.parse(stored!)).toEqual({
      version: 1,
      accounts: [{ wallet: TEST_WALLET_ID, from: FROM }]
    });
    expect(stored).not.toMatch(/9012|37/);
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBe(FROM);
    await expect(readBankRelease("03" + "ab".repeat(32))).resolves.toBeNull();
  });

  it("leaves out what is out of shape, keeps one date per account, the newest accounts", () => {
    expect(parseBankReleases(null)).toEqual([]);
    expect(parseBankReleases("{")).toEqual([]);
    expect(parseBankReleases(JSON.stringify({ version: 0, accounts: [] }))).toEqual([]);
    expect(
      parseBankReleases(
        JSON.stringify({
          version: 1,
          accounts: [
            { wallet: TEST_WALLET_ID, from: 5 },
            { wallet: "zz", from: 5 },
            { wallet: "abcd", from: -1 },
            { wallet: "abcd", from: 1.5 },
            { wallet: "ABCD", from: 5 },
            { wallet: TEST_WALLET_ID, from: 7 }
          ]
        })
      )
    ).toEqual([{ wallet: TEST_WALLET_ID, from: 7 }]);
    const many = Array.from({ length: MAX_BANK_RELEASES + 3 }, (_, n) => ({
      wallet: n.toString(16).padStart(4, "0"),
      from: n + 1
    }));
    expect(parseBankReleases(bankReleasesText(many))).toEqual(many.slice(-MAX_BANK_RELEASES));
    expect(() => parseBankReleases(JSON.stringify({ version: 2 }))).toThrow(NewerBankReleaseError);
  });

  it("never writes over a newer app's note", async () => {
    const newer = JSON.stringify({ version: 2, accounts: "theirs" });
    await SecureStore.setItemAsync(LEGACY_BANK_RELEASE_KEY, newer);
    await noteBankTransfer(TEST_WALLET_ID, {
      amount: null,
      currency: null,
      ibanLast4: "9012",
      retryAfter: FROM
    });
    await forgetBankRelease(TEST_WALLET_ID);
    await expect(SecureStore.getItemAsync(LEGACY_BANK_RELEASE_KEY)).resolves.toBe(newer);
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBeNull();
  });

  it('is wiped by "Log out"', async () => {
    await noteBankTransfer(TEST_WALLET_ID, {
      amount: null,
      currency: null,
      ibanLast4: "9012",
      retryAfter: FROM
    });
    await wipeDevice();
    await expect(SecureStore.getItemAsync(LEGACY_BANK_RELEASE_KEY)).resolves.toBeNull();
  });
});

describe("the question to the v2 server", () => {
  const session = { authToken: AUTH, refreshToken: REFRESH };

  it("asks nothing without a session held", async () => {
    await expect(askBankRelease()).resolves.toEqual({ kind: "noSession" });
    expect(legacyV2.calls).toEqual([]);
  });

  it("reads each answer, the session left held for the freeze and the history", async () => {
    holdLegacySession(session);
    for (const [body, kind] of [
      [{ status: "none" }, "free"],
      [{ status: "released" }, "free"],
      [{ status: "pending" }, "pending"],
      [{ status: "unavailable" }, "support"]
    ] as const) {
      answers(body);
      await expect(askBankRelease()).resolves.toEqual({ kind });
    }
    answers(TRANSFERRING);
    await expect(askBankRelease()).resolves.toEqual({
      kind: "transferring",
      transfer: { amount: "37.40", currency: "CHF", ibanLast4: "9012", retryAfter: FROM }
    });
    expect(prepareCalls().every(({ authorization }) => authorization === `Bearer ${AUTH}`)).toBe(
      true
    );
    expect(heldLegacySession()).toBe(session);
    expect(legacyV2.loggedOut).toEqual([]);
  });

  it("renews an expired token once, and holds the renewed session in its place", async () => {
    legacyV2.authTokens.clear();
    holdLegacySession(session);
    answers({ status: "released" });
    await expect(askBankRelease()).resolves.toEqual({ kind: "free" });
    expect(legacyV2.calls.map(({ path }) => path)).toEqual([
      PREPARE,
      "/api/auth/v1/refresh",
      PREPARE
    ]);
    expect(heldLegacySession()).toMatchObject({ refreshToken: REFRESH });
    expect(heldLegacySession()!.authToken).not.toBe(AUTH);
    // Never closed: its refresh token is the renewed session's.
    expect(legacyV2.loggedOut).toEqual([]);
  });

  it("drops a session the v2 server ended: its password is asked", async () => {
    legacyV2.authTokens.clear();
    legacyV2.refreshTokens.clear();
    holdLegacySession(session);
    await expect(askBankRelease()).resolves.toEqual({ kind: "noSession" });
    expect(heldLegacySession()).toBeNull();
  });

  it("says a suspended account is support's, and every other failure as one", async () => {
    holdLegacySession(session);
    legacyV2.prepareAnswers = [{ status: 403, body: { error: "account_suspended" } }];
    await expect(askBankRelease()).resolves.toEqual({ kind: "support" });
    answers(503);
    await expect(askBankRelease()).resolves.toEqual({ kind: "failed", blocked: false });
    answers({ status: "done" });
    await expect(askBankRelease()).resolves.toEqual({ kind: "failed", blocked: false });
    legacyV2.blockedPaths.add(PREPARE);
    await expect(askBankRelease()).resolves.toEqual({ kind: "failed", blocked: true });
    legacyV2.blockedPaths.clear();
    legacyV2.unreachable = true;
    await expect(askBankRelease()).resolves.toEqual({ kind: "failed", blocked: false });
    expect(heldLegacySession()).toBe(session);
  });

  it("asks again every 5 s while an operation ends, then says the IBAN free", async () => {
    holdLegacySession(session);
    answers({ status: "pending" }, { status: "pending" }, { status: "released" });
    let clock = 0;
    const waits: number[] = [];
    const answer = await checkBankRelease({
      now: () => clock,
      wait: async (ms) => {
        waits.push(ms);
        clock += ms;
      }
    });
    expect(answer).toEqual({ kind: "free" });
    expect(waits).toEqual([RELEASE_POLL_MS, RELEASE_POLL_MS]);
    expect(prepareCalls()).toHaveLength(3);
  });

  it("stops asking after a minute, still pending", async () => {
    holdLegacySession(session);
    answers({ status: "pending" });
    let clock = 0;
    const answer = await checkBankRelease({
      now: () => clock,
      wait: async (ms) => {
        clock += ms;
      }
    });
    expect(answer).toEqual({ kind: "pending" });
    expect(clock).toBe(RELEASE_POLL_LIMIT_MS);
    expect(prepareCalls()).toHaveLength(RELEASE_POLL_LIMIT_MS / RELEASE_POLL_MS + 1);
  });

  it("stops asking once the step is gone", async () => {
    holdLegacySession(session);
    answers({ status: "pending" });
    await expect(
      checkBankRelease({ live: () => false, wait: async () => undefined })
    ).resolves.toEqual({ kind: "pending" });
    expect(prepareCalls()).toHaveLength(1);
  });
});

describe("the amount and the date said", () => {
  it("writes the balance exactly, from its decimal text, with its currency", () => {
    // The locale's spaces as plain spaces.
    const text = (amount: string, currency = "CHF") =>
      transferAmountText({ amount, currency }, "en-US")?.replace(/\s/g, " ") ?? null;
    expect(text("37.40")).toBe("CHF 37.40");
    expect(text("37.4")).toBe("CHF 37.40");
    expect(text("37.400")).toBe("CHF 37.40");
    expect(text("1234567.05", "EUR")).toBe("€1,234,567.05");
    expect(text("1200", "JPY")).toBe("¥1,200");
    // Never rounded: a decimal the currency does not have, unsaid.
    expect(text("37.405")).toBeNull();
    expect(text("1200.5", "JPY")).toBeNull();
    expect(text("9".repeat(20))).toBeNull();
    expect(transferAmountText({ amount: null, currency: "CHF" }, "en-US")).toBeNull();
    expect(transferAmountText({ amount: "1.00", currency: null }, "en-US")).toBeNull();
  });

  it("says the IBAN free from the start of its day, in the device's time zone", () => {
    const day = new Date(FROM * 1000);
    const midnight = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime();
    expect(releaseDue(FROM, midnight - 1)).toBe(false);
    expect(releaseDue(FROM, midnight)).toBe(true);
    expect(releaseDue(FROM, FROM * 1000 + 1)).toBe(true);
  });
});

describe("the migration's last step", () => {
  const t = i18n.t;
  const transfer = { amount: "37.40", currency: "CHF", ibanLast4: "9012", retryAfter: FROM };

  it("says from when the bank account can be configured, with the transfer told", () => {
    const amount = transferAmountText(transfer, "fr-CH");
    expect(amount).toMatch(/^37,40\sCHF$/);
    expect(bankStep(t, { from: FROM, transfer, languageTag: "fr-CH" })).toEqual({
      key: "bank",
      state: "pending",
      title: "Bank account from 20.12",
      caption: `Your previous balance of ${amount} is on its way to your IBAN ending in 9012. Set up your bank account from 20.12, in Settings › Split.`,
      testID: "migration-done-bank"
    });
    expect(
      bankStep(t, {
        from: FROM,
        transfer: { ...transfer, amount: null, currency: null },
        languageTag: "fr-CH"
      }).caption
    ).toBe(
      "Your previous balance is on its way to your IBAN ending in 9012. Set up your bank account from 20.12, in Settings › Split."
    );
    expect(bankStep(t, { from: FROM, transfer: null, languageTag: "fr-CH" }).caption).toBe(
      "Set up your bank account from 20.12, in Settings › Split."
    );
  });
});

describe('the reminder of "Wallet"', () => {
  function Notice({ now }: { now: number }) {
    const notice: ReactNode = useBankReleaseNotice({ enabled: true, now: () => now });
    return <View testID="host">{notice}</View>;
  }

  beforeEach(() => {
    jest.spyOn(AccountSession, "getAccountWalletId").mockReturnValue(TEST_WALLET_ID);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await forgetBankRelease(TEST_WALLET_ID);
  });

  const note = () =>
    noteBankTransfer(TEST_WALLET_ID, {
      amount: "37.40",
      currency: "CHF",
      ibanLast4: "9012",
      retryAfter: FROM
    });

  it("shows nothing without a note of this device", async () => {
    await render(<Notice now={FROM * 1000} />);
    await waitFor(() => expect(screen.getByTestId("host")).toBeTruthy());
    expect(screen.queryByTestId("bank-release-notice")).toBeNull();
  });

  it("says the date before it, and hides for good", async () => {
    await note();
    await render(<Notice now={Date.parse("2026-12-15T10:00:00+01:00")} />);
    expect(await screen.findByTestId("bank-release-notice-waiting")).toHaveTextContent(
      /Your bank account can be set up from 20\.12\.?\.$/
    );
    expect(screen.queryByTestId("bank-release-notice-configure")).toBeNull();
    await fireEvent.press(screen.getByTestId("bank-release-notice-hide"));
    await waitFor(() => expect(screen.queryByTestId("bank-release-notice")).toBeNull());
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBeNull();
  });

  it('leads to "Settings › Split" from the date', async () => {
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    await note();
    await render(<Notice now={Date.parse("2026-12-20T08:00:00+01:00")} />);
    expect(await screen.findByTestId("bank-release-notice-due")).toHaveTextContent(
      /You can now set up your bank account\.$/
    );
    await fireEvent.press(screen.getByTestId("bank-release-notice-configure"));
    expect(push).toHaveBeenCalledWith("/settings/split");
    // Still there until hidden or a bank account is saved.
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBe(FROM);
  });
});

/*
 * The bank step of a v2 owner's migration: the account created by the migration (its v2
 * account's freeze owed on this device), the session that read the v2 account held, 70 % in
 * bitcoin, 30 % in francs, Mt Pelerin's test profile logged in.
 */
describe("the bank step", () => {
  const routes = {
    index: PendingScreen,
    pending: PendingScreen,
    "pos/index": PendingScreen,
    "onboarding/_layout": OnboardingLayout,
    "onboarding/split": SplitScreen,
    "onboarding/bank": BankScreen,
    "onboarding/setup": SetupScreen
  };

  beforeEach(() => {
    fileSystem.resetFileSystem();
    relays.resetRelays();
    closeAccount();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await forgetBankRelease(TEST_WALLET_ID);
    closeAccount();
  });

  async function openBankStep({
    migrated = true,
    session = true
  }: { migrated?: boolean; session?: boolean } = {}) {
    await openTestAccount({
      usage: "merchant",
      signUp: "bank",
      bitcoinPercent: 70,
      payoutCurrency: "CHF",
      detectedCountry: "CH"
    });
    if (migrated) await noteFreezeOwed(TEST_WALLET_ID);
    if (session) holdLegacySession({ authToken: AUTH, refreshToken: REFRESH });
    const router = await renderRouter(routes, { initialUrl: "/onboarding/bank" });
    await fireEvent.press(await screen.findByTestId("mtpelerin-create", {}, SLOW));
    // Mt Pelerin's login by SMS (every build talks to its production), then the e-mail.
    await fireEvent.changeText(await screen.findByTestId("sell-phone", {}, SLOW), "79 000 00 00");
    await fireEvent.press(screen.getByTestId("sell-send-code"));
    await fireEvent.changeText(await screen.findByTestId("sell-code", {}, SLOW), "123456");
    await fireEvent.press(screen.getByTestId("sell-submit-code"));
    await fireEvent.changeText(
      await screen.findByTestId("sell-email", {}, SLOW),
      "bakery@example.com"
    );
    await fireEvent.press(screen.getByTestId("sell-save-profile"));
    await screen.findByTestId("mtpelerin-connected", {}, SLOW);
    await fireEvent.press(screen.getByTestId("bank-holder-company"));
    await fireEvent.changeText(screen.getByTestId("bank-company"), "Fine Bakery LLC");
    await fireEvent.changeText(screen.getByTestId("bank-iban"), IBAN);
    await fireEvent.changeText(screen.getByTestId("bank-address"), "1 Market Street");
    await fireEvent.changeText(screen.getByTestId("bank-postal-code"), "1003");
    await fireEvent.changeText(screen.getByTestId("bank-city"), "Lausanne");
    return router;
  }

  const submit = () => fireEvent.press(screen.getByTestId("bank-submit"));

  /** The bank accounts registered at Mt Pelerin's test profile. */
  const registered = () =>
    fake
      .mtPelerin()
      .accountsOfUser()
      .filter((account) => account.type === "external");

  it("releases the IBAN first, then registers it and ends the sign-up with it", async () => {
    const router = await openBankStep();
    answers({ status: "released" });
    await submit();
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(prepareCalls()).toHaveLength(1);
    expect(registered()).toEqual([expect.objectContaining({ iban: IBAN, currency: "CHF" })]);
    expect(await loadMerchantSettings(TEST_WALLET_ID)).toMatchObject({
      signUp: "done",
      bitcoinPercent: 70,
      payoutAccountId: registered()[0]?.id
    });
    // No migration in memory (the app restarted since): the v2 account frozen with the session
    // held, then its history copied with it, which closes it.
    await waitFor(() => expect(legacyV2.loggedOut).toEqual([REFRESH]), SLOW);
    const paths = legacyV2.calls.map(({ method, path }) => `${method} ${path}`);
    expect(paths.indexOf("POST /v1/accounts/migrate")).toBeGreaterThan(
      paths.indexOf(`POST ${PREPARE}`)
    );
    expect(legacyV2.migratedTo).toBe("sattleme02c6047f94@breez.tips");
    await expect(isFreezeOwed(TEST_WALLET_ID)).resolves.toBe(false);
  });

  it("asks nothing of the v2 server for a sign-up without an old account", async () => {
    const router = await openBankStep({ migrated: false, session: false });
    await submit();
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(legacyV2.calls).toEqual([]);
    expect(registered()).toHaveLength(1);
  });

  it("says the transfer under way, registers nothing, and starts in bitcoin", async () => {
    const router = await openBankStep();
    answers(TRANSFERRING);
    await submit();

    const callout = await screen.findByTestId("bank-release-transfer", {}, SLOW);
    expect(screen.getByText(/Your old balance is/)).toBeTruthy();
    expect(callout).toHaveTextContent(/Old account frozen/);
    expect(callout).toHaveTextContent(/Transfer of CHF\s?37\.40/);
    expect(screen.getByTestId("bank-release-transfer-text")).toHaveTextContent(
      /Your previous Swiss\sBitcoin\sPay balance of CHF\s?37\.40 is being transferred to your IBAN ending in 9012\. You can start accepting payments in bitcoin right away\. Come back from \S+ to set up your bank account\./
    );
    expect(screen.queryByTestId("bank-iban")).toBeNull();
    expect(registered()).toEqual([]);

    await fireEvent.press(screen.getByTestId("bank-start-bitcoin"));
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(await loadMerchantSettings(TEST_WALLET_ID)).toMatchObject({
      signUp: "done",
      bitcoinPercent: 100,
      payoutAccountId: null
    });
    expect(registered()).toEqual([]);
    // The date kept for the reminder, the transfer for the last screen of this run.
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBe(FROM);
    expect(toldBankTransfer(TEST_WALLET_ID)).toEqual({
      amount: "37.40",
      currency: "CHF",
      ibanLast4: "9012",
      retryAfter: FROM
    });
  });

  it("says a transfer whose amount is unsaid without one", async () => {
    await openBankStep();
    answers({ ...TRANSFERRING, amount: null, currency: null });
    await submit();
    const callout = await screen.findByTestId("bank-release-transfer", {}, SLOW);
    expect(callout).toHaveTextContent(/Transfer of your old balance/);
    expect(screen.getByTestId("bank-release-transfer-text")).toHaveTextContent(
      /^Your previous Swiss\sBitcoin\sPay balance is being transferred to your IBAN ending in 9012\./
    );
  });

  it.each([
    ["unavailable", { status: "unavailable" }],
    ["a suspended account", 0]
  ])("sends %s to support, and starts in bitcoin without a reminder", async (_, body) => {
    const router = await openBankStep();
    if (body === 0)
      legacyV2.prepareAnswers = [{ status: 403, body: { error: "account_suspended" } }];
    else answers(body);
    await submit();
    expect(await screen.findByTestId("bank-release-support", {}, SLOW)).toHaveTextContent(
      /Contact support.*Our team needs to check your old Swiss\sBitcoin\sPay account/
    );
    expect(screen.getByTestId("bank-release-contact")).toHaveTextContent(/Contact support$/);
    expect(registered()).toEqual([]);
    await fireEvent.press(screen.getByTestId("bank-start-bitcoin"));
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(await loadMerchantSettings(TEST_WALLET_ID)).toMatchObject({
      bitcoinPercent: 100,
      payoutAccountId: null
    });
    await expect(readBankRelease(TEST_WALLET_ID)).resolves.toBeNull();
  });

  it.each([
    ["no answer", 503, /Your old account could not be checked\. Check your connection/],
    ["an answer out of shape", { status: "done" }, /Your old account could not be checked/],
    ["a refusal of the network", "blocked", /refuses the connection from your network/]
  ])("says %s, registers nothing, and tries again", async (_, body, text) => {
    const router = await openBankStep();
    if (body === "blocked") legacyV2.blockedPaths.add(PREPARE);
    else answers(body);
    await submit();
    expect(await screen.findByTestId("bank-release-failure", {}, SLOW)).toHaveTextContent(text);
    expect(screen.getByTestId("bank-iban")).toBeTruthy();
    expect(registered()).toEqual([]);

    legacyV2.blockedPaths.clear();
    answers({ status: "none" });
    await submit();
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(registered()).toHaveLength(1);
  });

  it("says the check while it runs, and to try again later after a minute of pending", async () => {
    await openBankStep();
    answers({ status: "pending" });
    const release = hold(PREPARE);
    const realNow = Date.now;
    let offset = 0;
    jest.spyOn(Date, "now").mockImplementation(() => realNow() + offset);
    await submit();
    expect(await screen.findByTestId("bank-release-checking", {}, SLOW)).toHaveTextContent(
      /Checking your old account…$/
    );
    expect(screen.getByTestId("bank-iban")).toBeDisabled();
    // A minute passes during the answer.
    offset = RELEASE_POLL_LIMIT_MS;
    await act(async () => release());
    expect(await screen.findByTestId("bank-release-failure", {}, SLOW)).toHaveTextContent(
      /Your old account is finishing an operation\. Try again in a few minutes\.$/
    );
    expect(registered()).toEqual([]);
  });

  it("asks the v2 password after a restart, then releases the IBAN at once", async () => {
    acceptPassword("carol@example.com", "secret-1");
    const router = await openBankStep({ session: false });
    answers({ status: "released" });
    await submit();
    const sheet = await screen.findByTestId(
      "bank-release-sheet",
      { includeHiddenElements: true },
      SLOW
    );
    // Measured (Jest has no layout): the panel shows.
    await fireEvent(sheet, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 560 } }
    });
    expect(
      await screen.findByText(
        "To release your IBAN, log in to your old account one last time.",
        {},
        SLOW
      )
    ).toBeTruthy();
    expect(prepareCalls()).toHaveLength(0);
    await fireEvent.changeText(screen.getByTestId("bank-release-email"), "carol@example.com");
    await fireEvent.changeText(screen.getByTestId("bank-release-password"), "secret-1");
    await fireEvent.press(screen.getByTestId("bank-release-submit"));
    await waitFor(() => expect(router.getPathname()).toBe("/pos"), SLOW);
    expect(prepareCalls()).toHaveLength(1);
    expect(registered()).toHaveLength(1);
    // That session froze the v2 account, then copied its history (late-freeze.ts).
    await waitFor(() => expect(legacyV2.loggedOut).toHaveLength(1), SLOW);
    expect(legacyV2.migratedTo).toBe("sattleme02c6047f94@breez.tips");
  });
});
