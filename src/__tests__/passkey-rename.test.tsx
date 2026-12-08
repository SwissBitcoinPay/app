import "@/i18n";

import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";

import {
  canRenameUnknownPasskey,
  renameUnknownAccountPasskey
} from "@/features/account/passkey-name";
import {
  closeAccount,
  getAccountSettings,
  openAccount,
  updateAccount
} from "@/features/account/session";
import { NotificationsProvider } from "@/features/notifications/NotificationsProvider";
import { changeBusinessName } from "@/features/settings/account-settings";
import { IdentityRubric } from "@/features/settings/OwnerRubrics";
import { readLog } from "@/lib/log/log";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";
import {
  PASSKEY_USER_HANDLE,
  answerPasskeyPrompts,
  answerPasskeySignals,
  dismissedPrompt,
  passkeyPrompts,
  passkeySignals,
  setPasskeySignalSupported
} from "../../jest/passkey-signal";

// A build made with PASSKEY_RP_ID: Jest's app config has none.
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { passkeyRpId: "passkeys.example.com" } } }
}));

/** What a refused rename logs: the code's own text. */
const RENAME_FAILED = "Renaming the account's passkey failed";

/** A fictitious user handle: the Breez SDK draws 16 random bytes. */
const HANDLE = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";

/** Lets the renames started in the background run until `count` reports were given. */
async function waitForSignals(count: number) {
  for (let turn = 0; turn < 100 && passkeySignals().length < count; turn++) {
    await Promise.resolve();
  }
  expect(passkeySignals()).toHaveLength(count);
}

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  // The failures the app logs are read from its journal (readLog), not the console.
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

describe("Business name", () => {
  it("renames the account's passkey after the business, where the account knows its handle", async () => {
    await openTestAccount({ usage: "merchant", signUp: "done", passkeyUserHandle: HANDLE });

    await changeBusinessName("  Fine Bakery  ");

    await waitForSignals(1);
    expect(passkeySignals()).toEqual([
      { rpId: "passkeys.example.com", userHandle: HANDLE, name: "Fine Bakery" }
    ]);
  });

  it("keeps the business's new name when the platform refuses the rename, and logs it", async () => {
    await openTestAccount({ usage: "merchant", signUp: "done", passkeyUserHandle: HANDLE });
    answerPasskeySignals(() => Promise.reject(new Error("Refused")));

    await expect(changeBusinessName("Fine Bakery")).resolves.toMatchObject({
      businessName: "Fine Bakery"
    });

    await waitForSignals(1);
    const logged = () => readLog().entries.map((entry) => entry.event);
    for (let turn = 0; turn < 100 && !logged().includes(RENAME_FAILED); turn++) {
      await Promise.resolve();
    }
    expect(logged()).toContain(RENAME_FAILED);
    expect(getAccountSettings()?.businessName).toBe("Fine Bakery");
  });

  it("renames after the latest name, on each change", async () => {
    await openTestAccount({ usage: "merchant", signUp: "done" });
    await updateAccount({ passkeyUserHandle: HANDLE });

    await changeBusinessName("Fine Bakery");
    await waitForSignals(1);
    await changeBusinessName("Fine Bakery & Co");
    await waitForSignals(2);

    expect(passkeySignals().map((signal) => signal.name)).toEqual([
      "Fine Bakery",
      "Fine Bakery & Co"
    ]);
  });
});

/** The id of the passkey that opened the account, fictitious. */
const CREDENTIAL = new Uint8Array([0xc0, 0xff, 0xee, 0x01]).buffer;

/**
 * A merchant's account created before its settings kept the passkey's user handle, opened by the
 * passkey `credentialId` (none: a platform that did not name it).
 */
async function openOlderAccount(credentialId: ArrayBuffer | null = CREDENTIAL) {
  await openAccount({
    seed: testSeed(),
    walletId: TEST_WALLET_ID,
    credentialId,
    created: true,
    detect: async () => ({ payoutCurrency: "CHF", detectedCountry: "CH" }),
    businessNameWord: "Merchant"
  });
  await updateAccount({ usage: "merchant", signUp: "done" });
  expect(getAccountSettings()?.passkeyUserHandle).toBeNull();
}

describe("an account that does not know its passkey's user handle", () => {
  it("reads it once with that passkey's prompt, keeps it, then renames the passkey", async () => {
    await openOlderAccount();
    await changeBusinessName("Fine Bakery");
    // Nothing reported without the handle.
    expect(passkeySignals()).toEqual([]);
    expect(canRenameUnknownPasskey()).toBe(true);

    await expect(renameUnknownAccountPasskey()).resolves.toBe("sent");

    expect(passkeyPrompts()).toEqual([
      expect.objectContaining({ rpId: "passkeys.example.com", credentialId: "c0ffee01" })
    ]);
    expect(getAccountSettings()?.passkeyUserHandle).toBe(PASSKEY_USER_HANDLE);
    expect(passkeySignals()).toEqual([
      { rpId: "passkeys.example.com", userHandle: PASSKEY_USER_HANDLE, name: "Fine Bakery" }
    ]);
    // Known from now on: the next rename asks nothing.
    expect(canRenameUnknownPasskey()).toBe(false);
    await changeBusinessName("Fine Bakery & Co");
    await waitForSignals(2);
    expect(passkeyPrompts()).toHaveLength(1);
  });

  it("writes nothing when another device kept the handle during the prompt", async () => {
    await openOlderAccount();
    await changeBusinessName("Fine Bakery");
    let keptAt: number | undefined;
    answerPasskeyPrompts(async (prompt) => {
      // Another of the owner's devices, through the backup: the same passkey's handle.
      keptAt = (await updateAccount({ passkeyUserHandle: PASSKEY_USER_HANDLE })).updatedAt;
      return { credentialId: prompt.credentialId, userHandle: PASSKEY_USER_HANDLE };
    });

    await expect(renameUnknownAccountPasskey()).resolves.toBe("sent");

    expect(getAccountSettings()?.updatedAt).toBe(keptAt);
    expect(passkeySignals()).toHaveLength(1);
  });

  it("keeps nothing and sends nothing when the prompt is dismissed, and logs nothing", async () => {
    await openOlderAccount();
    answerPasskeyPrompts(() => Promise.reject(dismissedPrompt()));

    await expect(renameUnknownAccountPasskey()).resolves.toBe("cancelled");

    expect(getAccountSettings()?.passkeyUserHandle).toBeNull();
    expect(passkeySignals()).toEqual([]);
    expect(readLog().entries).toEqual([]);
  });

  it("keeps no handle of another passkey, nor none at all, and logs it", async () => {
    await openOlderAccount();
    answerPasskeyPrompts(async () => ({
      credentialId: "0badbeef",
      userHandle: PASSKEY_USER_HANDLE
    }));
    await expect(renameUnknownAccountPasskey()).resolves.toBe("failed");

    answerPasskeyPrompts(async (prompt) => ({ credentialId: prompt.credentialId }));
    await expect(renameUnknownAccountPasskey()).resolves.toBe("failed");

    expect(getAccountSettings()?.passkeyUserHandle).toBeNull();
    expect(passkeySignals()).toEqual([]);
    expect(readLog().entries.map((entry) => entry.event)).toEqual([
      "Reading the account passkey's user handle failed",
      "The account's passkey gave no user handle the settings can keep"
    ]);
  });

  it("is never offered without the passkey's id, nor where the OS cannot rename it", async () => {
    await openOlderAccount(null);
    expect(canRenameUnknownPasskey()).toBe(false);
    await expect(renameUnknownAccountPasskey()).resolves.toBe("unknownPasskey");
    expect(passkeyPrompts()).toEqual([]);

    await openOlderAccount();
    setPasskeySignalSupported(false);
    expect(canRenameUnknownPasskey()).toBe(false);
  });
});

describe("Business name, on an account that does not know its passkey's user handle", () => {
  async function renameInScreen(name: string) {
    await render(
      <NotificationsProvider>
        <IdentityRubric settings={getAccountSettings()!} />
      </NotificationsProvider>
    );
    const field = screen.getByTestId("business-name-field");
    await fireEvent.changeText(field, name);
    await fireEvent(field, "submitEditing");
    expect(await screen.findByText("Name saved")).toBeTruthy();
  }

  it("offers to rename the passkey too, with one prompt", async () => {
    await openOlderAccount();
    await renameInScreen("Fine Bakery");

    expect(await screen.findByText("Rename your passkey too?")).toBeTruthy();
    expect(
      screen.getByText(
        "Your password manager can also give your passkey this name: “Fine Bakery”. Confirm with your passkey, just this once."
      )
    ).toBeTruthy();
    await fireEvent.press(screen.getByTestId("passkey-rename-confirm"));

    expect(await screen.findByText("New name sent")).toBeTruthy();
    expect(passkeySignals()).toEqual([
      { rpId: "passkeys.example.com", userHandle: PASSKEY_USER_HANDLE, name: "Fine Bakery" }
    ]);
    await waitFor(() => expect(screen.queryByTestId("passkey-rename-dialog")).toBeNull());
  });

  it("asks nothing when the merchant chooses later", async () => {
    await openOlderAccount();
    await renameInScreen("Fine Bakery");

    await fireEvent.press(await screen.findByText("Later"));

    await waitFor(() => expect(screen.queryByTestId("passkey-rename-dialog")).toBeNull());
    expect(passkeyPrompts()).toEqual([]);
    expect(passkeySignals()).toEqual([]);
  });

  it("says so when the prompt fails, the business keeping its name", async () => {
    await openOlderAccount();
    answerPasskeyPrompts(() => Promise.reject(new Error("Failed")));
    await renameInScreen("Fine Bakery");

    await fireEvent.press(await screen.findByTestId("passkey-rename-confirm"));

    expect(await screen.findByText("The passkey could not be renamed")).toBeTruthy();
    expect(getAccountSettings()?.businessName).toBe("Fine Bakery");
  });

  it("offers nothing to an account that knows its passkey's handle: it is renamed at once", async () => {
    await openTestAccount({ usage: "merchant", signUp: "done", passkeyUserHandle: HANDLE });
    await renameInScreen("Fine Bakery");

    await waitForSignals(1);
    expect(screen.queryByTestId("passkey-rename-dialog")).toBeNull();
    expect(passkeyPrompts()).toEqual([]);
  });
});
