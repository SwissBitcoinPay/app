import "@/i18n";

import { Stack, router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import { closeAccount } from "@/features/account/session";
import { PasskeyCheckSetting } from "@/features/settings/PasskeyCheckSetting";
import { PasskeyError } from "@/lib/breez/errors";
import { passkeysReady, preparePasskeys, signInWithPasskey } from "@/lib/breez/passkey";
import type { PasskeyWallet } from "@/lib/breez/passkey";

import { OTHER_TEST_MNEMONIC, openMerchantAccount, testSeed } from "../../jest/account";

// The passkey prompt is the test's.
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));

const signIn = jest.mocked(signInWithPasskey);
const OPENS: PasskeyWallet = { seed: testSeed(), credentialId: null, userHandle: null };

const open = () =>
  renderRouter(
    { _layout: () => <Stack />, index: PasskeyCheckSetting, advanced: () => null },
    { initialUrl: "/" }
  );
const press = () => fireEvent.press(screen.getByTestId("passkey-check"));
const loading = () =>
  Boolean(screen.getByTestId("passkey-check").props.accessibilityState?.disabled);

/** A prompt left open: the function that answers it. */
function pendingPrompt(): (wallet: PasskeyWallet) => void {
  let answer!: (wallet: PasskeyWallet) => void;
  signIn.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  return (wallet) => answer(wallet);
}

beforeEach(async () => {
  closeAccount();
  signIn.mockReset().mockResolvedValue(OPENS);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await openMerchantAccount();
});

afterEach(() => {
  closeAccount();
  jest.restoreAllMocks();
});

describe('"Check a passkey"', () => {
  it("asks once for a double tap, waits, then says that the passkey opens the account", async () => {
    const answer = pendingPrompt();
    await open();
    expect(loading()).toBe(false);
    await press();
    await press();
    expect(loading()).toBe(true);
    expect(signIn).toHaveBeenCalledTimes(1);

    await act(async () => answer(OPENS));
    expect(await screen.findByText("This passkey opens this account")).toBeTruthy();
    expect(loading()).toBe(false);
  });

  it("says that another passkey does not open it, until the next tap", async () => {
    signIn.mockResolvedValueOnce({ ...OPENS, seed: testSeed(OTHER_TEST_MNEMONIC) });
    await open();
    await press();
    expect(await screen.findByText("This passkey does not open this account")).toBeTruthy();

    const answer = pendingPrompt();
    await press();
    expect(screen.queryByTestId("passkey-check-result")).toBeNull();
    await act(async () => answer(OPENS));
    expect(await screen.findByTestId("passkey-check-result")).toBeTruthy();
  });

  it("says that a copy of the account's passkey is incomplete, and to keep the old one", async () => {
    const credentialId = new Uint8Array([1, 2, 3, 4]).buffer;
    const session = jest.requireActual<typeof import("@/features/account/session")>(
      "@/features/account/session"
    );
    jest.spyOn(session, "getAccountCredentialId").mockReturnValue(credentialId);
    signIn.mockResolvedValueOnce({ ...OPENS, seed: testSeed(OTHER_TEST_MNEMONIC), credentialId });
    await open();
    await press();
    expect(await screen.findByText("Incomplete copy")).toBeTruthy();
    expect(screen.getByText(/Keep the old passkey\.$/)).toBeTruthy();
  });

  it("says that a password manager is not compatible, and nothing for a dismissed prompt", async () => {
    signIn.mockRejectedValueOnce(new PasskeyError("prfUnsupported", "No PRF"));
    await open();
    await press();
    expect(await screen.findByText(/Your password manager is not compatible/)).toBeTruthy();

    signIn.mockRejectedValueOnce(new PasskeyError("cancelled", "Dismissed"));
    await press();
    await waitFor(() => expect(loading()).toBe(false));
    expect(screen.queryByTestId("passkey-check-result")).toBeNull();
  });

  it("forgets the result once the screen is left, or the account closed", async () => {
    await open();
    await press();
    await screen.findByTestId("passkey-check-result");
    await act(async () => router.push("/advanced"));
    await act(async () => router.back());
    expect(screen.queryByTestId("passkey-check-result")).toBeNull();

    await press();
    await screen.findByTestId("passkey-check-result");
    await act(async () => closeAccount());
    expect(screen.queryByTestId("passkey-check-result")).toBeNull();
  });

  it("shows nothing of an answer that comes after the screen was left", async () => {
    const answer = pendingPrompt();
    await open();
    await press();
    await act(async () => router.push("/advanced"));
    await act(async () => router.back());
    await act(async () => answer(OPENS));
    await waitFor(() => expect(loading()).toBe(false));
    expect(screen.queryByTestId("passkey-check-result")).toBeNull();
  });

  it("cannot be tapped until the passkeys are ready (web)", async () => {
    let ready!: () => void;
    jest.mocked(passkeysReady).mockReturnValueOnce(false);
    jest
      .mocked(preparePasskeys)
      .mockImplementationOnce(() => new Promise<void>((resolve) => (ready = resolve)));
    await open();
    expect(loading()).toBe(true);
    await act(async () => ready());
    expect(loading()).toBe(false);
  });
});
