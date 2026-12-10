import { DEFAULT_RELAYS, FORMER_DEFAULT_RELAYS } from "@/config/relays";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  openAccount
} from "@/features/account/session";
import { addArticle, loadCatalog, refreshCatalogEpoch } from "@/features/catalog/catalog";
import {
  defaultDueDate,
  loadInvoices,
  saveDraft,
  type InvoiceForm
} from "@/features/invoices/invoices";
import {
  loadDeviceRelays,
  resetDeviceRelays,
  saveDeviceRelays
} from "@/features/relays/device-relays";
import { followRelaysMove } from "@/features/relays/moved-notice";
import {
  RETIRED_RETRY_MS,
  replaceRetiredRelaysInBackground
} from "@/features/relays/retired-relays";
import { changeRelays, replaceAccountRetiredRelays } from "@/features/settings/account-settings";
import {
  joinTeam,
  previewInvite,
  resetMembershipCache,
  syncMembership
} from "@/features/team/member";
import * as owner from "@/features/team/owner";
import { createIntegration, inviteEmployee } from "@/features/team/owner";
import { resetOwnerDeviceCache } from "@/features/team/owner-device";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { deriveBackupKeys } from "@/lib/backup/keys";
import { fetchBackup } from "@/lib/backup/settings-backup";
import { walletSecret } from "@/lib/breez/seed";
import { readLog, resetLog } from "@/lib/log/log";
import { currentRelays } from "@/lib/relays/current";
import { chosenRelays } from "@/lib/relays/retired";
import { deriveIntegrationKeys } from "@/lib/integrations/keys";
import { fetchChannel } from "@/lib/team/channel";
import { inviteLinkOf } from "@/lib/team/invite";
import {
  deriveTeamKeys,
  integrationSecretKey,
  ownerDeviceSecret,
  ownerDevicesSecret,
  type TeamKeys
} from "@/lib/team/keys";
import { saveOwnerDeviceRecord } from "@/lib/team/owner-device-store";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";
import type { OwnerTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { bytesToHex } from "@noble/hashes/utils.js";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import { publishMember, rosterOn } from "../../jest/roster";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf, minorityOf } from "../../jest/relay-lists";

/*
 * An account still on the default list of the versions before (FORMER_DEFAULT_RELAYS), exactly:
 * moved to DEFAULT_RELAYS by itself at its opening on one of the owner's devices, as the relays
 * sattle.me retired are replaced (src/features/relays/retired-relays.ts), its records and its team
 * following. A list the merchant chose stays.
 */

jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn()
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../config/team", () => ({
  ...jest.requireActual("../config/team"),
  getInviteOrigin: () => "https://web.example"
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

/** The relays DEFAULT_RELAYS adds to the former list. */
const ADDED = DEFAULT_RELAYS.filter((relay) => !FORMER_DEFAULT_RELAYS.includes(relay));
/** The relays of the former list DEFAULT_RELAYS keeps. */
const KEPT = DEFAULT_RELAYS.filter((relay) => FORMER_DEFAULT_RELAYS.includes(relay));
/** DEFAULT_RELAYS of the versions before the relays sattle.me retired (3.0.3 and before). */
const RETIRING_DEFAULT_RELAYS = [
  "wss://relay.nostr.net",
  "wss://nostr.oxtr.dev",
  "wss://relay.coinos.io",
  "wss://relay.nostrfeed.com",
  "wss://no.str.cr"
];
const OWN = "wss://relay.bakery.example";
const ADDRESS = "sattleme02c6047f94@breez.tips";
const DAY = 24 * 3600;

const team = (): TeamKeys => deriveTeamKeys(walletSecret(testSeed()));

jest.setTimeout(20_000);

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  secureStore.resetSecureStore();
  resetLog();
  resetDeviceRelays();
  resetTerminalProfileCache();
  resetMembershipCache();
  resetOwnerDeviceCache();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  // The next try of a move that failed: never after the test.
  closeAccount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("an account on the default list of the versions before", () => {
  it("moves to the default list at its opening, without a word, its records with it", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    expect(getAccountSettings()?.relays).toEqual(FORMER_DEFAULT_RELAYS);
    await inviteEmployee("Alice");
    await saveDraft(invoiceForm(), null, []);
    const draft = { description: "", priceMinor: 350, photo: null, barcode: null };
    await addArticle({ ...draft, name: "Mineral water" }, 0, await refreshCatalogEpoch());

    await replaceRetiredRelaysInBackground();

    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    expect(moveJournal()).toEqual([STARTED, DONE]);
    // Nothing left to do at the next opening.
    await expect(replaceAccountRetiredRelays()).resolves.toBeNull();
    // Every relay of the former list out of reach but one: a majority of the new list, with the
    // relays it adds, still gives the account's backup, team, invoices and articles.
    for (const relay of minorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    expect(minorityOf(DEFAULT_RELAYS).every((relay) => FORMER_DEFAULT_RELAYS.includes(relay))).toBe(
      true
    );
    const backup = await fetchBackup(
      deriveBackupKeys(walletSecret(testSeed())),
      DEFAULT_RELAYS,
      1000
    );
    expect(backup.newest?.relays).toEqual(DEFAULT_RELAYS);
    expect((await rosterOn(team(), DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ name: "Alice" })
    ]);
    expect((await loadInvoices()).invoices).toEqual([expect.objectContaining({ status: "draft" })]);
    // The articles follow once the change is saved, in the background.
    await waitForAsync(
      async () => (await loadCatalog()).articles.map(({ name }) => name),
      ["Mineral water"]
    );
  });

  it("is reached in one change from the list before the relays sattle.me retired", async () => {
    await saveDeviceRelays(RETIRING_DEFAULT_RELAYS);
    await ownerDevice();
    const moves = jest.spyOn(owner, "moveTeam");

    await replaceRetiredRelaysInBackground();

    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // One move of the team, one change of relays its integrations follow.
    expect(moves).toHaveBeenCalledTimes(1);
    expect(moves.mock.calls[0]![0]).toEqual(DEFAULT_RELAYS);
    expect(moveJournal()).toEqual([STARTED, DONE]);
  });

  it("moves nothing while no majority of the default list answers, and is tried again", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    // The relays added and one of the former out of reach: a majority of the former list answers,
    // fewer than a majority of the new one.
    const down = [...ADDED, FORMER_DEFAULT_RELAYS[0]!];
    for (const relay of down) relays.unreachable.add(relay);
    useFakeClock();
    await settle(replaceRetiredRelaysInBackground());
    expect(getAccountSettings()?.relays).toEqual(FORMER_DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(FORMER_DEFAULT_RELAYS);
    expect(moveJournal()).toEqual([failed("No majority of the new relays answered")]);
    // Back: the next try, a minute later, moves the account, still open.
    for (const relay of down) relays.unreachable.delete(relay);
    await advanceUntil(() => sameList(getAccountSettings()?.relays, DEFAULT_RELAYS), 1000);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    expect(Date.now()).toBeGreaterThanOrEqual(RETIRED_RETRY_MS);
  });

  it("moves with its old records, which the relays added take", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    // An employee's record of 200 days ago, on every relay of the former list.
    const since = Math.floor(Date.now() / 1000) - 200 * DAY;
    const bob = { id: "cd".repeat(16), name: "Bob", role: "employee" as const, invitedAt: since };
    await publishMember(team(), bob, { relays: FORMER_DEFAULT_RELAYS, createdAt: since });
    // As measured: nostr.mom takes a copy 45 days old, not 60; the relays added 400 days.
    relays.maxEventAge.set("wss://nostr.mom", 45 * DAY);

    await replaceRetiredRelaysInBackground();

    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // The former relays the new list keeps are not a majority of it: the relays added hold it.
    expect(KEPT.length).toBeLessThan(majorityOf(DEFAULT_RELAYS).length);
    expect((await rosterOn(team(), ADDED)).active).toEqual([
      expect.objectContaining({ id: bob.id })
    ]);
    expect((await rosterOn(team(), DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ id: bob.id })
    ]);
  });

  it("moves nothing while the relays added refuse its old records: nothing is lost", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    // An employee's record of 200 days ago, on every relay of the former list, which the relays
    // added refuse (too old): the former relays the new list keeps are no majority of it.
    const since = Math.floor(Date.now() / 1000) - 200 * DAY;
    const bob = { id: "cd".repeat(16), name: "Bob", role: "employee" as const, invitedAt: since };
    await publishMember(team(), bob, { relays: FORMER_DEFAULT_RELAYS, createdAt: since });
    for (const relay of ADDED) relays.maxEventAge.set(relay, 30 * DAY);

    await replaceRetiredRelaysInBackground();

    expect(getAccountSettings()?.relays).toEqual(FORMER_DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(FORMER_DEFAULT_RELAYS);
    expect((await rosterOn(team(), FORMER_DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ id: bob.id })
    ]);
    expect(moveJournal()).toEqual([STARTED, expect.objectContaining({ level: "warning" })]);
  });

  it("moves nothing when an old record would be on fewer than a majority of the new list", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    // An employee's record of 200 days ago on a majority of the former list only, which every
    // other relay refuses (too old): copied, a minority of the new list would hold it.
    const since = Math.floor(Date.now() / 1000) - 200 * DAY;
    const bob = { id: "cd".repeat(16), name: "Bob", role: "employee" as const, invitedAt: since };
    const holding = FORMER_DEFAULT_RELAYS.slice(0, 3);
    await publishMember(team(), bob, { relays: holding, createdAt: since });
    for (const relay of DEFAULT_RELAYS.filter((relay) => !holding.includes(relay))) {
      relays.maxEventAge.set(relay, 30 * DAY);
    }

    await replaceRetiredRelaysInBackground();

    // Nothing lost: the account stays where its records are.
    expect(getAccountSettings()?.relays).toEqual(FORMER_DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(FORMER_DEFAULT_RELAYS);
    expect((await rosterOn(team(), FORMER_DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ id: bob.id })
    ]);
    expect(moveJournal()).toEqual([STARTED, expect.objectContaining({ level: "warning" })]);
  });

  it("lets an employee's device and an integration follow, without a new invitation nor key", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    const { url } = await inviteEmployee("Alice");
    const { integration } = await createIntegration("Shopify Store", "node");
    const ownerKept = keepDevice();
    // Alice's device joins on the former list.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await joinTeam(await previewInvite(inviteLinkOf(url)!));
    expect(currentRelays()).toEqual(FORMER_DEFAULT_RELAYS);
    const alice = keepDevice();

    // The owner's device opens the account: it moves.
    useDevice(ownerKept);
    await openAccount({
      seed: testSeed(),
      walletId: TEST_WALLET_ID,
      created: false,
      detect: async () => ({ payoutCurrency: "CHF", detectedCountry: "CH" }),
      businessNameWord: "Business"
    });
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // The integration's server reads its channel on the list its key names, the former one: it
    // names the new list there, and on the new list.
    const keys = deriveIntegrationKeys(integrationSecretKey(team(), integration.id));
    for (const list of [FORMER_DEFAULT_RELAYS, DEFAULT_RELAYS]) {
      await expect(fetchChannel(team().publicKey, keys, 1000, list)).resolves.toMatchObject({
        channel: { status: "active", role: "integration", relays: DEFAULT_RELAYS }
      });
    }

    // Alice's device follows at its next look at its channel.
    closeAccount();
    useDevice(alice);
    await loadDeviceRelays();
    expect(currentRelays()).toEqual(FORMER_DEFAULT_RELAYS);
    jest.useFakeTimers({ now: Date.now(), doNotFake: ["queueMicrotask", "nextTick"] });
    try {
      let synced: string | null = null;
      void syncMembership().then((sync) => {
        synced = sync;
      });
      for (
        let second = 0;
        synced === null && second < 2 * TEAM_TIMEOUT_MS.background;
        second += 1000
      ) {
        await jest.advanceTimersByTimeAsync(1000);
      }
      expect(synced).toBe("active");
    } finally {
      jest.useRealTimers();
    }
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
  });

  it("lets another of the owner's devices, in till mode, follow by the notice of the move", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    const profile = await ownerDevice();
    const backupKey = getAccountBackupKey()!;
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // Another of the owner's devices, in till mode, on the former list.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await saveTerminalProfile(profile);
    const id = "cd".repeat(16);
    await saveOwnerDeviceRecord({
      version: 1,
      account: TEST_WALLET_ID.toLowerCase(),
      id,
      secret: bytesToHex(ownerDeviceSecret(team(), id)),
      shared: bytesToHex(ownerDevicesSecret(team()))
    });
    resetOwnerDeviceCache();
    await followRelaysMove(TEST_WALLET_ID, backupKey);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
  });
});

describe("a list the merchant chose", () => {
  it("keeps the former relays alone once the merchant removed the others", async () => {
    await ownerDevice();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);

    const saved = await changeRelays(FORMER_DEFAULT_RELAYS);

    // The same relays, in an order of the merchant's, which the next opening leaves as it is.
    expect(saved.relays).toEqual(chosenRelays(FORMER_DEFAULT_RELAYS));
    expect([...saved.relays].sort()).toEqual([...FORMER_DEFAULT_RELAYS].sort());
    await expect(replaceAccountRetiredRelays()).resolves.toBeNull();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(saved.relays);
    expect(moveJournal()).toEqual([]);
  });

  it("is never extended, with a relay of the merchant's or in another order", async () => {
    for (const list of [
      [...FORMER_DEFAULT_RELAYS, OWN],
      [...FORMER_DEFAULT_RELAYS].reverse(),
      FORMER_DEFAULT_RELAYS.slice(0, -1)
    ]) {
      closeAccount();
      resetDeviceRelays();
      fileSystem.resetFileSystem();
      secureStore.resetSecureStore();
      await saveDeviceRelays(list);
      await ownerDevice();
      await replaceRetiredRelaysInBackground();
      expect(getAccountSettings()?.relays).toEqual(list);
    }
    expect(moveJournal()).toEqual([]);
  });

  it("stays as typed when it is the account's list already: no change", async () => {
    await saveDeviceRelays(FORMER_DEFAULT_RELAYS);
    await ownerDevice();
    const moves = jest.spyOn(owner, "moveTeam");
    const saved = await changeRelays(FORMER_DEFAULT_RELAYS);
    expect(saved.relays).toEqual(FORMER_DEFAULT_RELAYS);
    expect(moves).not.toHaveBeenCalled();
  });
});

/** The owner's device: its account open (done) on the device's relays, its till prepared. */
async function ownerDevice(): Promise<OwnerTerminalProfile> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  const profile: OwnerTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: ADDRESS,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
  return profile;
}

/** What a device keeps (its secure storage and files), to come back to it (useDevice). */
type KeptDevice = {
  items: Map<string, string>;
  files: Map<string, string>;
  binaries: Map<string, Uint8Array>;
};

function keepDevice(): KeptDevice {
  return {
    items: new Map(secureStore.items),
    files: new Map(fileSystem.files),
    binaries: new Map(fileSystem.binaries)
  };
}

/** Back on a device kept: its storage only, what this one kept in memory forgotten. */
function useDevice(device: KeptDevice) {
  secureStore.resetSecureStore();
  fileSystem.resetFileSystem();
  for (const [key, value] of device.items) secureStore.items.set(key, value);
  for (const [key, value] of device.files) fileSystem.files.set(key, value);
  for (const [key, value] of device.binaries) fileSystem.binaries.set(key, value);
  resetTerminalProfileCache();
  resetMembershipCache();
  resetOwnerDeviceCache();
  resetDeviceRelays();
}

/** An invoice whole to send, of 2 CHF, due by default (30 days). */
function invoiceForm(): InvoiceForm {
  return {
    recipient: {
      name: "Bastion Coffee LLC",
      street: "12 Gold Cross Street",
      postalCode: "1204",
      city: "Geneva",
      country: "CH",
      reference: ""
    },
    currency: { code: "CHF", digits: 2 },
    lines: [{ name: "Sourdough bread 800 g", quantity: 100, unitMinor: 200, vatRate: 260 }],
    dueDate: defaultDueDate(),
    terms: "",
    legal: "",
    redirectUrl: null
  };
}

/** Until `read` resolves with `expected`: the copies made in the background take a few turns. */
async function waitForAsync<T>(read: () => Promise<T>, expected: T): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (JSON.stringify(await read()) === JSON.stringify(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(await read()).toEqual(expected);
}

function sameList(list: readonly string[] | undefined, expected: readonly string[]): boolean {
  return JSON.stringify(list) === JSON.stringify(expected);
}

/** Fake timers from now on, the date going on from the test's: drive them with advanceUntil. */
function useFakeClock() {
  jest.useFakeTimers({ now: Date.now(), doNotFake: ["queueMicrotask", "nextTick"] });
}

/** Under fake timers: the clock moved on `stepMs` at a time until `done` holds (30 min at most). */
async function advanceUntil(done: () => boolean, stepMs = 100): Promise<void> {
  for (let waited = 0; !done() && waited < 30 * 60_000; waited += stepMs) {
    await jest.advanceTimersByTimeAsync(stepMs);
  }
  expect(done()).toBe(true);
}

/** Under fake timers: `promise` settled, the clock moved on meanwhile. */
async function settle<T>(promise: Promise<T>, stepMs = 100): Promise<T> {
  let settled = false;
  void promise.then(
    () => (settled = true),
    () => (settled = true)
  );
  await advanceUntil(() => settled, stepMs);
  return promise;
}

/** The journal's lines of the move of the account's list (retired-relays.ts). */
function moveJournal() {
  return readLog()
    .entries.filter(({ event }) => event.startsWith("Updating the account's relays"))
    .map(({ level, event, error }) => ({ level, event, message: error?.message ?? null }));
}

const STARTED = { level: "info", event: "Updating the account's relays started", message: null };
const DONE = { level: "info", event: "Updating the account's relays done", message: null };

function failed(message: string) {
  return { level: "warning", event: "Updating the account's relays failed", message };
}
