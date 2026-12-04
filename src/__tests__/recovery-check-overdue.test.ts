import "@/i18n";

import { closeAccount, getAccountSettings, updateAccount } from "@/features/account/session";
import { confirmAccountPasskey } from "@/features/account/wallet-access";
import {
  RECOVERY_CHECK_INTERVAL,
  RECOVERY_CHECK_WINDOW,
  verifiedCheck
} from "@/features/recovery-check/policy";
import { spreadRecoveryCheck } from "@/features/recovery-check/spread";
import { applyToThisDevice } from "@/features/settings/account-settings";
import { signInWithPasskey } from "@/lib/breez/passkey";
import { nowUnix } from "@/lib/clock";
import { loadTerminalOptions } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openMerchantAccount, testSeed } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * Past the deadline of the check of the 12 words, the account's takings are suspended, never what
 * it sends: a payment that asks the passkey asks it as ever. The owner's device keeps the deadline
 * with its point of sale's options (till mode too), and a check of the words moves it at once.
 * The point of sale itself: pos-flow.test.tsx; the employees' devices: membership-sync.test.ts;
 * invoices: invoices-service.test.ts.
 */

jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const signIn = jest.mocked(signInWithPasskey);

const DAY = 86_400;

/** A first check that became due `days` days ago, never done. */
function dueFor(days: number) {
  const since = nowUnix() - days * DAY;
  return { recoveryCheck: { verifiedAt: null, dueSince: since, aboveThresholdAt: since } };
}

/** The deadline this device's point of sale holds, null for none. */
async function deviceDeadline(): Promise<number | null> {
  return (await loadTerminalOptions())?.suspendedFrom ?? null;
}

beforeEach(async () => {
  fileSystem.resetFileSystem();
  relays.resetRelays();
  closeAccount();
  signIn.mockReset().mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await openMerchantAccount();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("a payment sent past the deadline", () => {
  it("asks the passkey as ever, and leaves", async () => {
    await updateAccount(dueFor(45));

    await expect(confirmAccountPasskey({ accountWallet: false })).resolves.toBeUndefined();
    expect(signIn).toHaveBeenCalledTimes(1);
  });
});

describe("the owner's device", () => {
  it("keeps no deadline for an account never seen above the threshold, checked or not", async () => {
    await updateAccount({ recoveryCheck: { verifiedAt: nowUnix(), dueSince: null } });

    await applyToThisDevice(getAccountSettings()!);

    expect(await deviceDeadline()).toBeNull();
  });

  it("keeps the deadline with its point of sale's options, the account closed too", async () => {
    await updateAccount(dueFor(3));
    await applyToThisDevice(getAccountSettings()!);
    const deadline = nowUnix() - 3 * DAY + RECOVERY_CHECK_WINDOW;

    closeAccount();

    // Till mode: the point of sale stops at that time on its own.
    expect(await deviceDeadline()).toBe(deadline);
    expect((await loadTerminalOptions())?.account).toBe(TEST_WALLET_ID);
  });

  it("takes the next deadline as soon as the words are checked, the takings back at once", async () => {
    await updateAccount(dueFor(45));
    await applyToThisDevice(getAccountSettings()!);
    expect(await deviceDeadline()).toBeLessThanOrEqual(nowUnix());

    const at = nowUnix();
    await updateAccount((settings) => ({
      recoveryCheck: verifiedCheck(settings.recoveryCheck, at)
    }));
    await spreadRecoveryCheck();

    expect(await deviceDeadline()).toBe(at + RECOVERY_CHECK_INTERVAL);
  });
});
