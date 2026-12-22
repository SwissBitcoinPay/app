import "@/i18n";

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { View } from "react-native";

import * as AccountSession from "@/features/account/session";
import {
  checkLegacyWallet,
  subscribeLegacyTransfers,
  transferLegacyWallet,
  type LegacyTransferOutcome,
  type LegacyTransferProgress
} from "@/features/migration/transfer";
import { LONG_TRANSFER_MS } from "@/features/migration/useLegacyTransfer";
import { useLegacyWalletNotice } from "@/features/migration/useLegacyWalletNotice";
import { noteLegacyWalletOwner } from "@/features/migration/wallet-owner";
import { heldForMs } from "@/lib/activity";
import { LEGACY_KEYS } from "@/lib/legacy-v2/data";
import { legacyAccountKey, legacyWatchKey } from "@/lib/legacy-v2/wallet";
import { saveLegacyWatch } from "@/lib/legacy-v2/watch-store";

import { TEST_WALLET_ID } from "../../jest/account";
import { putLegacyValue } from "../../jest/react-native-keychain";

/*
 * "Wallet"'s notice of the v2 wallet still on the phone (useLegacyWalletNotice): what the
 * v2 service paid it since the migration, and "Move". The look and the transfer are
 * migration-transfer.test.ts's.
 */

jest.mock("../features/migration/transfer", () => ({
  checkLegacyWallet: jest.fn(),
  transferLegacyWallet: jest.fn(),
  transferTypedWords: jest.fn(),
  typedLegacyWords: jest.fn(),
  subscribeLegacyTransfers: jest.fn(() => () => undefined),
  resetLegacyWalletCheck: jest.fn()
}));

const WORDS = "legal winner thank year wave sausage worth useful legal winner thank yellow";

function Notice({ enabled = true, open = async () => true }) {
  const notice: ReactNode = useLegacyWalletNotice({ enabled, currency: "CHF", openWallet: open });
  return <View testID="host">{notice}</View>;
}

beforeEach(() => {
  jest.mocked(checkLegacyWallet).mockResolvedValue({ status: "none" });
  jest.spyOn(AccountSession, "getAccountWalletId").mockReturnValue(TEST_WALLET_ID);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** The words the v2 app left on this phone, for the account that migrated here (wallet-owner.ts). */
async function putOwnWords() {
  putLegacyValue(LEGACY_KEYS.mnemonic, WORDS, true);
  await noteLegacyWalletOwner(TEST_WALLET_ID);
}

/** What a device keeps once the words were typed on it (another phone, the web app). */
async function watchTypedWallet() {
  const xpub = legacyWatchKey(await legacyAccountKey(WORDS.split(" ")));
  await saveLegacyWatch({ xpub, from: { 0: 3, 1: 0 }, checkedAt: 0 });
}

describe("useLegacyWalletNotice", () => {
  it("shows nothing without a v2 wallet on the phone, and never looks then", async () => {
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("host")).toBeTruthy());
    expect(screen.queryByTestId("legacy-wallet-notice")).toBeNull();
    expect(checkLegacyWallet).not.toHaveBeenCalled();
  });

  it("never shows the v2 app's words to another account than the one that migrated", async () => {
    // Another account noted (the phone given away after "Log out", a new account on it).
    putLegacyValue(LEGACY_KEYS.mnemonic, WORDS, true);
    await noteLegacyWalletOwner("03" + "ab".repeat(32));
    jest.mocked(checkLegacyWallet).mockResolvedValue({ status: "unchecked" });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("host")).toBeTruthy());
    await act(async () => undefined);
    expect(screen.queryByTestId("legacy-wallet-notice")).toBeNull();
    expect(checkLegacyWallet).not.toHaveBeenCalled();
    expect(transferLegacyWallet).not.toHaveBeenCalled();
  });

  it("looks only once the wallet's data shows", async () => {
    await putOwnWords();
    await render(<Notice enabled={false} />);
    expect(checkLegacyWallet).not.toHaveBeenCalled();
  });

  it("offers to move what the v2 service paid since, then says it is on its way", async () => {
    await putOwnWords();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 120_000n, waitingSats: 0n });
    jest.mocked(transferLegacyWallet).mockResolvedValue({
      status: "sent",
      txid: "b".repeat(64),
      outputSats: 119_000n,
      feeSats: 1_000n,
      waitingSats: 0n
    });
    const open = jest.fn(async () => true);
    await render(<Notice open={open} />);

    await waitFor(() => expect(screen.getByTestId("legacy-wallet-funds")).toBeTruthy());
    expect(screen.getByTestId("legacy-wallet-funds")).toHaveTextContent(
      /0\.0012 BTC is left on your old account, to move here\./
    );
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));

    await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
    expect(open).toHaveBeenCalledTimes(1);
    expect(transferLegacyWallet).toHaveBeenCalledWith(
      { title: "Open your old wallet", cancel: "Cancel" },
      expect.any(Function)
    );
  });

  it("says how far the transfer read, then waits for the explorer's pause and goes on", async () => {
    jest.useFakeTimers({ now: 1_790_000_000_000 });
    try {
      await putOwnWords();
      jest
        .mocked(checkLegacyWallet)
        .mockResolvedValue({ status: "funds", confirmedSats: 120_000n, waitingSats: 0n });
      let tell: (progress: LegacyTransferProgress) => void = () => undefined;
      let finish: (outcome: LegacyTransferOutcome) => void = () => undefined;
      jest.mocked(transferLegacyWallet).mockImplementation(async (_prompt, onProgress) => {
        tell = onProgress!;
        return new Promise((resolve) => {
          finish = resolve;
        });
      });
      await render(<Notice />);
      await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
      await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));

      // Reading: the title and its bar only, for the first seconds.
      await waitFor(() => expect(screen.getByTestId("migration-transfer-running")).toBeTruthy());
      const running = () => screen.getByTestId("migration-transfer-running");
      expect(running()).toHaveTextContent("Moving your money…");
      expect(screen.queryByTestId("migration-transfer-running-caption")).toBeNull();
      // No auto-lock meanwhile, within a bound.
      expect(heldForMs()).toBeGreaterThan(0);
      expect(heldForMs()).toBeLessThan(Infinity);
      await act(async () => tell({ read: 1_142, pause: null }));
      await act(async () => jest.advanceTimersByTime(LONG_TRANSFER_MS));
      expect(screen.getByTestId("migration-transfer-running-caption")).toHaveTextContent(
        // In the device's number format (en-CH here).
        /^1.142 addresses read\. This can take a few minutes\. Keep the app open\.$/
      );
      expect(running().props.accessibilityValue).toBeUndefined();

      // Paused: the time left, why, and that it goes on by itself (after the content's fade).
      const now = Date.now();
      await act(async () =>
        tell({ read: 1_142, pause: { since: now, until: now + 40_000, reason: "refused" } })
      );
      await act(async () => jest.advanceTimersByTime(200));
      expect(running()).toHaveTextContent(/Resuming in 0:40/);
      expect(screen.getByTestId("migration-transfer-running-paused")).toBeTruthy();
      expect(screen.getByTestId("migration-transfer-running-caption")).toHaveTextContent(
        "The service that reads your old wallet is very busy. Nothing has been sent. Keep the app open: reading resumes on its own."
      );
      expect(screen.queryByTestId("migration-transfer-retry")).toBeNull();
      await act(async () => jest.advanceTimersByTime(1_000));
      expect(running()).toHaveTextContent(/Resuming in 0:39/);
      expect(running().props.accessibilityValue).toEqual({ min: 0, max: 40, now: 1 });

      // Then the explorer does not answer: the same pause, its own reason.
      const later = Date.now();
      await act(async () =>
        tell({ read: 1_142, pause: { since: later, until: later + 5_000, reason: "silent" } })
      );
      expect(running()).toHaveTextContent(/Resuming in 0:05/);
      expect(screen.getByTestId("migration-transfer-running-caption")).toHaveTextContent(
        "The service that reads your old wallet is not answering for now. Keep the app open: it tries again on its own."
      );

      // Over: reading again, then the outcome.
      await act(async () => tell({ read: 1_150, pause: null }));
      await act(async () => jest.advanceTimersByTime(200));
      expect(running()).toHaveTextContent(/1.150 addresses read/);
      await act(async () =>
        finish({
          status: "sent",
          txid: "b".repeat(64),
          outputSats: 119_000n,
          feeSats: 1_000n,
          waitingSats: 0n
        })
      );
      await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
      expect(heldForMs()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it("offers to look on a phone whose v2 wallet was never looked at with its words", async () => {
    await putOwnWords();
    jest.mocked(checkLegacyWallet).mockResolvedValue({ status: "unchecked" });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-unchecked")).toBeTruthy());
    expect(screen.getByTestId("legacy-wallet-transfer")).toHaveTextContent(/Check and move/);
  });

  it("says money on its way to the v2 wallet, which nothing can move yet", async () => {
    await putOwnWords();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 0n, waitingSats: 5_000n });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-incoming")).toBeTruthy());
    expect(screen.queryByTestId("legacy-wallet-transfer")).toBeNull();
  });

  it("never transfers when the account's wallet did not open", async () => {
    await putOwnWords();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 9_000n, waitingSats: 0n });
    await render(<Notice open={async () => false} />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-failed")).toBeTruthy());
    expect(transferLegacyWallet).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, /Check your connection/],
    ["explorer", /is unavailable for now\. Nothing has been sent\./],
    ["unconfirmed", /We could not confirm that your money was sent\./]
  ] as const)("says why a transfer failed (%s), and tries it again", async (reason, text) => {
    await putOwnWords();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 9_000n, waitingSats: 0n });
    jest.mocked(transferLegacyWallet).mockClear().mockResolvedValue({ status: "failed", reason });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    await waitFor(() =>
      expect(screen.getByTestId("migration-transfer-failed")).toHaveTextContent(text)
    );
    await fireEvent.press(screen.getByTestId("migration-transfer-retry"));
    await waitFor(() => expect(transferLegacyWallet).toHaveBeenCalledTimes(2));
  });

  it("leads to the words' screen for a wallet watched without its words on the device", async () => {
    await watchTypedWallet();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 30_000n, waitingSats: 0n });
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    const open = jest.fn(async () => true);
    await render(<Notice open={open} />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-funds")).toBeTruthy());

    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    expect(push).toHaveBeenCalledWith("/migration/words");
    // Nothing asked of this device: its keychain holds no words.
    expect(transferLegacyWallet).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it("offers the words' screen when the phone cannot open its words", async () => {
    await putOwnWords();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 30_000n, waitingSats: 0n });
    jest.mocked(transferLegacyWallet).mockResolvedValue({ status: "unreadable" });
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-type-words")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("migration-transfer-type-words"));
    expect(push).toHaveBeenCalledWith("/migration/words");
    push.mockRestore();
  });

  /** The listeners of transfers (the notice's and its transfer's), called as transfer.ts does. */
  function followTransfers() {
    const listeners: ((outcome: LegacyTransferOutcome) => void)[] = [];
    jest.mocked(subscribeLegacyTransfers).mockImplementation((listener) => {
      listeners.push(listener);
      return () => undefined;
    });
    return (outcome: LegacyTransferOutcome) =>
      act(async () => {
        for (const listener of listeners) listener(outcome);
      });
  }

  it("shows what the words typed moved, never its own older outcome, and looks again", async () => {
    await putOwnWords();
    const transferred = followTransfers();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValueOnce({ status: "funds", confirmedSats: 30_000n, waitingSats: 0n })
      .mockResolvedValue({ status: "none" });
    jest.mocked(transferLegacyWallet).mockResolvedValue({ status: "unreadable" });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-unreadable")).toBeTruthy());

    // "Type my 12 words", over this screen, moved the money.
    await transferred({
      status: "sent",
      txid: "c".repeat(64),
      outputSats: 29_000n,
      feeSats: 1_000n,
      waitingSats: 0n
    });
    await waitFor(() => expect(screen.getByTestId("migration-transfer-sent")).toBeTruthy());
    expect(screen.queryByTestId("migration-transfer-unreadable")).toBeNull();
    await waitFor(() => expect(checkLegacyWallet).toHaveBeenCalledTimes(2));
  });

  it("keeps its own outcome when the words typed moved nothing", async () => {
    await putOwnWords();
    const transferred = followTransfers();
    jest
      .mocked(checkLegacyWallet)
      .mockResolvedValue({ status: "funds", confirmedSats: 30_000n, waitingSats: 0n });
    jest.mocked(transferLegacyWallet).mockResolvedValue({ status: "unreadable" });
    await render(<Notice />);
    await waitFor(() => expect(screen.getByTestId("legacy-wallet-transfer")).toBeTruthy());
    await fireEvent.press(screen.getByTestId("legacy-wallet-transfer"));
    await waitFor(() => expect(screen.getByTestId("migration-transfer-unreadable")).toBeTruthy());

    await transferred({ status: "failed" });
    await transferred({ status: "unused" });
    expect(screen.getByTestId("migration-transfer-unreadable")).toBeTruthy();
  });
});
