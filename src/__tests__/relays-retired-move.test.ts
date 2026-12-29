import { DEFAULT_RELAYS, RETIRED_HOLD_MAX_MS } from "@/config/relays";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  openAccount,
  updateAccount,
  whenAccountSynced,
  whenBackedUp
} from "@/features/account/session";
import { addArticle, loadCatalog, refreshCatalogEpoch } from "@/features/catalog/catalog";
import {
  cancelInvoice,
  copyInvoices,
  defaultDueDate,
  saveDraft,
  sendInvoice,
  type InvoiceForm
} from "@/features/invoices/invoices";
import {
  TRANSITION_SECONDS,
  copyPendingDeclarations,
  copyPendingRecords
} from "@/features/settings/declarations-copy";
import { PNG_MIME, createImage, fetchImage, publishImageToMajority } from "@/lib/media/image";
import { loadRegistryMoves, saveRegistryMoves } from "@/lib/registry/moves-store";
import {
  loadDeviceRelays,
  resetDeviceRelays,
  saveDeviceRelays
} from "@/features/relays/device-relays";
import { followRelaysMove } from "@/features/relays/moved-notice";
import {
  RETIRED_RETRY_MS,
  replaceRetiredRelaysInBackground,
  useRetiredRelaysRetry
} from "@/features/relays/retired-relays";
import { changeRelays, replaceAccountRetiredRelays } from "@/features/settings/account-settings";
import { copyCardMonths } from "@/features/card/relays-move";
import { copyLegacyHistory } from "@/features/migration/history-import";
import { settlingHolders } from "@/features/payment-link/owner-finals";
import { inviteEmployee } from "@/features/team/owner";
import { readRoster } from "@/features/team/roster";
import { findUnsettled } from "@/features/team/unsettled";
import {
  joinTeam,
  previewInvite,
  resetMembershipCache,
  syncMembership
} from "@/features/team/member";
import { registerOwnerDevice, resetOwnerDeviceCache } from "@/features/team/owner-device";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { EXPIRY_GRACE_SECONDS } from "@/features/terminal/invoice";
import { AUTO_LOCK_AFTER_MS } from "@/features/navigation/auto-lock";
import { walletSecret } from "@/lib/breez/seed";
import { idleMs, reportActivity } from "@/lib/activity";
import type { Invoice } from "@/lib/invoice/record";
import { readLog, resetLog } from "@/lib/log/log";
import { publishToRelays } from "@/lib/nostr/pool";
import {
  createPaymentLink,
  fetchPaymentLink,
  parsePaymentLinkFragment,
  publishPaymentLink
} from "@/lib/payment-link/link";
import { loadPendingLinks, savePendingLink } from "@/lib/payment-link/pending";
import { finalizePendingLink } from "@/features/payment-link/finalize";
import type { Settlement } from "@/features/terminal/useSale";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { fiatToSats } from "@/lib/terminal/amount";
import { declareInvoice, ownerDeclarations, saleRegistry } from "@/lib/registry/registry";
import { currentRelays } from "@/lib/relays/current";
import { fetchChannel } from "@/lib/team/channel";
import { inviteLinkOf } from "@/lib/team/invite";
import { linkEvent, publishMemberRecord, saleEvent } from "@/lib/team/member-records";
import {
  deriveBusinessRegistry,
  deriveInvoiceKeys,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveMemberKeys,
  deriveRosterKeys,
  deriveTeamKeys,
  memberSecret,
  ownerDeviceSecret,
  ownerDevicesSecret
} from "@/lib/team/keys";
import { copyExportEpoch } from "@/lib/team/export-epoch";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";
import { saveOwnerDeviceRecord } from "@/lib/team/owner-device-store";
import type { OwnerTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import { lightningAddresses } from "../../jest/breez-sdk";
import { breezTipsFetch, breezTipsVerifyUrl } from "../../jest/breez-tips";
import { makeInvoice, metadataHash, preimagePair } from "../../jest/lightning";
import { setCoingeckoPrice } from "../../jest/coingecko";
import { publishMember, rosterOn } from "../../jest/roster";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";
import { afterMajorityOf, fewestDownOf, majorityOf } from "../../jest/relay-lists";

jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(async () => undefined),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn()
}));
// Mainnet: invoices of "bc" (the app config has no network under Jest).
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../config/team", () => ({
  ...jest.requireActual("../config/team"),
  getInviteOrigin: () => "https://web.example"
}));
jest.mock("../config/payment-links", () => ({
  ...jest.requireActual("../config/payment-links"),
  getPaymentLinkOrigin: () => "https://web.example"
}));
// A majority of the default relays retired, the first ones: a majority of the list an account
// starts with.
jest.mock("../config/relays", () => {
  const actual = jest.requireActual<typeof import("../config/relays")>("../config/relays");
  const lists =
    jest.requireActual<typeof import("../../jest/relay-lists")>("../../jest/relay-lists");
  return {
    ...actual,
    RETIRED_RELAYS: new Map(
      lists
        .majorityOf(actual.DEFAULT_RELAYS)
        .map((relay, index) => [relay, `wss://fresh-${index + 1}.example.com`])
    )
  };
});

/**
 * The table the app reads, this file's mock: the tests of the real table put its entries there
 * (src/lib/relays/retired.ts reads the table at each call).
 */
const retiredTable = jest.requireMock<{ RETIRED_RELAYS: Map<string, string> }>(
  "../config/relays"
).RETIRED_RELAYS;
const REAL_TABLE =
  jest.requireActual<typeof import("../config/relays")>("../config/relays").RETIRED_RELAYS;

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const RETIRED = majorityOf(DEFAULT_RELAYS);
const KEPT = afterMajorityOf(DEFAULT_RELAYS);
const REPLACED = [...RETIRED.map((_, index) => `wss://fresh-${index + 1}.example.com`), ...KEPT];
/** The fewest relays kept whose outage leaves no majority of them. */
const KEPT_DOWN = fewestDownOf(KEPT);
/** A relay kept that stays up meanwhile. */
const KEPT_UP = KEPT[KEPT.length - 1]!;
const OWN = "wss://relay.bakery.example";
const ADDRESS = "sattleme02c6047f94@breez.tips";

const team = () => deriveTeamKeys(walletSecret(testSeed()));

/** The owner's device: its account open (done) on the device's relays, its point of sale prepared. */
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

/** The relays sattle.me retired stop answering: dead. */
function retiredDead() {
  for (const relay of RETIRED) relays.unreachable.add(relay);
}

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
  // The next try of a replacement that failed: never after the test.
  closeAccount();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("the relays sattle.me retired", () => {
  it("are replaced in the account's list at its opening, though dead, its team following", async () => {
    await ownerDevice();
    const { member } = await inviteEmployee("Alice");
    retiredDead();
    const start = relays.calls.length;
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
    // Nothing went to the relays retired, dead: neither the backup nor the notice of the move, and
    // the journal tells no write they did not take.
    expect(publishesTo(RETIRED, start)).toEqual([]);
    expect(writeFailures()).toEqual([]);
    // This device follows, and keeps them.
    expect(currentRelays()).toEqual(REPLACED);
    // The team's records went to the new list, where the account reads them from now on.
    expect((await rosterOn(team(), REPLACED)).active).toEqual([
      expect.objectContaining({ name: "Alice" })
    ]);
    // Alice's device reads its channel on its list's relays not retired: it names the new list.
    const keys = deriveMemberKeys(memberSecret(team(), member.id));
    for (const list of [KEPT, REPLACED]) {
      await expect(fetchChannel(team().publicKey, keys, 1000, list)).resolves.toMatchObject({
        status: "found",
        channel: { status: "active", relays: REPLACED }
      });
    }
    // Nothing left to do at the next opening.
    await expect(replaceAccountRetiredRelays()).resolves.toBeNull();
    // The journal says when it started and when it was done, nothing else.
    expect(replacementJournal()).toEqual([STARTED, DONE]);
  });

  it("let an employee's device follow, reading its channel on the relays not retired", async () => {
    await ownerDevice();
    const { url } = await inviteEmployee("Alice");
    const owner = keepDevice();
    // Alice's device joins, on the list the business has then.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
    await joinTeam(await previewInvite(inviteLinkOf(url)!));
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    const alice = keepDevice();
    // Back on the owner's device: the account opens and moves, the retired relays dead.
    useDevice(owner);
    await openAccount({
      seed: testSeed(),
      walletId: TEST_WALLET_ID,
      created: false,
      detect: async () => ({ payoutCurrency: "CHF", detectedCountry: "CH" }),
      businessNameWord: "Business"
    });
    retiredDead();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
    // Alice's device, still on the list left, follows at its next look at its channel.
    closeAccount();
    useDevice(alice);
    await loadDeviceRelays();
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    await expect(syncMembership()).resolves.toBe("active");
    expect(currentRelays()).toEqual(REPLACED);
  });

  it("are left out of the check that no sale is open: a link of the year is read on the others", async () => {
    await ownerDevice();
    const { member } = await inviteEmployee("Alice");
    const keys = deriveMemberKeys(memberSecret(team(), member.id));
    // A payment link Alice's device made a month ago on the list left, never opened: final.
    await publishMemberRecord(
      keys,
      linkEvent(keys, {
        version: 1,
        link: "ab".repeat(32),
        saleKey: "cd".repeat(32),
        createdAt: Math.floor(Date.now() / 1000) - 30 * 24 * 3600,
        onchainTag: null,
        relays: [...DEFAULT_RELAYS],
        sealedKey: "A".repeat(200)
      })
    );
    retiredDead();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
  });

  it("move nothing, and write nothing to the journal, for a list without any", async () => {
    await saveDeviceRelays([OWN, ...KEPT]);
    await ownerDevice();
    const settings = getAccountSettings();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()).toBe(settings);
    // An account whose sign-up is not done, its list holding some: not before it is.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetDeviceRelays();
    await openTestAccount({ usage: "merchant", signUp: "split" });
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect([...fileSystem.files.keys()].filter((uri) => uri.includes("app-log"))).toEqual([]);
  });

  it("still give the backup and the notice to a list left whose relays are all retired", async () => {
    // The only relays a reader of that list reads (liveRelays): they still answer.
    await saveDeviceRelays(RETIRED);
    await ownerDevice();
    const fresh = RETIRED.map((_, index) => `wss://fresh-${index + 1}.example.com`);
    const backupKey = getAccountBackupKey()!;
    const start = relays.calls.length;
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(fresh);
    // Each relay left got the backup and the notice of the move, both signed with the backup key.
    for (const relay of RETIRED) {
      const signed = relays.calls
        .slice(start)
        .filter((call) => call.operation === "publish" && call.relay === relay)
        .filter(({ event }) => event?.pubkey === backupKey);
      expect(signed.length).toBe(2);
    }
  });

  it("leave the relays the merchant chose as they are, in their place", async () => {
    await saveDeviceRelays([OWN, RETIRED[1]!, KEPT[0]!]);
    await ownerDevice();
    expect(getAccountSettings()?.relays).toEqual([OWN, RETIRED[1], KEPT[0]]);
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual([OWN, "wss://fresh-2.example.com", KEPT[0]]);
  });

  it("move nothing while a relay kept is out of reach, and are tried again a minute later", async () => {
    await ownerDevice();
    retiredDead();
    // The merchant's network, or relays not retired, down a moment: no majority of them.
    for (const relay of KEPT_DOWN) relays.unreachable.add(relay);
    useFakeClock();
    await settle(replaceRetiredRelaysInBackground());
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    // A failure, in the journal with the step that failed.
    expect(replacementJournal()).toEqual([failed("No majority of the relays gave the roster")]);
    // Back: the next try, a minute after the end of this one, moves the account, still open.
    for (const relay of KEPT_DOWN) relays.unreachable.delete(relay);
    await jest.advanceTimersByTimeAsync(RETIRED_RETRY_MS - 1000);
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await advanceUntil(() => sameList(getAccountSettings()?.relays, REPLACED));
    expect(currentRelays()).toEqual(REPLACED);
    expect(replacementJournal()).toEqual([
      failed("No majority of the relays gave the roster"),
      STARTED,
      DONE
    ]);
  });

  it("wait for an invoice of the point of sale not paid yet, said once to the journal, then move once it ended", async () => {
    await ownerDevice();
    const { member } = await inviteEmployee("Alice");
    const keys = deriveMemberKeys(memberSecret(team(), member.id));
    // An invoice Alice's device shows now, not paid.
    const now = Math.floor(Date.now() / 1000);
    await publishMemberRecord(
      keys,
      saleEvent(keys, {
        version: 1,
        paymentHash: "ef".repeat(32),
        sats: "46918",
        fiat: { minor: 2450, digits: 2, currency: "CHF" },
        note: "",
        verifyUrl: `https://breez.tips/lnurlpay/verify/${"ef".repeat(32)}`,
        createdAt: now - 60,
        expiresAt: now + 540,
        paidAt: null,
        onchainAddress: null,
        onchainTag: null,
        sale: "e1".repeat(32)
      })
    );
    retiredDead();
    useFakeClock();
    reportActivity();
    // While it reads whether a sale is open, the activity is not held: the auto-lock counts.
    const releaseQueries = relays.holdQueries();
    const first = replaceRetiredRelaysInBackground();
    await jest.advanceTimersByTimeAsync(2000);
    expect(idleMs()).toBeGreaterThanOrEqual(2000);
    releaseQueries();
    await settle(first);
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // Nor once it waits.
    await jest.advanceTimersByTimeAsync(1000);
    expect(idleMs()).toBeGreaterThanOrEqual(3000);
    // Tried again each minute meanwhile, the wait said once, never as a failure.
    await jest.advanceTimersByTimeAsync(3 * RETIRED_RETRY_MS);
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect(replacementJournal()).toEqual([WAITS_FOR_A_SALE]);
    // The invoice ended, and its checks after it: the next try moves the account, by itself.
    await advanceUntil(() => sameList(getAccountSettings()?.relays, REPLACED), 1000);
    expect(Math.floor(Date.now() / 1000)).toBeGreaterThanOrEqual(now + 540 + EXPIRY_GRACE_SECONDS);
    expect(replacementJournal()).toEqual([WAITS_FOR_A_SALE, STARTED, DONE]);
  });

  it("are replaced though an invoice sent and a link of the point of sale are not paid yet", async () => {
    const profile = await ownerDevice();
    // This device publishes its links' records from now on.
    await registerOwnerDevice();
    const sent = await sendTestInvoice(profile);
    // A link of the point of sale this device shows, not paid, kept until its final version.
    const now = Math.floor(Date.now() / 1000);
    const business = deriveBusinessRegistry(team());
    const counterLink = createPaymentLink(
      {
        version: 3,
        businessName: "Fine Bakery",
        lightningAddress: ADDRESS,
        fiat: { minor: 2450, digits: 2, currency: "CHF" },
        note: "Table 4",
        onchainAddress: null,
        endsAt: now + 600,
        registryKey: bytesToHex(business.key),
        registryReader: business.reader,
        owner: business.owner
      },
      "https://web.example",
      now,
      new Uint8Array(32).fill(4)
    );
    await publishPaymentLink(counterLink);
    await savePendingLink(counterLink);
    const holders = async (list: readonly string[]) => {
      const read = await readRoster(team(), list);
      return settlingHolders(team(), read.roster, getAccountSettings()!.devices);
    };
    // Neither is final: a change of the owner's ("Nostr relays") waits for them, as ever.
    await waitForAsync(
      async () =>
        findUnsettled(team(), await holders(DEFAULT_RELAYS), {
          thisDevice: true,
          relays: DEFAULT_RELAYS
        }),
      { invoices: 0, links: 2 }
    );
    await expect(changeRelays([OWN])).rejects.toMatchObject({ code: "salesInProgress" });
    // Not the replacement of the relays sattle.me retired.
    retiredDead();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
    // Each link is read where its URL says, as its payer's page reads it.
    relays.unreachable.clear();
    for (const url of [sent.sent!.link.url, counterLink.url]) {
      const ref = parsePaymentLinkFragment(new URL(url).hash);
      await expect(fetchPaymentLink(ref!, "bc")).resolves.toMatchObject({ status: "found" });
    }
    // The invoice's record is on the new list, where the owner's devices settle it.
    await waitForAsync(
      async () =>
        findUnsettled(team(), await holders(REPLACED), { thisDevice: false, relays: REPLACED }),
      { invoices: 0, links: 1 }
    );
    // And the invoice is canceled as before: its final version on its link's relays.
    await expect(cancelInvoice(sent)).resolves.toBe("canceled");
  });

  it("are tried at once back in the foreground, never two tries at a time", async () => {
    const listeners: ((state: string) => void)[] = [];
    jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
      listeners.push(listener as (state: string) => void);
      return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>;
    });
    const foreground = () => {
      for (const state of ["background", "active"]) {
        for (const listener of listeners) listener(state);
      }
    };
    await ownerDevice();
    retiredDead();
    for (const relay of KEPT_DOWN) relays.unreachable.add(relay);
    const hook = await renderHook(() => useRetiredRelaysRetry());
    // Each try reads the roster on the relays kept first.
    const rosterAuthor = deriveRosterKeys(team()).nostr.publicKey;
    const tries = () =>
      relays.calls.filter(
        ({ relay, filter }) => relay === KEPT_UP && filter?.authors?.includes(rosterAuthor)
      ).length;
    await replaceRetiredRelaysInBackground();
    const once = tries();
    expect(once).toBeGreaterThan(0);
    // Back in the foreground: the try due in a minute is made now, once, however often the app
    // comes back or the account opens while it runs.
    await act(async () => {
      foreground();
      foreground();
      void replaceRetiredRelaysInBackground();
      await waitForValue(tries, 2 * once);
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(tries()).toBe(2 * once);
    // The failure said once during this opening, however often tried.
    expect(replacementJournal()).toEqual([failed("No majority of the relays gave the roster")]);
    // The relays back: the next return to the foreground moves the account.
    for (const relay of KEPT_DOWN) relays.unreachable.delete(relay);
    await act(async () => {
      foreground();
      await waitForValue(() => getAccountSettings()?.relays, REPLACED);
    });
    // Nothing due any more.
    await act(async () => {
      foreground();
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(replacementJournal().slice(1)).toEqual([STARTED, DONE]);
    hook.unmount();
  });

  it("hold the activity once the checks passed, until the move's end, which is no activity", async () => {
    await ownerDevice();
    await inviteEmployee("Alice");
    retiredDead();
    useFakeClock();
    reportActivity();
    const touchedAt = Date.now();
    const releasePublishes = relays.holdPublishes();
    const run = replaceRetiredRelaysInBackground();
    // The copies to the new list under way, held: the auto-lock waits, however long they take.
    await advanceUntil(() => publishedTo(REPLACED[0]!) > 0, 1000);
    await jest.advanceTimersByTimeAsync(AUTO_LOCK_AFTER_MS);
    expect(idleMs()).toBe(0);
    releasePublishes();
    await settle(run);
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
    // Released at its end: the time without activity counts from the last touch, not from then.
    expect(idleMs()).toBeGreaterThanOrEqual(Date.now() - touchedAt);
    expect(idleMs()).toBeGreaterThan(AUTO_LOCK_AFTER_MS);
  });

  it("hold the activity at each move, released at a failure, RETIRED_HOLD_MAX_MS at most on the clocks", async () => {
    await ownerDevice();
    await inviteEmployee("Alice");
    retiredDead();
    // The new relays take no write: the move fails after its checks.
    for (const relay of majorityOf(REPLACED)) relays.readOnly.add(relay);
    useFakeClock();
    reportActivity();
    const touchedAt = Date.now();
    let releasePublishes = relays.holdPublishes();
    const first = replaceRetiredRelaysInBackground();
    await advanceUntil(() => publishedTo(REPLACED[0]!) > 0, 1000);
    expect(idleMs()).toBe(0);
    releasePublishes();
    await settle(first);
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // Released at its failure: the time without activity counts again, from the last touch.
    expect(idleMs()).toBeGreaterThanOrEqual(Date.now() - touchedAt);
    // The next try, a minute later, passes its checks again: its move holds the activity too.
    const before = publishedTo(REPLACED[0]!);
    releasePublishes = relays.holdPublishes();
    await advanceUntil(() => publishedTo(REPLACED[0]!) > before, 1000);
    expect(idleMs()).toBe(0);
    // The app suspended past the bound, its timers standing still: the hold is over by the clocks.
    jest.setSystemTime(Date.now() + RETIRED_HOLD_MAX_MS);
    expect(idleMs()).toBeGreaterThan(RETIRED_HOLD_MAX_MS);
    releasePublishes();
    await jest.advanceTimersByTimeAsync(1000);
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
  });

  it("move nothing when one of their copies fails, the journal naming it", async () => {
    await ownerDevice();
    // An invoice's draft: its record and the counter of the numbers, copied before anything
    // changes.
    await saveDraft(invoiceForm(), null, []);
    retiredDead();
    // Its records refused by every relay: that copy alone fails.
    relays.refusedAuthors.add(deriveInvoiceKeys(team()).nostr.publicKey);
    await expect(replaceAccountRetiredRelays()).rejects.toMatchObject({
      code: "unreachable",
      message: "No majority of the relays gave or took the invoices"
    });
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    expect(replacementJournal()).toEqual([
      STARTED,
      failed("No majority of the relays gave or took the invoices")
    ]);
  });

  it("are never tried again once the account closed: its next opening does", async () => {
    await ownerDevice();
    retiredDead();
    for (const relay of KEPT_DOWN) relays.unreachable.add(relay);
    const timeout = jest.spyOn(globalThis, "setTimeout");
    const clear = jest.spyOn(globalThis, "clearTimeout");
    await replaceRetiredRelaysInBackground();
    const index = timeout.mock.calls.findIndex(([, delay]) => delay === RETIRED_RETRY_MS);
    expect(index).toBeGreaterThanOrEqual(0);
    const handle = timeout.mock.results[index]!.value as unknown;
    closeAccount();
    expect(clear).toHaveBeenCalledWith(handle);
  });

  it("are never saved by a change of the owner: their replacements are", async () => {
    await ownerDevice();
    await expect(changeRelays([RETIRED[0]!, OWN])).resolves.toMatchObject({
      relays: ["wss://fresh-1.example.com", OWN]
    });
  });

  it("let the owner's devices in till mode follow, reading the relays not retired", async () => {
    const profile = await ownerDevice();
    const backupKey = getAccountBackupKey()!;
    retiredDead();
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(REPLACED);
    // Another of the owner's devices, in till mode, on the list left, added to the account before.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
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
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    await followRelaysMove(TEST_WALLET_ID, backupKey);
    expect(currentRelays()).toEqual(REPLACED);
  });
});

describe("the relays of the former default list that take no write any more", () => {
  /** DEFAULT_RELAYS of the versions before the real table (3.0.3 and before). */
  const FORMER = [
    "wss://relay.nostr.net",
    "wss://nostr.oxtr.dev",
    "wss://relay.coinos.io",
    "wss://relay.nostrfeed.com",
    "wss://no.str.cr"
  ];
  /** Relays that read, but refuse every write (their disks full). */
  const FULL = ["wss://nostr.oxtr.dev", "wss://relay.nostrfeed.com"];
  /** A relay that reads, but confirms no write. */
  const UNCONFIRMED = "wss://no.str.cr";
  /** The relays of the former list the table keeps: those the move reads and writes. */
  const KEPT_FORMER = ["wss://relay.nostr.net", "wss://relay.coinos.io"];
  let mocked: [string, string][] = [];

  beforeEach(() => {
    mocked = [...retiredTable];
    retiredTable.clear();
    for (const [retired, replacement] of REAL_TABLE) retiredTable.set(retired, replacement);
  });

  afterEach(() => {
    // The writes still waiting for the relay that confirms none end with the account.
    closeAccount();
    retiredTable.clear();
    for (const [retired, replacement] of mocked) retiredTable.set(retired, replacement);
  });

  /**
   * As measured: the relays the table retires all read, but two refuse every write (their disks
   * full) and the third confirms none. Two relays of the former list take a write.
   */
  function outage() {
    for (const relay of FULL) relays.readOnly.add(relay);
    relays.writeLatency.set(UNCONFIRMED, Infinity);
  }

  let links = 0;

  /** The relays of `list` that take a new record of the account's within a moment. */
  async function takers(list: readonly string[]): Promise<string[]> {
    const keys = deriveMemberKeys(memberSecret(team(), "ab".repeat(16)));
    links += 1;
    const event = linkEvent(keys, {
      version: 1,
      link: links.toString(16).padStart(64, "0"),
      saleKey: "cd".repeat(32),
      createdAt: Math.floor(Date.now() / 1000),
      onchainTag: null,
      relays: [...list],
      sealedKey: "A".repeat(200)
    });
    const took = await publishToRelays(
      event,
      { relays: list, channel: "account", timeoutMs: 50 },
      { quorum: "all" }
    );
    return [...took].sort();
  }

  it("are replaced at the account's opening: it writes again, its team following", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    expect(getAccountSettings()?.relays).toEqual(FORMER);
    const { url } = await inviteEmployee("Alice");
    const owner = keepDevice();
    // Alice's device joins on the former list.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
    await saveDeviceRelays(FORMER);
    await joinTeam(await previewInvite(inviteLinkOf(url)!));
    expect(currentRelays()).toEqual(FORMER);
    const alice = keepDevice();
    outage();
    // No majority of the former list takes a write: no settings, invoice nor sale is saved.
    expect(await takers(FORMER)).toEqual([...KEPT_FORMER].sort());

    // The owner's device opens the account: it moves at once, without a try again later.
    useDevice(owner);
    await openAccount({
      seed: testSeed(),
      walletId: TEST_WALLET_ID,
      created: false,
      detect: async () => ({ payoutCurrency: "CHF", detectedCountry: "CH" }),
      businessNameWord: "Business"
    });
    // From the move on: what the opening wrote to the former list before is its own.
    await whenAccountSynced();
    resetLog();
    const start = relays.calls.length;
    const timeout = jest.spyOn(globalThis, "setTimeout");
    await replaceRetiredRelaysInBackground();
    expect(timeout.mock.calls.some(([, delay]) => delay === RETIRED_RETRY_MS)).toBe(false);
    timeout.mockRestore();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    // Nothing went to the relays the table retires, which refuse or confirm no write: neither the
    // backup nor the notice of the move, and the journal tells no write they did not take.
    expect(publishesTo([...FULL, UNCONFIRMED], start)).toEqual([]);
    expect(writeFailures()).toEqual([]);
    // Every relay of the list takes a write: the settings are backed up again.
    expect(await takers(DEFAULT_RELAYS)).toEqual([...DEFAULT_RELAYS].sort());
    const renamed = await updateAccount({ businessName: "Bakery" });
    await expect(whenBackedUp(renamed)).resolves.toBe("published");
    expect((await rosterOn(team(), DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ name: "Alice" })
    ]);

    // Alice's device follows at its next look at its channel, without a new invitation: once the
    // profile it gives the former list at its first look, which no majority takes, timed out.
    closeAccount();
    useDevice(alice);
    await loadDeviceRelays();
    expect(currentRelays()).toEqual(FORMER);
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
    expect(await takers(currentRelays())).toEqual([...DEFAULT_RELAYS].sort());
  });

  it("are told apart in the journal while the account still writes to them", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    await whenAccountSynced();
    for (const relay of [...FULL, UNCONFIRMED]) relays.readOnly.add(relay);
    resetLog();
    // A setting saved before the move: two relays of five take its backup, no majority.
    const renamed = await updateAccount({ businessName: "Bakery" });
    await expect(whenBackedUp(renamed)).resolves.toBe("unreachable");
    const entries = readLog().entries.map(({ level, event }) => [level, event]);
    expect(entries.filter(([, event]) => / did not take a write$/.test(event!)).sort()).toEqual([
      ["info", "Retired relay 2 of 5 did not take a write"],
      ["info", "Retired relay 4 of 5 did not take a write"],
      ["info", "Retired relay 5 of 5 did not take a write"]
    ]);
    expect(entries).toContainEqual(["warning", "Backing the merchant settings up failed"]);
  });

  it("move nothing while one of the two relays the move reads is out of reach", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    outage();
    // The move needs both relays of the former list the table keeps: one down, it waits.
    relays.unreachable.add(KEPT_FORMER[1]!);
    const timeout = jest.spyOn(globalThis, "setTimeout");
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(FORMER);
    expect(currentRelays()).toEqual(FORMER);
    const retry = timeout.mock.calls.find(([, delay]) => delay === RETIRED_RETRY_MS);
    expect(retry).toBeDefined();
    timeout.mockRestore();
    // Back: the next try moves the account.
    relays.unreachable.delete(KEPT_FORMER[1]!);
    await (retry![0] as () => Promise<void>)();
    await waitForValue(() => getAccountSettings()?.relays, DEFAULT_RELAYS);
  });

  it("are replaced behind a slow relay as fast as their longest step, not the sum of them", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    await inviteEmployee("Alice");
    await saveDraft(invoiceForm(), null, []);
    outage();
    // One of the two relays the move reads and writes answers each call in 2 s.
    const slow = KEPT_FORMER[0]!;
    relays.latency.set(slow, 2000);
    useFakeClock();
    const next = DEFAULT_RELAYS;
    // Each check the move makes, alone, then each copy it makes before anything changes, from the
    // same records the relays hold (put back after each).
    const held = new Map([...relays.stored].map(([relay, events]) => [relay, [...events]]));
    const alone = async (run: () => Promise<unknown>) => {
      const ms = await timed(run);
      relays.stored.clear();
      for (const [relay, events] of held) relays.stored.set(relay, [...events]);
      return ms;
    };
    const roster = await settle(readRoster(team(), KEPT_FORMER));
    const holders = settlingHolders(team(), roster.roster, getAccountSettings()!.devices);
    const rosters = [
      await alone(() => readRoster(team(), KEPT_FORMER)),
      await alone(() => readRoster(team(), next))
    ];
    const unsettled = await alone(() =>
      findUnsettled(team(), holders, { thisDevice: true, relays: KEPT_FORMER, links: false })
    );
    const copies = [
      await alone(() => copyCardMonths(KEPT_FORMER, next)),
      await alone(() => copyExportEpoch(ownerDevicesSecret(team()), KEPT_FORMER, next)),
      await alone(() => copyInvoices(team(), KEPT_FORMER, next)),
      await alone(() => copyLegacyHistory(team(), KEPT_FORMER, next))
    ];
    const startedAt = Date.now();
    let movingAt = 0;
    await settle(
      replaceAccountRetiredRelays(() => {
        movingAt = Date.now();
      })
    );
    // What it starts in the background once done (copyLateInvoices…) starts then.
    const doneAt = Date.now();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // Its checks, until it starts moving: the two rosters at once, then whether a sale is open (at
    // once with whether an integration's payment is: none here), not one after the other.
    expect(movingAt - startedAt).toBeLessThanOrEqual(Math.max(...rosters) + unsettled);
    expect(Math.max(...rosters)).toBeLessThan(sum(rosters));
    // Its copies, each from the slow relay first: they start at once, and the longest (the
    // invoices) ends as soon as alone.
    const slowReads = relays.calls.filter(
      (call) => call.operation === "query" && call.relay === slow && call.at === movingAt
    );
    expect(slowReads).toHaveLength(copies.length);
    const invoicesAuthor = deriveInvoiceKeys(team()).nostr.publicKey;
    const invoiceCalls = relays.calls.filter(
      (call) =>
        call.relay === slow &&
        call.at >= movingAt &&
        call.at < doneAt &&
        (call.filter?.authors?.includes(invoicesAuthor) || call.event?.pubkey === invoicesAuthor)
    );
    expect(Math.max(...invoiceCalls.map(({ at }) => at)) - movingAt).toBeLessThanOrEqual(
      copies[2]!
    );
    expect(copies[2]).toBe(Math.max(...copies));
    expect(Math.max(...copies)).toBeLessThan(sum(copies));
  });

  it("are replaced though nostr.mom refuses old records: the other relays of the list take them", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    // An employee's record of 200 days ago: copied as it is, as old.
    const since = Math.floor(Date.now() / 1000) - 200 * 24 * 3600;
    const bob = { id: "cd".repeat(16), name: "Bob", role: "employee" as const, invitedAt: since };
    await publishMember(team(), bob, { relays: FORMER, createdAt: since });
    outage();
    // As measured: nostr.mom takes a copy 45 days old, not 60.
    relays.maxEventAge.set("wss://nostr.mom", 45 * 24 * 3600);
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // A majority holds it: every relay of the list but nostr.mom.
    expect((await rosterOn(team(), DEFAULT_RELAYS)).active).toEqual([
      expect.objectContaining({ id: bob.id })
    ]);
    expect((await rosterOn(team(), ["wss://nostr.mom"])).active).toEqual([]);
  });

  it("let the owner read the sale of an invoice sent before, paid after: copied at its settlement", async () => {
    await saveDeviceRelays(FORMER);
    const profile = await ownerDevice();
    await sendTestInvoice(profile);
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // Paid long after: its payer's page declares its invoice on the relays its URL names.
    const [pending] = await loadPendingLinks("bc");
    expect(pending!.relays).toEqual(FORMER);
    const now = Math.floor(Date.now() / 1000);
    const { fiat } = pending!.payload;
    const due = fiatToSats(fiat.minor, fiat.digits, 50_000);
    const { paymentHash, preimage } = preimagePair(1);
    const pr = makeInvoice({
      amountMsat: due * 1000n,
      paymentHash,
      descriptionHash: metadataHash(`[["text/plain","Fine Bakery"]]`),
      timestamp: now,
      expirySeconds: 600
    });
    const shown = { pr, decoded: decodeBolt11(pr)!, verifyUrl: breezTipsVerifyUrl(paymentHash) };
    await declareInvoice(
      saleRegistry(deriveBusinessRegistry(team()), hexToBytes(pending!.key), pending!.relays),
      shown,
      { fiat, note: pending!.payload.note }
    );
    const settlement: Settlement = {
      status: "paid",
      received: due,
      accepted: false,
      due,
      point: { hour: now - (now % 3600), rate: 50_000 },
      lightning: [{ invoice: shown, preimage }],
      onchain: null,
      finalFrom: now
    };
    expect(await finalizePendingLink(pending!, settlement, now + TRANSITION_SECONDS)).toBe(
      "published"
    );
    // "Wallet" reads it on the account's list: found there, without the two relays both share.
    for (const relay of KEPT_FORMER) relays.unreachable.add(relay);
    await expect(
      ownerDeclarations(
        { key: deriveRegistryKey(team()), reader: deriveRegistryReader(team()) },
        paymentHash,
        "bc",
        { relays: DEFAULT_RELAYS }
      )
    ).resolves.toEqual([expect.objectContaining({ fiat, note: pending!.payload.note })]);
  });

  it("let a new device find an account not moved yet with its passkey, on the default list", async () => {
    await saveDeviceRelays(FORMER);
    await ownerDevice();
    await updateAccount({ businessName: "Bakery" });
    expect(getAccountSettings()?.relays).toEqual(FORMER);
    outage();
    // A new device: nothing of the account, the default relays.
    closeAccount();
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
    resetTerminalProfileCache();
    resetDeviceRelays();
    expect(currentRelays()).toEqual(DEFAULT_RELAYS);
    await openAccount({
      seed: testSeed(),
      walletId: TEST_WALLET_ID,
      created: false,
      detect: async () => ({ payoutCurrency: "CHF", detectedCountry: "CH" }),
      businessNameWord: "Business"
    });
    expect(getAccountSettings()).toMatchObject({ businessName: "Bakery", relays: FORMER });
    // The account moves there as on any of the owner's devices.
    await replaceRetiredRelaysInBackground();
    expect(getAccountSettings()).toMatchObject({ businessName: "Bakery", relays: DEFAULT_RELAYS });
  });
});

describe("the records a change of relays copies once saved", () => {
  it("are copied again at the next opening when their copy was cut short, until whole", async () => {
    await ownerDevice();
    const draft = { description: "", priceMinor: 350, photo: null, barcode: null };
    await addArticle({ ...draft, name: "Mineral water" }, 0, await refreshCatalogEpoch());
    const logo = createImage(new Uint8Array(300).fill(7), Math.floor(Date.now() / 1000));
    await publishImageToMajority(logo.event, logo.ref, DEFAULT_RELAYS);
    // The full logo and its light version, PNGs (their signature, then anything).
    const png = (fill: number) => {
      const bytes = new Uint8Array(300).fill(fill);
      bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
      return createImage(bytes, Math.floor(Date.now() / 1000), PNG_MIME);
    };
    const fullLogo = png(8);
    const onDark = png(9);
    await publishImageToMajority(fullLogo.event, fullLogo.ref, DEFAULT_RELAYS);
    await publishImageToMajority(onDark.event, onDark.ref, DEFAULT_RELAYS);
    await updateAccount({ logo: logo.ref, fullLogo: fullLogo.ref, fullLogoOnDark: onDark.ref });
    // The account moved to its own relay, the copies made once the change was saved cut short
    // (the account locked): nothing of the catalogue nor of the logo there. Its declarations are
    // copied (`copied`): the change is kept for its other records only.
    await updateAccount({ relays: [OWN] });
    const at = getAccountSettings()!.updatedAt;
    await saveRegistryMoves(TEST_WALLET_ID, {
      version: 2,
      moves: [{ left: [...DEFAULT_RELAYS], at, copied: at + TRANSITION_SECONDS, records: false }]
    });
    expect((await loadCatalog()).articles).toEqual([]);
    // An opening while the new relay is out of reach: nothing whole, the change kept.
    relays.unreachable.add(OWN);
    await copyPendingRecords();
    await copyPendingDeclarations();
    expect((await loadRegistryMoves(TEST_WALLET_ID)).moves).toEqual([
      expect.objectContaining({ records: false })
    ]);
    // The next one: copied from the relays of the list left not retired, then forgotten.
    relays.unreachable.delete(OWN);
    await copyPendingRecords();
    await copyPendingDeclarations();
    expect((await loadRegistryMoves(TEST_WALLET_ID)).moves).toEqual([]);
    expect((await loadCatalog()).articles).toEqual([
      expect.objectContaining({ name: "Mineral water" })
    ]);
    await expect(fetchImage(logo.ref, [OWN])).resolves.toMatchObject({ status: "found" });
    await expect(fetchImage(fullLogo.ref, [OWN])).resolves.toMatchObject({ status: "found" });
    await expect(fetchImage(onDark.ref, [OWN])).resolves.toMatchObject({ status: "found" });
  });
});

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

/** Until `read` gives `expected`: background publications take a few turns of the event loop. */
async function waitForValue<T>(read: () => T, expected: T): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (JSON.stringify(read()) === JSON.stringify(expected)) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(read()).toEqual(expected);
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

/** Sends an invoice of `invoiceForm()` (over Lightning, its bounds and the rate read). */
async function sendTestInvoice(profile: OwnerTerminalProfile): Promise<Invoice> {
  lightningAddresses.set("sattleme02c6047f94", "Fine Bakery");
  const fetchBefore = jest.mocked(globalThis.fetch).getMockImplementation()!;
  jest
    .mocked(globalThis.fetch)
    .mockImplementation((input, init) =>
      new URL(String(input)).host === "breez.tips"
        ? breezTipsFetch(input)
        : fetchBefore(input, init)
    );
  const hour = Math.floor(Date.now() / 1000 / 3600) * 3600;
  for (let at = hour - 3600; at <= hour + 3600; at += 3600) setCoingeckoPrice("CHF", at, 50_000);
  try {
    return await sendInvoice({
      form: invoiceForm(),
      saved: null,
      known: [],
      profile,
      prepared: null,
      onPrepared: () => undefined,
      note: (number) => `Invoice ${number}`
    });
  } finally {
    jest.mocked(globalThis.fetch).mockImplementation(fetchBefore);
    lightningAddresses.delete("sattleme02c6047f94");
  }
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

function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** How many events were published to `relay` so far. */
function publishedTo(relay: string): number {
  return relays.calls.filter((call) => call.operation === "publish" && call.relay === relay).length;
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

/** Under fake timers: how long `run` takes, in milliseconds of the fake clock. */
async function timed(run: () => Promise<unknown>): Promise<number> {
  const start = Date.now();
  await settle(run());
  return Date.now() - start;
}

/** The journal's lines of the replacement of the relays sattle.me retired. */
/** The relays of `list` that publications since call `from` of the fake relays went to. */
function publishesTo(list: readonly string[], from: number): string[] {
  return relays.calls
    .slice(from)
    .filter(({ operation, relay }) => operation === "publish" && list.includes(relay))
    .map(({ relay }) => relay);
}

/** The journal's entries of writes a relay did not take (src/lib/nostr/pool.ts). */
function writeFailures(): string[] {
  return readLog()
    .entries.filter(({ event }) => / did not take a write$/.test(event))
    .map(({ event }) => event);
}

function replacementJournal() {
  return readLog()
    .entries.filter(({ event }) => event.startsWith("Updating the account's relays"))
    .map(({ level, event, error }) => ({ level, event, message: error?.message ?? null }));
}

const STARTED = {
  level: "info",
  event: "Updating the account's relays started",
  message: null
};
const DONE = { level: "info", event: "Updating the account's relays done", message: null };
const WAITS_FOR_A_SALE = {
  level: "info",
  event: "Updating the account's relays waits for a sale not final yet",
  message: null
};

function failed(message: string) {
  return { level: "warning", event: "Updating the account's relays failed", message };
}
