import { bytesToHex } from "@noble/hashes/utils.js";

import { INTEGRATION_LOT_SIZE } from "@/config/onchain";
import { majority } from "@/config/registry";
import { DEFAULT_RELAYS } from "@/config/relays";
import { ASSISTANT_LOT_SIZE, MEMBER_LOT_SIZE } from "@/config/team";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  getAccountTeamKeys,
  updateAccount
} from "@/features/account/session";
import { resetDeviceRelays } from "@/features/relays/device-relays";
import { changeRelays, replaceAccountRetiredRelays } from "@/features/settings/account-settings";
import { assistantKeysOf } from "@/features/team/assistants";
import { syncIntegrationAddresses } from "@/features/team/integration-addresses";
import {
  lotAddresses,
  resetUsedPublications,
  syncMemberLot
} from "@/features/team/member-addresses";
import { moveTeam, syncTeamChannels } from "@/features/team/owner";
import { syncEmployeeAddresses } from "@/features/team/owner-addresses";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { WalletError } from "@/lib/breez/errors";
import {
  connectWallet,
  disconnectWallet,
  getWalletConnectionId,
  getWalletId,
  newDepositAddress,
  subscribeWallet
} from "@/lib/breez/wallet";
import { deriveIntegrationKeys } from "@/lib/integrations/keys";
import { fetchIntegrationLots, integrationLotEvent } from "@/lib/integrations/onchain-lot";
import { readLog } from "@/lib/log/log";
import type { NostrEvent } from "@/lib/nostr/event";
import { publishToRelays } from "@/lib/nostr/pool";
import { RECORD_KIND } from "@/lib/nostr/record";
import { RelayRefusal } from "@/lib/nostr/relay-errors";
import { currentRelays } from "@/lib/relays/current";
import { fetchChannel } from "@/lib/team/channel";
import {
  deriveMemberKeys,
  integrationSecretKey,
  memberSecret,
  newMemberId,
  type MemberKeys,
  type TeamKeys
} from "@/lib/team/keys";
import { MEMBERSHIP_VERSION } from "@/lib/team/membership";
import { saveMembership } from "@/lib/team/membership-store";
import { deviceEvent, publishMemberRecord } from "@/lib/team/member-records";
import { fetchLot, fetchLotStates, lotRecordAddress, usedEvent } from "@/lib/team/onchain-lot";
import type { Assistant, Integration, TeamMember } from "@/lib/team/roster";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount } from "../../jest/account";
import { taprootAddress } from "../../jest/bitcoin";
import { publishAssistant, publishIntegration, publishMember } from "../../jest/roster";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf } from "../../jest/relay-lists";

/*
 * The lots of on-chain addresses through a change of the account's relays: an integration's
 * server, an assistant's MCP server and an employee's device read their lot on the relays their
 * channel names, and stop at a majority of them (checkout-spec SPEC.md §31, sattleme/mcp-server
 * SPEC.md §10). A change copies every lot, as it is, to a majority of the new list before any
 * channel names it (src/features/team/owner.ts moveTeam), and the owner's fillings give a lot they
 * leave as it is to the relays of the account's list that lack it (integration-addresses.ts,
 * owner-addresses.ts): an account whose change left its lots behind is repaired at the next unlock.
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
// The table of the relays sattle.me retired, as it is: a test retires a relay of the default list.
jest.mock("../config/relays", () => {
  const actual = jest.requireActual<typeof import("../config/relays")>("../config/relays");
  return { ...actual, RETIRED_RELAYS: new Map(actual.RETIRED_RELAYS) };
});

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");
const retiredTable = jest.requireMock<{ RETIRED_RELAYS: Map<string, string> }>(
  "../config/relays"
).RETIRED_RELAYS;

const NOW = Math.floor(Date.now() / 1000);
const ADDRESS = "sattleme02c6047f94@breez.tips";
/** Two relays of the account's list kept, six added. */
const ADDED = Array.from({ length: 6 }, (_, i) => `wss://relay-${i + 1}.bakery.example`);
const NEXT = [DEFAULT_RELAYS[0]!, DEFAULT_RELAYS[1]!, ...ADDED];
/** A list without a relay of the account's. */
const ELSEWHERE = Array.from({ length: 5 }, (_, i) => `wss://elsewhere-${i + 1}.example`);

/** The fake wallet: connected or not, handing out taprootAddress(1), (2), … */
const wallet = { connected: false, next: 0 };

jest.setTimeout(30_000);

beforeEach(() => {
  jest.clearAllMocks();
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  secureStore.resetSecureStore();
  resetDeviceRelays();
  resetUsedPublications();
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
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

/** The owner's device: its account open (done), its point of sale prepared; its team keys. */
async function ownerDevice(): Promise<TeamKeys> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: ADDRESS,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
  return getAccountTeamKeys()!;
}

const INTEGRATION: Integration = {
  id: "0123456789abcdef0123456789abcdef",
  name: "Shopify store",
  createdAt: NOW - 3600,
  platform: "shopify"
};

const ASSISTANT: Assistant = {
  id: "fedcba9876543210fedcba9876543210",
  name: "Claude",
  createdAt: NOW - 3600
};

function member(name: string): TeamMember {
  return { id: newMemberId(), name, role: "employee", invitedAt: NOW - 3600 };
}

const integrationKeys = (team: TeamKeys, integration: Integration = INTEGRATION) =>
  deriveIntegrationKeys(integrationSecretKey(team, integration.id));

const memberKeys = (team: TeamKeys, of: TeamMember): MemberKeys =>
  deriveMemberKeys(memberSecret(team, of.id));

/** The device of `of` joined: its record is on `list`. */
async function joined(team: TeamKeys, of: TeamMember, list: readonly string[] = DEFAULT_RELAYS) {
  const keys = memberKeys(team, of);
  await publishMemberRecord(
    keys,
    deviceEvent(keys, { version: 1, deviceId: "f".repeat(32), platform: "ios", joinedAt: NOW }),
    list
  );
}

/** The event at `d` (the team's) that `relay` holds, if any. */
function heldOn(relay: string, d: string): NostrEvent | undefined {
  return (relays.stored.get(relay) ?? []).find(
    (event) => event.kind === RECORD_KIND && event.tags.some(([name, v]) => name === "d" && v === d)
  );
}

/** The relays of `list` that hold `event` itself. */
function holding(event: NostrEvent, list: readonly string[]): string[] {
  const d = event.tags.find(([name]) => name === "d")![1]!;
  return list.filter((relay) => heldOn(relay, d)?.id === event.id);
}

/** Takes `event` off the relays of `list`, as relays that never got it. */
function dropFrom(event: NostrEvent, list: readonly string[]): void {
  for (const relay of list) {
    relays.stored.set(
      relay,
      (relays.stored.get(relay) ?? []).filter((other) => other.id !== event.id)
    );
  }
}

/** The integration's lot, as its server reads it on `list`. */
async function integrationLotOn(team: TeamKeys, list: readonly string[]) {
  const found = await fetchIntegrationLots(
    team,
    [{ id: INTEGRATION.id, keys: integrationKeys(team) }],
    "mainnet",
    { relays: list, channel: "account", timeoutMs: 1000, authKey: team.secretKey }
  );
  return found?.get(INTEGRATION.id)?.lot ?? null;
}

/** The event of the lot at `d` on the account's relays, as filled. */
function lotEventAt(d: string): NostrEvent {
  return heldOn(DEFAULT_RELAYS[0]!, d)!;
}

/**
 * Makes the relays of `list` refuse every event at `d`, as relays that do not take it; the others
 * as usual. Returns the function that ends it.
 */
function refuseAt(d: string, list: readonly string[]): () => void {
  const publish = relays.publishEvent;
  const spy = jest.spyOn(relays, "publishEvent").mockImplementation(async (url, event, options) => {
    if (list.includes(url) && event.tags.some(([name, v]) => name === "d" && v === d)) {
      throw new RelayRefusal(url, "blocked: not accepting events");
    }
    return publish(url, event, options);
  });
  return () => spy.mockRestore();
}

/**
 * How many relays of NEXT held the lot at `d` when the channel at `channel` first went to a relay
 * added (a channel naming NEXT: the only one published there): none may name the new list before
 * its lot is there. Null while none went.
 */
function lotWhenChannelMoves(d: string, channel: string) {
  const seen = { held: null as number | null };
  const publish = relays.publishEvent;
  jest.spyOn(relays, "publishEvent").mockImplementation(async (url, event, options) => {
    if (
      seen.held === null &&
      ADDED.includes(url) &&
      event.tags.some(([name, v]) => name === "d" && v === channel)
    ) {
      seen.held = NEXT.filter((relay) => heldOn(relay, d) !== undefined).length;
    }
    return publish(url, event, options);
  });
  return seen;
}

/** Resolves once `condition` holds, checked every few milliseconds. */
async function until(condition: () => boolean | Promise<boolean>): Promise<void> {
  for (let tries = 0; !(await condition()); tries += 1) {
    if (tries > 2000) throw new Error("The condition never held");
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

/** A promise `open()` resolves. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/** The journal's entries of `event` since `since` (Date.now()). */
function logged(event: string, since: number): number {
  return readLog().entries.filter((entry) => entry.at >= since && entry.event === event).length;
}

describe("an integration's lot, at a change of relays", () => {
  it("is on a majority of the new list before its channel names it, as it is, then on all of it", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    await syncIntegrationAddresses();
    const { lotAddress, channel } = integrationKeys(team);
    const lot = lotEventAt(lotAddress);
    jest.mocked(newDepositAddress).mockClear();
    const seen = lotWhenChannelMoves(lotAddress, channel.address);

    await changeRelays(NEXT);

    expect(getAccountSettings()?.relays).toEqual(NEXT);
    // The very lot (same id: same addresses and date), on a majority of the new list before its
    // channel named it.
    expect(seen.held).toBeGreaterThanOrEqual(majority(NEXT.length));
    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    await until(() => holding(lot, NEXT).length === NEXT.length);
    // Each relay of the new list gives it: every order offers on-chain, whichever answer first.
    for (const relay of NEXT) {
      expect((await integrationLotOn(team, [relay]))?.addresses).toHaveLength(INTEGRATION_LOT_SIZE);
    }
    // Its server follows its channel there.
    await expect(
      fetchChannel(team.publicKey, integrationKeys(team), 1000, NEXT)
    ).resolves.toMatchObject({
      status: "found",
      channel: { relays: NEXT }
    });
    expect(newDepositAddress).not.toHaveBeenCalled();
  });

  it("refuses the change while the relays added do not take it: no channel names them, the list stays", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    await syncTeamChannels();
    await syncIntegrationAddresses();
    const keys = integrationKeys(team);
    const restore = refuseAt(keys.lotAddress, ADDED);
    try {
      await expect(changeRelays(NEXT)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      restore();
    }

    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    // No relay holds a channel naming the new list: its server stays where its lot is.
    for (const relay of DEFAULT_RELAYS) {
      await expect(fetchChannel(team.publicKey, keys, 1000, [relay])).resolves.toMatchObject({
        status: "found",
        channel: { relays: [...DEFAULT_RELAYS] }
      });
    }
    for (const relay of ADDED) {
      await expect(fetchChannel(team.publicKey, keys, 1000, [relay])).resolves.toMatchObject({
        status: "notFound"
      });
    }
    expect((await integrationLotOn(team, DEFAULT_RELAYS))?.addresses).toHaveLength(
      INTEGRATION_LOT_SIZE
    );
  });

  it("refuses the move when no majority of the list left gives it", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    await syncIntegrationAddresses();
    const keys = integrationKeys(team);
    for (const relay of majorityOf(DEFAULT_RELAYS)) {
      relays.failingTags.set(relay, new Set([keys.lotAddress]));
    }

    await expect(moveTeam(NEXT)).rejects.toMatchObject({ code: "unreachable" });

    relays.failingTags.clear();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await expect(fetchChannel(team.publicKey, keys, 1000, NEXT)).resolves.toMatchObject({
      status: "notFound"
    });
  });

  it("never holds back the change of an integration that has none yet", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);

    await changeRelays(NEXT);

    await expect(
      fetchChannel(team.publicKey, integrationKeys(team), 1000, NEXT)
    ).resolves.toMatchObject({ status: "found", channel: { relays: NEXT } });
    expect(newDepositAddress).not.toHaveBeenCalled();
  });

  it("copies a lot of a newer format as it is, never written again", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    const keys = integrationKeys(team);
    // A newer app of the owner's wrote it.
    const newer = integrationLotEvent(team, keys, {
      version: 2,
      addresses: [taprootAddress(1)],
      updatedAt: NOW - 60
    } as never);
    await publishToRelays(newer, {
      relays: DEFAULT_RELAYS,
      channel: "account",
      timeoutMs: 1000,
      authKey: team.secretKey
    });

    // (A change of the owner's waits until its payments can be told: the team's move alone.)
    await moveTeam(NEXT);

    expect(holding(newer, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    await syncIntegrationAddresses();
    for (const relay of NEXT) expect(heldOn(relay, keys.lotAddress)?.id ?? newer.id).toBe(newer.id);
    expect(newDepositAddress).not.toHaveBeenCalled();
  });

  it("leaves a newer copy a relay added holds", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    await syncIntegrationAddresses();
    const keys = integrationKeys(team);
    const lot = lotEventAt(keys.lotAddress);
    const newer = integrationLotEvent(team, keys, {
      version: 1,
      addresses: [taprootAddress(500)],
      updatedAt: lot.created_at + 10
    });
    await publishToRelays(newer, {
      relays: [ADDED[0]!],
      channel: "account",
      timeoutMs: 1000,
      authKey: team.secretKey
    });

    await changeRelays(NEXT);

    expect(getAccountSettings()?.relays).toEqual(NEXT);
    expect(heldOn(ADDED[0]!, keys.lotAddress)?.id).toBe(newer.id);
    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
  });

  it("follows the replacement of a relay sattle.me retired", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    await syncIntegrationAddresses();
    const lot = lotEventAt(integrationKeys(team).lotAddress);
    const retired = DEFAULT_RELAYS[0]!;
    const fresh = "wss://fresh.example.com";
    retiredTable.set(retired, fresh);
    try {
      await replaceAccountRetiredRelays();
      const list = getAccountSettings()!.relays;
      expect(list).toContain(fresh);
      expect(list).not.toContain(retired);
      expect(holding(lot, [fresh])).toEqual([fresh]);
      expect(holding(lot, list).length).toBeGreaterThanOrEqual(majority(list.length));
    } finally {
      retiredTable.delete(retired);
    }
  });
});

/** The account's relays and those NEXT adds: where the roster's records go in these tests. */
const BOTH = [...DEFAULT_RELAYS, ...ADDED];

/**
 * The account moved to NEXT by an app that left its lots behind (their copy in the background
 * lost): its records there (published to BOTH), its lots on the two relays kept only.
 */
async function movedLeavingBehind(): Promise<void> {
  await updateAccount({ relays: NEXT });
}

describe("an integration's lot an earlier change of relays left behind", () => {
  it("is given, as it is, to the relays of the account's list that lack it, at the next unlock", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION, { relays: BOTH });
    await syncIntegrationAddresses();
    const lot = lotEventAt(integrationKeys(team).lotAddress);
    await movedLeavingBehind();
    expect(holding(lot, NEXT)).toHaveLength(2);
    jest.mocked(connectWallet).mockClear();
    jest.mocked(newDepositAddress).mockClear();

    await syncIntegrationAddresses();

    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    await until(() => holding(lot, NEXT).length === NEXT.length);
    expect(connectWallet).not.toHaveBeenCalled();
    expect(newDepositAddress).not.toHaveBeenCalled();
  });

  it("is given at once, while the wallet fills another integration's", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION, { relays: BOTH });
    await syncIntegrationAddresses();
    const lot = lotEventAt(integrationKeys(team).lotAddress);
    await movedLeavingBehind();
    // A second integration, created since: its lot waits for the wallet, held.
    const second: Integration = { ...INTEGRATION, id: "ab".repeat(16), name: "WooCommerce" };
    await publishIntegration(team, second, { relays: NEXT });
    const resume = gate();
    jest.mocked(newDepositAddress).mockImplementation(async () => {
      await resume.opened;
      wallet.next += 1;
      return taprootAddress(wallet.next);
    });

    const filling = syncIntegrationAddresses();
    try {
      await until(() => holding(lot, NEXT).length === NEXT.length);
    } finally {
      resume.open();
    }
    await filling;
    // The first one's never written again.
    expect(heldOn(NEXT[0]!, integrationKeys(team).lotAddress)?.id).toBe(lot.id);
  });

  it("never replaces a newer copy, nor touches a lot of a newer format", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION, { relays: BOTH });
    await syncIntegrationAddresses();
    const keys = integrationKeys(team);
    const lot = lotEventAt(keys.lotAddress);
    await movedLeavingBehind();
    // A relay that did not answer the read holds a newer copy.
    const newer = integrationLotEvent(team, keys, {
      version: 1,
      addresses: [taprootAddress(500)],
      updatedAt: lot.created_at + 10
    });
    await publishToRelays(newer, {
      relays: [ADDED[0]!],
      channel: "account",
      timeoutMs: 1000,
      authKey: team.secretKey
    });
    relays.failingTags.set(ADDED[0]!, new Set([keys.lotAddress]));

    await syncIntegrationAddresses();
    relays.failingTags.clear();

    await until(() => holding(lot, ADDED.slice(1)).length === ADDED.length - 1);
    expect(heldOn(ADDED[0]!, keys.lotAddress)?.id).toBe(newer.id);

    // A lot of a newer format, on two relays: left as it is, given to none.
    const newest = integrationLotEvent(team, keys, {
      version: 2,
      addresses: [taprootAddress(600)],
      updatedAt: lot.created_at + 20
    } as never);
    await publishToRelays(newest, {
      relays: NEXT.slice(0, 2),
      channel: "account",
      timeoutMs: 1000,
      authKey: team.secretKey
    });
    const calls = relays.calls.length;

    await syncIntegrationAddresses();

    expect(
      relays.calls
        .slice(calls)
        .filter(
          ({ operation, event }) =>
            operation === "publish" &&
            event?.tags.some(([name, v]) => name === "d" && v === keys.lotAddress)
        )
    ).toEqual([]);
    expect(holding(newest, NEXT)).toEqual(NEXT.slice(0, 2));
  });

  it("is told to the journal once, without a new address, when the relays lacking it refuse it", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION, { relays: BOTH });
    await syncIntegrationAddresses();
    const lot = lotEventAt(integrationKeys(team).lotAddress);
    await movedLeavingBehind();
    for (const relay of ADDED) relays.readOnly.add(relay);
    jest.mocked(newDepositAddress).mockClear();
    const since = Date.now();

    await expect(syncIntegrationAddresses()).resolves.toBeUndefined();

    expect(
      logged("No majority of the relays took the integrations' on-chain addresses", since)
    ).toBe(1);
    expect(newDepositAddress).not.toHaveBeenCalled();
    expect(holding(lot, NEXT)).toHaveLength(2);
  });

  it("is filled on the new list when a change of relays came while it filled", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    // The wallet waits before its 26th address.
    const resume = gate();
    jest.mocked(newDepositAddress).mockImplementation(async () => {
      if (wallet.next === 25) await resume.opened;
      wallet.next += 1;
      return taprootAddress(wallet.next);
    });
    let clock = NOW;
    const filling = syncIntegrationAddresses({ now: () => (clock += 1) });
    await until(
      async () => (await integrationLotOn(team, DEFAULT_RELAYS))?.addresses.length === 20
    );

    await changeRelays(NEXT);
    resume.open();
    await filling;

    // The filling went on on the list left; the one that follows gives the full lot to the new
    // list: a majority of it holds it, the relays added included.
    const full = async (relay: string) =>
      (await integrationLotOn(team, [relay]))?.addresses.length === INTEGRATION_LOT_SIZE;
    await until(async () => {
      const held = await Promise.all(NEXT.map(full));
      return held.filter(Boolean).length >= majority(NEXT.length);
    });
    expect(await full(ADDED[0]!)).toBe(true);
  });
});

describe("an employee's or an assistant's lot, at a change of relays", () => {
  it("is on a majority of the new list before the employee's channel names it, as it is", async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice);
    await joined(team, alice);
    await syncEmployeeAddresses();
    const keys = memberKeys(team, alice);
    const lot = lotEventAt(lotRecordAddress(keys));
    const seen = lotWhenChannelMoves(lotRecordAddress(keys), keys.channel.address);

    await changeRelays(NEXT);

    expect(seen.held).toBeGreaterThanOrEqual(majority(NEXT.length));
    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    expect((await fetchLot(team.publicKey, keys, "mainnet", NEXT))?.addresses).toHaveLength(
      MEMBER_LOT_SIZE
    );
  });

  it("is on a majority of the new list before the assistant's channel names it, as it is", async () => {
    const team = await ownerDevice();
    await publishAssistant(team, ASSISTANT);
    await syncEmployeeAddresses();
    const keys = assistantKeysOf(team, ASSISTANT.id).member;
    const lot = lotEventAt(lotRecordAddress(keys));
    const seen = lotWhenChannelMoves(lotRecordAddress(keys), keys.channel.address);

    await changeRelays(NEXT);

    expect(seen.held).toBeGreaterThanOrEqual(majority(NEXT.length));
    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    const states = await fetchLotStates(
      team,
      [{ id: ASSISTANT.id, keys }],
      "mainnet",
      team.secretKey,
      majorityOf(NEXT)
    );
    expect(states?.get(ASSISTANT.id)?.lot).toMatchObject({ version: 2 });
    expect(states?.get(ASSISTANT.id)?.lot?.addresses).toHaveLength(ASSISTANT_LOT_SIZE);
  });

  it("refuses the change while the relays added do not take an employee's: its channel stays", async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice);
    await joined(team, alice);
    await syncTeamChannels();
    await syncEmployeeAddresses();
    const keys = memberKeys(team, alice);
    const restore = refuseAt(lotRecordAddress(keys), ADDED);
    try {
      await expect(changeRelays(NEXT)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      restore();
    }

    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await expect(fetchChannel(team.publicKey, keys, 1000, DEFAULT_RELAYS)).resolves.toMatchObject({
      status: "found",
      channel: { relays: [...DEFAULT_RELAYS] }
    });
    for (const relay of ADDED) {
      await expect(fetchChannel(team.publicKey, keys, 1000, [relay])).resolves.toMatchObject({
        status: "notFound"
      });
    }
  });

  it("refuses the change when no majority of the list left gives an employee's", async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice);
    await joined(team, alice);
    await syncEmployeeAddresses();
    const keys = memberKeys(team, alice);
    for (const relay of majorityOf(DEFAULT_RELAYS)) {
      relays.failingTags.set(relay, new Set([lotRecordAddress(keys)]));
    }

    await expect(changeRelays(NEXT)).rejects.toMatchObject({ code: "unreachable" });

    relays.failingTags.clear();
    expect(getAccountSettings()?.relays).toEqual(DEFAULT_RELAYS);
    await expect(fetchChannel(team.publicKey, keys, 1000, NEXT)).resolves.toMatchObject({
      status: "notFound"
    });
  });

  it('copies an employee\'s as it is with "On-chain payments" off, never filled nor given at the unlock', async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice);
    await joined(team, alice);
    await syncEmployeeAddresses();
    const keys = memberKeys(team, alice);
    const lot = lotEventAt(lotRecordAddress(keys));
    await updateAccount({ onchainPayments: false });
    const seen = lotWhenChannelMoves(lotRecordAddress(keys), keys.channel.address);

    await changeRelays(NEXT);

    expect(seen.held).toBeGreaterThanOrEqual(majority(NEXT.length));
    expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
    await until(() => holding(lot, NEXT).length === NEXT.length);
    dropFrom(lot, ADDED);
    jest.mocked(newDepositAddress).mockClear();
    const calls = relays.calls.length;

    await syncEmployeeAddresses();

    expect(
      relays.calls
        .slice(calls)
        .filter(({ operation, event }) => operation === "publish" && event?.id === lot.id)
    ).toEqual([]);
    expect(newDepositAddress).not.toHaveBeenCalled();
  });
});

describe("an employee's or an assistant's lot an earlier change of relays left behind", () => {
  it("is given, as it is, to the relays of the account's list that lack it, at the next unlock", async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice, { relays: BOTH });
    await joined(team, alice, BOTH);
    await publishAssistant(team, ASSISTANT, { relays: BOTH });
    await syncEmployeeAddresses();
    const lots = [memberKeys(team, alice), assistantKeysOf(team, ASSISTANT.id).member].map((keys) =>
      lotEventAt(lotRecordAddress(keys))
    );
    await movedLeavingBehind();
    expect(lots.map((lot) => holding(lot, NEXT).length)).toEqual([2, 2]);
    jest.mocked(connectWallet).mockClear();
    jest.mocked(newDepositAddress).mockClear();

    await syncEmployeeAddresses();

    for (const lot of lots) {
      expect(holding(lot, NEXT).length).toBeGreaterThanOrEqual(majority(NEXT.length));
      await until(() => holding(lot, NEXT).length === NEXT.length);
    }
    expect(connectWallet).not.toHaveBeenCalled();
    expect(newDepositAddress).not.toHaveBeenCalled();
  });

  it("is a new one for an employee whose device followed without it: its point of sale offers on-chain again", async () => {
    const team = await ownerDevice();
    const alice = member("Alice");
    await publishMember(team, alice);
    await joined(team, alice);
    await syncEmployeeAddresses();
    const keys = memberKeys(team, alice);
    const old = lotEventAt(lotRecordAddress(keys));
    // Alice's device holds it.
    await saveMembership({
      version: MEMBERSHIP_VERSION,
      team: team.publicKey,
      secret: bytesToHex(memberSecret(team, alice.id)),
      name: alice.name,
      deviceId: "e".repeat(32),
      joinedAt: NOW
    });
    await syncMemberLot(team.publicKey, keys);
    const first = Array.from({ length: MEMBER_LOT_SIZE }, (_, i) => taprootAddress(i + 1));
    expect(await lotAddresses(team.publicKey)).toEqual(first);
    // The account moves to a list without any of its relays; the lot is left behind.
    await changeRelays(ELSEWHERE);
    await until(() => holding(old, ELSEWHERE).length === ELSEWHERE.length);
    dropFrom(old, ELSEWHERE);
    expect(currentRelays()).toEqual(ELSEWHERE);
    // The device followed, and tells there the addresses its sales used, of the lot it holds.
    await publishMemberRecord(
      keys,
      usedEvent(keys, {
        version: 1,
        used: first.slice(0, 3),
        lotAt: old.created_at,
        updatedAt: NOW
      }),
      ELSEWHERE
    );
    await joined(team, alice, ELSEWHERE);

    await syncEmployeeAddresses();

    // A new lot, of new addresses only, on a majority of the new list.
    const given = await fetchLot(team.publicKey, keys, "mainnet", majorityOf(ELSEWHERE));
    expect(given?.addresses).toEqual(
      Array.from({ length: MEMBER_LOT_SIZE }, (_, i) => taprootAddress(MEMBER_LOT_SIZE + i + 1))
    );
    expect(given!.updatedAt).toBeGreaterThan(old.created_at);
    // The device takes it.
    await syncMemberLot(team.publicKey, keys);
    expect(await lotAddresses(team.publicKey)).toEqual(given!.addresses);
  });
});

describe("a member created on another device during a change of relays", () => {
  const LATE: Integration = { ...INTEGRATION, id: "cd".repeat(16), name: "WooCommerce" };

  /**
   * Another of the owner's devices creates LATE on the list left once the change read the roster
   * (as the first channel goes to the new list), with its lot; the relays added refuse that lot
   * when `refused`. `held`: how many relays of NEXT held that lot when LATE's channel first went to
   * a relay added (null while it did not).
   */
  function createdMeanwhile(team: TeamKeys, firstChannel: string, refused = false) {
    const keys = integrationKeys(team, LATE);
    const lot = integrationLotEvent(team, keys, {
      version: 1,
      addresses: [taprootAddress(500)],
      updatedAt: NOW - 60
    });
    const seen = { lot, held: null as number | null };
    let created = false;
    const publish = relays.publishEvent;
    const at = (event: NostrEvent, d: string) =>
      event.tags.some(([name, v]) => name === "d" && v === d);
    jest.spyOn(relays, "publishEvent").mockImplementation(async (url, event, options) => {
      if (refused && ADDED.includes(url) && event.id === lot.id) {
        throw new RelayRefusal(url, "blocked: not accepting events");
      }
      if (seen.held === null && ADDED.includes(url) && at(event, keys.channel.address)) {
        seen.held = holding(lot, NEXT).length;
      }
      if (!created && ADDED.includes(url) && at(event, firstChannel)) {
        created = true;
        await Promise.all(
          DEFAULT_RELAYS.map((relay) =>
            publish(relay, lot, { channel: "account", timeoutMs: 1000, authKeys: [team.secretKey] })
          )
        );
        await publishIntegration(team, LATE);
      }
      return publish(url, event, options);
    });
    return seen;
  }

  // The team's move alone (moveTeam): a change of the owner's then syncs every channel
  // (followAccountSettings), whose lot the next unlock repairs or fills (above).
  it("moves once its lot is on the new list", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    const seen = createdMeanwhile(team, integrationKeys(team).channel.address);

    await moveTeam(NEXT);

    await until(() => seen.held !== null);
    expect(seen.held).toBeGreaterThanOrEqual(majority(NEXT.length));
    await until(async () => {
      const found = await fetchChannel(team.publicKey, integrationKeys(team, LATE), 1000, NEXT);
      return found.status === "found";
    });
    await expect(
      fetchChannel(team.publicKey, integrationKeys(team, LATE), 1000, DEFAULT_RELAYS)
    ).resolves.toMatchObject({ status: "found", channel: { relays: NEXT } });
  });

  it("does not move while the new list does not take its lot", async () => {
    const team = await ownerDevice();
    await publishIntegration(team, INTEGRATION);
    createdMeanwhile(team, integrationKeys(team).channel.address, true);
    const since = Date.now();

    await moveTeam(NEXT);
    await until(
      () =>
        logged(
          "Copying the late members' lots of on-chain addresses to the new relays failed",
          since
        ) === 1
    );

    expect(getAccountSettings()?.relays).toEqual(NEXT);
    await expect(
      fetchChannel(team.publicKey, integrationKeys(team, LATE), 1000, [...DEFAULT_RELAYS, ...ADDED])
    ).resolves.toMatchObject({ status: "notFound" });
  });
});
