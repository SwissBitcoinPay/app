import {
  closeAccount,
  getAccountSettings,
  getAccountTeamKeys,
  whenAccountSynced,
  whenBackedUp
} from "@/features/account/session";
import { resetVerifiedEvents } from "@/lib/nostr/event";
import { nostrWork, resetNostrWork } from "@/lib/nostr/work";
import { deriveRosterKeys } from "@/lib/team/keys";

import { openMerchantAccount, reopenAccount } from "../../jest/account";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

beforeEach(() => {
  fileSystem.resetFileSystem();
  relays.resetRelays();
});
afterEach(() => closeAccount());

/** What an unlock computes: the account opened from the device, its backup read on the relays. */
async function unlock() {
  resetNostrWork();
  await reopenAccount();
  await whenAccountSynced();
  deriveRosterKeys(getAccountTeamKeys()!);
  const { checked, known, publicKeys, knownPublicKeys } = nostrWork();
  closeAccount();
  return { checked, known, publicKeys, knownPublicKeys };
}

describe("a second unlock without closing the app", () => {
  it("checks no signature and computes no public key again", async () => {
    await openMerchantAccount();
    await expect(whenBackedUp(getAccountSettings()!)).resolves.toBe("published");
    closeAccount();
    // As after a restart: the backup was not signed by this run of the app.
    resetVerifiedEvents();

    const first = await unlock();
    expect(first.checked).toBeGreaterThan(0);

    const second = await unlock();
    expect(second).toMatchObject({ checked: 0, publicKeys: 0 });
    // The same answers, taken as known: nothing was left unread.
    expect(second.known).toBe(first.checked + first.known);
    expect(second.knownPublicKeys).toBeGreaterThan(0);
  });
});
