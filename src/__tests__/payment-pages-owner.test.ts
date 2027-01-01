import { bytesToHex } from "@noble/hashes/utils.js";

import * as paymentLinks from "@/config/payment-links";
import { PAGE_LOT_SIZE } from "@/config/onchain";
import { DEFAULT_RELAYS } from "@/config/relays";
import { MAX_PAYMENT_PAGES } from "@/config/team";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  updateAccount
} from "@/features/account/session";
import { RECOVERY_CHECK_WINDOW } from "@/features/recovery-check/policy";
import {
  changeBitcoinNode,
  changeBusinessName,
  changeRelays,
  changeSupportContact,
  followAccountSettings
} from "@/features/settings/account-settings";
import { noteOwnerEpoch } from "@/features/team/export-epochs";
import { keepReadDeposits } from "@/features/activity/read-deposits";
import { availabilityAt, readPageAvailability } from "@/features/team/integration-availability";
import { removeAllSeats, syncTeamChannels, teamProfile } from "@/features/team/owner";
import { pageFillRunning, subscribePageFill, syncPageLots } from "@/features/team/page-addresses";
import {
  activePage,
  createPaymentPage,
  fetchPages,
  loadPaymentPages,
  pageKeysOf,
  paymentPageUrl,
  removePaymentPage
} from "@/features/team/payment-pages";
import { ROSTER_REFRESH_SECONDS } from "@/features/team/roster";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { WalletError } from "@/lib/breez/errors";
import { walletSecret } from "@/lib/breez/seed";
import {
  connectWallet,
  disconnectWallet,
  getWalletConnectionId,
  getWalletId,
  newDepositAddress,
  subscribeWallet
} from "@/lib/breez/wallet";
import { vouchedAddresses } from "@/lib/domain-proof/records";
import { RelayRefusal } from "@/lib/nostr/relay-errors";
import { publishToRelays } from "@/lib/nostr/pool";
import { sealRecord } from "@/lib/nostr/record";
import {
  fetchPage,
  pageEvent,
  parsePageFragment,
  removedPage,
  type ActivePage,
  type PageRecord
} from "@/lib/payment-link/page";
import { fetchPageLot, pageLotEvent } from "@/lib/payment-link/page-lot";
import { leaseEvent, withdrawalEvent } from "@/lib/registry/onchain";
import { saleRegistry } from "@/lib/registry/registry";
import {
  deriveBusinessRegistry,
  deriveIssueKey,
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveRosterKeys,
  deriveTeamKeys
} from "@/lib/team/keys";
import { issueTag } from "@/lib/team/onchain-lot";
import { seatAddress, type PaymentPage } from "@/lib/team/roster";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import { taprootAddress } from "../../jest/bitcoin";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as MempoolFake from "../../jest/mempool";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf } from "../../jest/relay-lists";
import { publishPage, rosterOn } from "../../jest/roster";

/*
 * The owner's side of the payment pages: their seat, the record their payers read and their lot of
 * on-chain addresses (src/features/team/payment-pages.ts, page-addresses.ts, owner.ts).
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(),
  getWalletConnectionId: jest.fn(),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn(),
  newDepositAddress: jest.fn(),
  subscribeWallet: jest.fn()
}));
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");

const ORIGIN = "https://pay.example";
const OWN = ["wss://relay.bakery.example"];
const ADDRESS = "sattleme02c6047f94@breez.tips";
const FREE = { currency: "CHF", digits: 2, amount: null };
const NOW = Math.floor(Date.now() / 1000);
const team = deriveTeamKeys(walletSecret(testSeed()));
const call = {
  relays: DEFAULT_RELAYS,
  timeoutMs: 1000,
  channel: "account" as const,
  authKey: team.secretKey
};

jest.setTimeout(20_000);

/** The fake wallet: connected or not, handing out taprootAddress(1), (2), … */
const wallet = { connected: false, next: 0 };

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  mempool.resetMempool();
  Object.assign(wallet, { connected: false, next: 0 });
  jest.mocked(connectWallet).mockImplementation(async () => {
    wallet.connected = true;
  });
  jest.mocked(disconnectWallet).mockImplementation(async () => {
    wallet.connected = false;
  });
  jest.mocked(getWalletConnectionId).mockImplementation(() => (wallet.connected ? 1 : null));
  jest.mocked(getWalletId).mockResolvedValue(TEST_WALLET_ID);
  jest.mocked(subscribeWallet).mockImplementation((listener) => {
    const timer = setTimeout(listener, 0);
    return () => clearTimeout(timer);
  });
  jest.mocked(newDepositAddress).mockImplementation(async () => {
    if (!wallet.connected) throw new WalletError("notConnected", "No wallet is connected");
    wallet.next += 1;
    return taprootAddress(wallet.next);
  });
  jest.spyOn(paymentLinks, "getPaymentLinkOrigin").mockReturnValue(ORIGIN);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function saveProfile(lightningAddress = ADDRESS): Promise<void> {
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

/** The owner's device: its account open (done), its point of sale prepared. */
async function ownerDevice(): Promise<void> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  await saveProfile();
}

/** What a payer who opens `url` finds. */
function opened(url: string) {
  const fragment = parsePageFragment(url.slice(url.indexOf("#")));
  if (fragment.status !== "page") throw new Error("Not a payment page's link");
  return fetchPage(fragment.ref, 1000);
}

/** The newest record of `page` on `list`, with what each relay holds. */
async function recordOf({ id }: Pick<PaymentPage, "id">, list: readonly string[] = DEFAULT_RELAYS) {
  const keys = pageKeysOf(team, id);
  const found = await fetchPages(team, [{ id, keys }], { ...call, relays: list });
  return found!.get(id)!;
}

async function activeRecordOf(page: PaymentPage, list?: readonly string[]): Promise<ActivePage> {
  const value = (await recordOf(page, list)).newest?.value;
  if (value?.status !== "active") throw new Error("No active record");
  return value;
}

/** Publishes `record` as another of the owner's devices does. */
function publishRecord({ id }: Pick<PaymentPage, "id">, record: PageRecord) {
  return publishToRelays(pageEvent(team, pageKeysOf(team, id), record), call);
}

/** A page of another of the owner's devices: its seat, and its record when `updatedAt` is given. */
async function listedPage(
  { id = "ab".repeat(16), createdAt = NOW - 3600 } = {},
  updatedAt: number | null = createdAt
): Promise<PaymentPage> {
  const page: PaymentPage = { id, name: "Workshop", createdAt, ...FREE };
  await publishPage(team, page);
  if (updatedAt !== null) {
    const profile = (await teamProfile(getAccountSettings()!))!;
    await publishRecord(page, activePage(team, page, profile, DEFAULT_RELAYS, updatedAt));
  }
  return page;
}

/** The lot of `page` as its payers read it on `list`. */
function lotOf({ id }: Pick<PaymentPage, "id">, list: readonly string[] = DEFAULT_RELAYS) {
  return fetchPageLot({ team: team.publicKey }, pageKeysOf(team, id), "mainnet", list, 1000);
}

/** Makes the relays of `on` refuse the events of `author`, the others' taken as usual. */
function refuseAuthor(author: string, on: readonly string[]) {
  const publish = relays.publishEvent;
  return jest.spyOn(relays, "publishEvent").mockImplementation(async (url, event, options) => {
    if (event.pubkey === author && on.includes(url)) {
      throw new RelayRefusal(url, "blocked: not accepting events");
    }
    return publish(url, event, options);
  });
}

describe("a payment page's creation", () => {
  it("lists it and publishes what its payers read, its link opening it", async () => {
    await ownerDevice();
    const page = await createPaymentPage("  Workshop deposit ", {
      currency: "CHF",
      digits: 2,
      amount: 4500
    });

    expect(page).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/),
      name: "Workshop deposit",
      createdAt: expect.any(Number),
      currency: "CHF",
      digits: 2,
      amount: 4500
    });
    await expect(loadPaymentPages()).resolves.toEqual({
      pages: [page],
      roster: "read",
      newer: false
    });
    const url = paymentPageUrl(page)!;
    expect(url.startsWith(`${ORIGIN}/pay#p.`)).toBe(true);
    await expect(opened(url)).resolves.toEqual({
      status: "found",
      relays: DEFAULT_RELAYS,
      page: {
        version: 1,
        status: "active",
        label: "Workshop deposit",
        businessName: getAccountSettings()!.businessName,
        lightningAddress: ADDRESS,
        currency: "CHF",
        digits: 2,
        amount: 4500,
        registryKey: bytesToHex(deriveRegistryKey(team)),
        registryReader: deriveRegistryReader(team).publicKey,
        linkOwner: deriveLinkOwner(team).publicKey,
        relays: [...DEFAULT_RELAYS],
        updatedAt: page.createdAt
      }
    });
  });

  it("needs a name and a web app, and MAX_PAYMENT_PAGES at most, counted on a majority", async () => {
    await ownerDevice();
    await expect(createPaymentPage("   ", FREE)).rejects.toMatchObject({ code: "invalidName" });
    jest.mocked(paymentLinks.getPaymentLinkOrigin).mockReturnValue(null);
    await expect(createPaymentPage("Workshop", FREE)).rejects.toMatchObject({ code: "noWebApp" });
    expect(paymentPageUrl({ id: "ab".repeat(16) })).toBeNull();
    jest.mocked(paymentLinks.getPaymentLinkOrigin).mockReturnValue(ORIGIN);

    for (let index = 0; index < MAX_PAYMENT_PAGES; index += 1) {
      await listedPage({ id: index.toString(16).padStart(32, "0") }, null);
    }
    await expect(createPaymentPage("Workshop", FREE)).rejects.toMatchObject({ code: "tooMany" });
    // Fewer than a majority answer: the limit cannot be told, nothing is created.
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(createPaymentPage("Workshop", FREE)).rejects.toMatchObject({
      code: "unreachable"
    });
  });

  it.each([
    ["its record", team.publicKey],
    ["its seat", deriveRosterKeys(team).nostr.publicKey]
  ])("lists nothing when no majority takes %s", async (_what, author) => {
    await ownerDevice();
    const refused = refuseAuthor(author, majorityOf(DEFAULT_RELAYS));
    await expect(createPaymentPage("Workshop", FREE)).rejects.toMatchObject({
      code: "unreachable"
    });
    refused.mockRestore();
    await expect(loadPaymentPages()).resolves.toMatchObject({ pages: [] });
  });
});

describe("a payment page's record follows the account", () => {
  it("says its business's name, Lightning address, node and deadline as they change", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    const url = paymentPageUrl(page);

    await changeBusinessName("Fine Bakery");
    await saveProfile("bakery@breez.tips");
    const node = { url: "https://node.shop.ch", fallback: "none", payers: true } as const;
    await changeBitcoinNode(node);
    const dueSince = NOW - 86_400;
    await updateAccount({
      recoveryCheck: { verifiedAt: null, dueSince, aboveThresholdAt: dueSince }
    });
    await followAccountSettings();
    await syncTeamChannels();

    expect(await activeRecordOf(page)).toMatchObject({
      label: "Workshop",
      businessName: "Fine Bakery",
      lightningAddress: "bakery@breez.tips",
      bitcoinNode: { url: "https://node.shop.ch" },
      suspendedFrom: dueSince + RECOVERY_CHECK_WINDOW
    });
    // Its link never changes, and a node the owner keeps to itself is not in the record.
    expect(paymentPageUrl(page)).toBe(url);
    await changeBitcoinNode({ ...node, payers: false });
    await syncTeamChannels();
    expect(await activeRecordOf(page)).not.toHaveProperty("bitcoinNode");
  });

  it("says the business's contact, as it is set, changed then removed", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    expect(await activeRecordOf(page)).not.toHaveProperty("supportEmail");

    await changeSupportContact("supportEmail", "contact@maboutique.ch");
    await changeSupportContact("supportWebsite", "maboutique.ch/aide");
    await syncTeamChannels();
    const contact = {
      supportEmail: "contact@maboutique.ch",
      supportWebsite: "https://maboutique.ch/aide"
    };
    const said = await activeRecordOf(page);
    expect(said).toMatchObject(contact);
    // The same contact: nothing to publish again.
    await syncTeamChannels();
    expect((await activeRecordOf(page)).updatedAt).toBe(said.updatedAt);
    // A page made from then on says it at once.
    expect(await activeRecordOf(await createPaymentPage("Donations", FREE))).toMatchObject(contact);

    await changeSupportContact("supportEmail", "");
    await syncTeamChannels();
    const left = await activeRecordOf(page);
    expect(left).not.toHaveProperty("supportEmail");
    expect(left.supportWebsite).toBe(contact.supportWebsite);

    await removePaymentPage(page);
    expect((await recordOf(page)).newest?.value).toMatchObject({
      status: "removed",
      supportWebsite: contact.supportWebsite
    });
  });

  it("is published for a seat whose record no relay holds, and dated again after a month", async () => {
    await ownerDevice();
    const page = await listedPage({}, null);
    await syncTeamChannels();
    const first = await activeRecordOf(page);

    await syncTeamChannels(() => first.updatedAt + 29 * 86_400);
    expect((await activeRecordOf(page)).updatedAt).toBe(first.updatedAt);
    await syncTeamChannels(() => first.updatedAt + 31 * 86_400);
    expect((await activeRecordOf(page)).updatedAt).toBe(first.updatedAt + 31 * 86_400);
  });

  it("is given as it is to the relays that lack it", async () => {
    await ownerDevice();
    const late = DEFAULT_RELAYS.at(-1)!;
    relays.unreachable.add(late);
    const page = await createPaymentPage("Workshop", FREE);
    relays.unreachable.clear();
    const { newest } = await recordOf(page);

    await syncTeamChannels();
    expect((await recordOf(page, [late])).newest?.event.id).toBe(newest!.event.id);
  });

  it("never lowers the export epoch it names", async () => {
    await ownerDevice();
    const page = await listedPage();
    const held = await activeRecordOf(page);
    const registryEpoch = { epoch: 3, reader: deriveLinkOwner(team).publicKey };
    await publishRecord(page, { ...held, registryEpoch, updatedAt: held.updatedAt + 1 });

    await changeBusinessName("Fine Bakery");
    await syncTeamChannels();
    expect(await activeRecordOf(page)).toMatchObject({
      businessName: "Fine Bakery",
      registryEpoch: { epoch: 3 }
    });
  });

  it("names the export epoch this device knows", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    expect(await activeRecordOf(page)).not.toHaveProperty("registryEpoch");
    noteOwnerEpoch(TEST_WALLET_ID, 2);
    await syncTeamChannels();
    expect(await activeRecordOf(page)).toMatchObject({ registryEpoch: { epoch: 2 } });
  });
});

describe("a payment page's removal", () => {
  it("says so to its payers, whose it was kept, empties its lot, and takes it off the list", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    await syncPageLots();
    expect((await lotOf(page))?.addresses).toHaveLength(PAGE_LOT_SIZE);

    await removePaymentPage(page);

    const found = await opened(paymentPageUrl(page)!);
    expect(found).toEqual({
      status: "removed",
      relays: DEFAULT_RELAYS,
      page: {
        version: 1,
        status: "removed",
        businessName: getAccountSettings()!.businessName,
        lightningAddress: ADDRESS,
        linkOwner: deriveLinkOwner(team).publicKey,
        updatedAt: expect.any(Number)
      }
    });
    await expect(loadPaymentPages()).resolves.toMatchObject({ pages: [] });
    expect((await rosterOn(team)).removed).toEqual([
      expect.objectContaining({ role: "page", id: page.id, name: "Workshop" })
    ]);
    expect(await lotOf(page)).toMatchObject({ addresses: [], tags: [] });
    // Nothing is given to it any more.
    await syncPageLots();
    await syncTeamChannels();
    expect((await lotOf(page))?.addresses).toEqual([]);
    expect((await recordOf(page)).newest?.value.status).toBe("removed");
  });

  it("changes nothing without a majority of the relays", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(removePaymentPage(page)).rejects.toMatchObject({ code: "unreachable" });
    relays.unreachable.clear();
    await expect(loadPaymentPages()).resolves.toMatchObject({ pages: [page] });
  });

  it("stays listed while no majority records it, then the sync does, from its record's date", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    const refused = refuseAuthor(
      deriveRosterKeys(team).nostr.publicKey,
      majorityOf(DEFAULT_RELAYS)
    );
    await expect(removePaymentPage(page)).rejects.toMatchObject({ code: "removalUnsaved" });
    refused.mockRestore();
    const removedAt = (await recordOf(page)).newest!.value.updatedAt;

    await syncTeamChannels();
    expect((await rosterOn(team)).removed).toEqual([
      expect.objectContaining({ id: page.id, removedAt })
    ]);
  });

  it("made on another device is final here, its date kept", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    const removedAt = NOW + 60;
    await publishRecord(page, removedPage(await activeRecordOf(page), removedAt));
    await changeBusinessName("Fine Bakery");
    await syncTeamChannels();
    expect((await recordOf(page)).newest?.value).toMatchObject({ status: "removed" });
    expect((await rosterOn(team)).removed).toEqual([
      expect.objectContaining({ id: page.id, removedAt })
    ]);
  });

  it("goes with the whole team's, for an account deleted", async () => {
    await ownerDevice();
    const pages = [
      await createPaymentPage("Workshop", FREE),
      await createPaymentPage("Donations", FREE)
    ];
    await expect(removeAllSeats()).resolves.toBe(2);
    for (const page of pages) {
      expect((await recordOf(page)).newest?.value).toMatchObject({
        status: "removed",
        businessName: getAccountSettings()!.businessName
      });
    }
    expect((await rosterOn(team)).active).toEqual([]);
  });
});

describe("a payment page's seat", () => {
  const YEAR_OLD = NOW - ROSTER_REFRESH_SECONDS - 86_400;

  it("is dated again after a year while its record is active", async () => {
    await ownerDevice();
    await listedPage({ createdAt: YEAR_OLD }, NOW - 60);
    await syncTeamChannels();
    const address = seatAddress(deriveRosterKeys(team), { role: "page", id: "ab".repeat(16) });
    const seats = (relays.stored.get(DEFAULT_RELAYS[0]) ?? []).filter(({ tags }) =>
      tags.some(([name, value]) => name === "d" && value === address)
    );
    expect(seats).toHaveLength(1);
    expect(seats[0]!.created_at).toBeGreaterThanOrEqual(NOW);
    // Its creation stays the seat's own.
    await expect(loadPaymentPages()).resolves.toMatchObject({ pages: [{ createdAt: YEAR_OLD }] });
  });

  it("is never written over, nor its record, by an app that does not read their format", async () => {
    await ownerDevice();
    const id = "ab".repeat(16);
    const page = await listedPage({ id });
    const roster = deriveRosterKeys(team);
    const keys = pageKeysOf(team, id);
    const kept = (event: { id: string }) =>
      DEFAULT_RELAYS.every((relay) => relays.stored.get(relay)?.some(({ id }) => id === event.id));
    const record = sealRecord({
      type: "payment-page",
      value: { version: 2, updatedAt: NOW },
      signer: team.secretKey,
      encryptionKey: keys.record.encryptionKey,
      address: keys.record.address,
      createdAt: NOW
    });
    await publishToRelays(record, call);
    await changeBusinessName("Fine Bakery");
    await syncTeamChannels();
    expect(kept(record)).toBe(true);

    const seat = sealRecord({
      type: "team-seat",
      value: { version: 6, role: "page", id },
      signer: roster.nostr.secretKey,
      encryptionKey: roster.encryptionKey,
      address: seatAddress(roster, { role: "page", id }),
      createdAt: NOW
    });
    await publishToRelays(seat, call);
    await syncTeamChannels();
    await syncPageLots();
    await expect(removePaymentPage(page)).rejects.toThrow();
    expect(kept(seat)).toBe(true);
    expect(kept(record)).toBe(true);
    await expect(loadPaymentPages()).resolves.toMatchObject({ newer: true });
  });
});

describe("a change of the account's relays", () => {
  it("leads the links already printed to the new list, the lot copied as it is", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    await syncPageLots();
    const lot = await lotOf(page);
    const printed = paymentPageUrl(page)!;

    await changeRelays(OWN);

    await expect(opened(printed)).resolves.toMatchObject({
      status: "found",
      relays: OWN,
      page: { label: "Workshop", relays: OWN }
    });
    expect(await activeRecordOf(page, DEFAULT_RELAYS)).toMatchObject({ relays: OWN });
    expect(await lotOf(page, OWN)).toEqual(lot);
    await expect(loadPaymentPages()).resolves.toMatchObject({ pages: [page] });
    // A link copied from now on names the new list.
    const url = paymentPageUrl(page)!;
    expect(url).not.toBe(printed);
    await expect(opened(url)).resolves.toMatchObject({ status: "found", relays: OWN });
  });

  it("is refused while the new list takes nothing: the page stays where it is", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    for (const relay of OWN) relays.unreachable.add(relay);
    await expect(changeRelays(OWN)).rejects.toThrow();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await expect(opened(paymentPageUrl(page)!)).resolves.toMatchObject({
      status: "found",
      relays: DEFAULT_RELAYS
    });
  });

  it("records on both lists a removal made elsewhere", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    await publishRecord(page, removedPage(await activeRecordOf(page), NOW + 60));
    await changeRelays(OWN);
    for (const list of [DEFAULT_RELAYS, OWN]) {
      expect((await rosterOn(team, list)).removed).toEqual([
        expect.objectContaining({ id: page.id, removedAt: NOW + 60 })
      ]);
    }
  });
});

describe("a payment page's lot", () => {
  /** A lease of `address` by a payer's sale of the business, ended unless `expiresAt` says. */
  async function lease(address: string, expiresAt = NOW - 86_400, sale = 1) {
    const registry = saleRegistry(deriveBusinessRegistry(team), new Uint8Array(32).fill(sale));
    const createdAt = expiresAt - 900;
    await publishToRelays(
      leaseEvent(
        registry,
        { address, sats: 49_000n, invoice: null, createdAt, expiresAt, confirmed: true },
        { fiat: { minor: 2450, digits: 2, currency: "CHF" }, note: "Workshop" },
        createdAt
      ),
      { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 }
    );
    return registry;
  }

  const numbered = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, index) => taprootAddress(from + index));

  it('is filled to PAGE_LOT_SIZE, each address with its tag, "On-chain payments" off', async () => {
    await ownerDevice();
    await updateAccount({ onchainPayments: false });
    const page = await createPaymentPage("Workshop", FREE);
    const heard: boolean[] = [];
    const unsubscribe = subscribePageFill(() => heard.push(pageFillRunning()));
    await syncPageLots();
    unsubscribe();

    const lot = (await lotOf(page))!;
    expect(lot.addresses).toEqual(numbered(1, PAGE_LOT_SIZE));
    const issueKey = deriveIssueKey(team);
    expect(lot.tags).toEqual(lot.addresses.map((address) => issueTag(issueKey, page.id, address)));
    expect(wallet.connected).toBe(false);
    expect([heard[0], heard.at(-1)]).toEqual([true, false]);

    // Full: left alone, no explorer asked.
    await syncPageLots();
    expect(await lotOf(page)).toEqual(lot);
    expect(wallet.next).toBe(PAGE_LOT_SIZE);
    expect(mempool.chain.calls).toEqual([]);
  });

  it("gives no two pages one address", async () => {
    await ownerDevice();
    const pages = [
      await createPaymentPage("Workshop", FREE),
      await createPaymentPage("Donations", FREE)
    ];
    await syncPageLots();
    const given = (await Promise.all(pages.map((page) => lotOf(page)))).flatMap(
      (lot) => lot!.addresses
    );
    expect(new Set(given).size).toBe(2 * PAGE_LOT_SIZE);
  });

  it("loses the addresses the wallet's deposits paid, no explorer asked", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    await syncPageLots();
    const [paid, unpaid, paidLongAgo, withdrawn] = numbered(1, 4) as [
      string,
      string,
      string,
      string
    ];
    await lease(paid);
    await lease(unpaid);
    await lease(paidLongAgo, NOW - 400 * 86_400);
    const registry = await lease(withdrawn);
    await publishToRelays(withdrawalEvent(registry, withdrawn, NOW), call);
    // Ended unpaid: each serves again.
    const full = await lotOf(page);
    await syncPageLots();
    expect(await lotOf(page)).toEqual(full);
    expect(full).not.toHaveProperty("paid");

    await keepReadDeposits(
      team,
      new Map([
        ["01".repeat(32), { addresses: [paid], sentAt: NOW, settled: true }],
        ["02".repeat(32), { addresses: [paidLongAgo], sentAt: null, settled: true }]
      ])
    );
    await syncPageLots();

    const lot = (await lotOf(page))!;
    expect(lot.addresses).toEqual([unpaid, withdrawn, ...numbered(5, PAGE_LOT_SIZE + 2)]);
    // For the owner's other devices, which no longer find the leases of those gone.
    expect(lot.paid).toBe(true);
    expect(mempool.chain.calls).toEqual([]);
  });

  it("is left as it is when a newer app wrote it, or while no majority answers", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    const keys = pageKeysOf(team, page.id);
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await syncPageLots();
    relays.unreachable.clear();
    expect(wallet.next).toBe(0);

    const newer = sealRecord({
      type: "payment-page-lot",
      value: { version: 2, updatedAt: NOW },
      signer: team.secretKey,
      encryptionKey: keys.lot.encryptionKey,
      address: keys.lot.address,
      createdAt: NOW
    });
    await publishToRelays(newer, call);
    await syncPageLots();
    expect(wallet.next).toBe(0);
    expect(relays.stored.get(DEFAULT_RELAYS[0])).toContainEqual(newer);
    await expect(readPageAvailability(team, [page.id], call)).resolves.toEqual(
      new Map([[page.id, "newer"]])
    );
  });

  it("has each address vouched for, while the business has a domain", async () => {
    await ownerDevice();
    await updateAccount({ domain: { name: "cafedulac.ch", provenAt: null } });
    const page = await createPaymentPage("Workshop", FREE);
    await syncPageLots();
    const { addresses } = (await lotOf(page))!;
    await expect(
      vouchedAddresses(deriveLinkOwner(team).publicKey, addresses, DEFAULT_RELAYS)
    ).resolves.toEqual(new Set(addresses));
  });

  it("tells how many of its addresses are free, and until when the others are held", async () => {
    await ownerDevice();
    const page = await createPaymentPage("Workshop", FREE);
    await publishToRelays(
      pageLotEvent(team, pageKeysOf(team, page.id), {
        addresses: numbered(1, 3),
        tags: numbered(1, 3).map((address) => issueTag(deriveIssueKey(team), page.id, address)),
        updatedAt: NOW
      }),
      call
    );
    await lease(taprootAddress(1), NOW + 600);
    await lease(taprootAddress(2), NOW - 86_400, 2);
    const read = await readPageAvailability(team, [page.id], call);
    expect(read?.get(page.id)).toMatchObject({ addresses: numbered(1, 3) });
    const reading = read!.get(page.id);
    if (!reading || reading === "newer") throw new Error("Not read");
    expect(availabilityAt(reading, NOW, PAGE_LOT_SIZE)).toMatchObject({
      available: 2,
      inUse: 1,
      toRenew: PAGE_LOT_SIZE - 3
    });
  });
});
