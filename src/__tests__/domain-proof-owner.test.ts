import { DEVICE_DOMAIN_MAX_AGE_MS, DEVICE_DOMAIN_REFRESH_MS } from "@/config/domain-proof";
import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountSettings, updateAccount } from "@/features/account/session";
import {
  getDeviceDomain,
  refreshDeviceDomain,
  resetDeviceDomain,
  shownDomain
} from "@/features/domain-proof/device-domain";
import { checkOwnDomain, removeDomain, setDomain } from "@/features/domain-proof/owner";
import { copyDomainProof, ensureClaim, ensureVouchers } from "@/features/domain-proof/proof";
import { SettingsError } from "@/features/settings/account-settings";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { walletSecret } from "@/lib/breez/seed";
import { dnsRecordOf, domainProofAuthor, domainProofAuthorSecret } from "@/lib/domain-proof/keys";
import {
  claimEvent,
  hasVoucher,
  publishDomainRecord,
  readClaim,
  vouchedAddresses
} from "@/lib/domain-proof/records";
import { deriveBusinessRegistry, deriveLinkOwner, deriveTeamKeys } from "@/lib/team/keys";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveRegistryRecord, saveTerminalProfile } from "@/lib/terminal/profile";
import { bytesToHex } from "@noble/hashes/utils.js";

import { TEST_WALLET_ID, openTestAccount, testSeed } from "../../jest/account";
import { taprootAddress } from "../../jest/bitcoin";
import { setTxt } from "../../jest/dns-resolvers";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const ADDRESS = "sattleme02c6047f94@breez.tips";
const DOMAIN = "cafedulac.ch";

/** The test account's link owner key: its claim and vouchers derive from it. */
const linkOwner = () => deriveLinkOwner(deriveTeamKeys(walletSecret(testSeed())));

/** The owner's device: its account open (done), its point of sale prepared, its registry saved. */
async function ownerDevice(lightningAddress = ADDRESS): Promise<void> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: "ab".repeat(32),
    lightningAddress,
    businessName: "Café du Lac",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  const registry = deriveBusinessRegistry(deriveTeamKeys(walletSecret(testSeed())));
  await saveRegistryRecord({
    version: 1,
    account: TEST_WALLET_ID,
    key: bytesToHex(registry.key),
    reader: registry.reader,
    owner: registry.owner
  });
  resetTerminalProfileCache();
}

/** The DNS record of the test account's proof of `domain`, on every resolver (none: removed). */
function dnsRecord(domain = DOMAIN, present = true) {
  const record = dnsRecordOf(domain, linkOwner().publicKey);
  setTxt(record.name, present ? [record.value] : []);
}

/** Events of the proof's author the relay `relay` holds. */
const proofEventsOn = (relay: string) =>
  (relays.stored.get(relay) ?? []).filter(
    (event) => event.pubkey === domainProofAuthor(linkOwner().publicKey)
  );

beforeEach(() => {
  // A new device each time: no settings of an earlier test kept.
  closeAccount();
  fileSystem.resetFileSystem();
  relays.resetRelays();
  resetDeviceDomain();
});

describe("the owner's domain", () => {
  it("saves a domain as typed or pasted, and refuses what is not one", async () => {
    await ownerDevice();
    await expect(setDomain("localhost")).rejects.toEqual(
      expect.objectContaining({ code: "invalid" })
    );
    await expect(setDomain("café.ch")).rejects.toBeInstanceOf(SettingsError);
    expect(getAccountSettings()?.domain).toBeNull();

    const saved = await setDomain("  https://CafeDuLac.ch/menu ");
    expect(saved.domain).toEqual({ name: DOMAIN, provenAt: null });
  });

  it("publishes its claim with the account's Lightning address, then its removal first", async () => {
    await ownerDevice();
    await setDomain(DOMAIN);
    expect(await ensureClaim()).toBe("held");
    const owner = linkOwner().publicKey;
    const read = await readClaim(owner, DEFAULT_RELAYS);
    expect(read).toMatchObject({
      status: "read",
      claim: { domain: DOMAIN, lightningAddress: ADDRESS },
      newer: false
    });
    // In step: nothing more published.
    const published = relays.calls.filter((call) => call.operation === "publish").length;
    expect(await ensureClaim()).toBe("held");
    expect(relays.calls.filter((call) => call.operation === "publish")).toHaveLength(published);

    await removeDomain();
    expect(getAccountSettings()?.domain).toBeNull();
    expect(await readClaim(owner, DEFAULT_RELAYS)).toMatchObject({
      claim: { domain: null, lightningAddress: ADDRESS }
    });
  });

  it("keeps the domain when its removal cannot reach a majority of the relays", async () => {
    await ownerDevice();
    await setDomain(DOMAIN);
    await ensureClaim();
    for (const relay of DEFAULT_RELAYS) relays.readOnly.add(relay);

    await expect(removeDomain()).rejects.toEqual(expect.objectContaining({ code: "unpublished" }));
    expect(getAccountSettings()?.domain?.name).toBe(DOMAIN);
  });

  it("finds its proof as the payers' pages do, then tells a proof lost from one to create", async () => {
    await ownerDevice();
    await setDomain(DOMAIN);

    // No record yet: still to create.
    expect(await checkOwnDomain()).toBe("absent");
    expect(getAccountSettings()?.domain).toEqual({ name: DOMAIN, provenAt: null });
    expect(shownDomain(TEST_WALLET_ID)).toBeNull();

    dnsRecord();
    expect(await checkOwnDomain()).toBe("verified");
    expect(getAccountSettings()?.domain?.provenAt).toEqual(expect.any(Number));
    // This device's point of sale shows it at once.
    expect(shownDomain(TEST_WALLET_ID)).toBe(DOMAIN);

    // Its record removed: hidden at once, and the proof found once is now lost.
    dnsRecord(DOMAIN, false);
    expect(await checkOwnDomain()).toBe("absent");
    expect(getAccountSettings()?.domain?.provenAt).toEqual(expect.any(Number));
    expect(shownDomain(TEST_WALLET_ID)).toBeNull();

    // Another domain starts unproven.
    await setDomain("boutique.cafedulac.ch");
    expect(getAccountSettings()?.domain).toEqual({
      name: "boutique.cafedulac.ch",
      provenAt: null
    });
  });

  it("cannot tell while its claim is on no majority of the relays", async () => {
    await ownerDevice();
    await updateAccount({ domain: { name: DOMAIN, provenAt: null } });
    dnsRecord();
    for (const relay of DEFAULT_RELAYS) relays.readOnly.add(relay);

    expect(await checkOwnDomain()).toBe("relays");
    expect(getAccountSettings()?.domain?.provenAt).toBeNull();
    expect(shownDomain(TEST_WALLET_ID)).toBeNull();
  });

  it("publishes its claim again once its Lightning address differs from it", async () => {
    await ownerDevice();
    const owner = linkOwner();
    await publishDomainRecord(
      claimEvent(
        owner.secretKey,
        owner.publicKey,
        { domain: DOMAIN, lightningAddress: "old@breez.tips" },
        Math.floor(Date.now() / 1000) + 60
      ),
      domainProofAuthorSecret(owner.secretKey),
      DEFAULT_RELAYS
    );
    await updateAccount({ domain: { name: DOMAIN, provenAt: null } });

    expect(await ensureClaim()).toBe("held");
    const read = await readClaim(owner.publicKey, DEFAULT_RELAYS);
    // Dated after the one it replaces, even ahead of the clock.
    expect(read).toMatchObject({ claim: { domain: DOMAIN, lightningAddress: ADDRESS } });
  });
});

describe("the owner's vouchers", () => {
  it("vouches for the addresses handed out once the account has a domain, each once", async () => {
    await ownerDevice();
    const addresses = [taprootAddress(1), taprootAddress(2)];
    // No domain: nothing.
    await ensureVouchers(addresses);
    expect(proofEventsOn(DEFAULT_RELAYS[0])).toHaveLength(0);

    await updateAccount({ domain: { name: DOMAIN, provenAt: null } });
    await ensureVouchers(addresses);
    const owner = linkOwner().publicKey;
    expect(await vouchedAddresses(owner, addresses, DEFAULT_RELAYS)).toEqual(new Set(addresses));
    const publishes = relays.calls.filter((call) => call.operation === "publish").length;

    // Those vouched for already are not published again.
    await ensureVouchers([...addresses, taprootAddress(3)]);
    expect(relays.calls.filter((call) => call.operation === "publish").length - publishes).toBe(
      DEFAULT_RELAYS.length
    );
    expect(await hasVoucher(owner, taprootAddress(3), DEFAULT_RELAYS)).toBe("found");
  });

  it("copies the claim and the vouchers to the relays of a change", async () => {
    await ownerDevice();
    await setDomain(DOMAIN);
    await ensureClaim();
    await ensureVouchers([taprootAddress(1)]);
    const next = ["wss://relay.bakery.example", "wss://relay2.bakery.example"];
    const team = deriveTeamKeys(walletSecret(testSeed()));

    expect(await copyDomainProof(team, DEFAULT_RELAYS, next)).toBe(true);
    const owner = linkOwner().publicKey;
    expect(await readClaim(owner, next)).toMatchObject({ claim: { domain: DOMAIN } });
    expect(await hasVoucher(owner, taprootAddress(1), next)).toBe("found");
  });
});

describe("the point of sale's domain", () => {
  /** The proof as the owner left it: its claim for `lightningAddress`, its DNS record. */
  async function proven(lightningAddress = ADDRESS) {
    const owner = linkOwner();
    await publishDomainRecord(
      claimEvent(
        owner.secretKey,
        owner.publicKey,
        { domain: DOMAIN, lightningAddress },
        Math.floor(Date.now() / 1000)
      ),
      domainProofAuthorSecret(owner.secretKey),
      DEFAULT_RELAYS
    );
    dnsRecord();
  }

  afterEach(() => jest.useRealTimers());

  it("shows the domain the claim of its business names, for its own Lightning address", async () => {
    await ownerDevice();
    await proven();
    await refreshDeviceDomain();
    expect(shownDomain(TEST_WALLET_ID)).toBe(DOMAIN);
    // Another account's point of sale: nothing.
    expect(shownDomain("03".padEnd(66, "1"))).toBeNull();
  });

  it("shows nothing for a claim of another Lightning address", async () => {
    await ownerDevice();
    await proven("someone@else.example");
    await refreshDeviceDomain();
    expect(getDeviceDomain()?.domain).toBeNull();
    expect(shownDomain(TEST_WALLET_ID)).toBeNull();
  });

  it("reads it again once an hour at most, and keeps it 24 hours while it cannot", async () => {
    jest.useFakeTimers({ doNotFake: ["nextTick", "setImmediate", "queueMicrotask"] });
    await ownerDevice();
    await proven();
    await refreshDeviceDomain();
    const reads = relays.calls.filter((call) => call.operation === "query").length;

    await refreshDeviceDomain();
    expect(relays.calls.filter((call) => call.operation === "query")).toHaveLength(reads);

    // The resolvers out of reach: what was found stays, until it is a day old.
    jest.setSystemTime(Date.now() + DEVICE_DOMAIN_REFRESH_MS);
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await refreshDeviceDomain();
    expect(shownDomain(TEST_WALLET_ID)).toBe(DOMAIN);
    expect(shownDomain(TEST_WALLET_ID, Date.now() + DEVICE_DOMAIN_MAX_AGE_MS)).toBeNull();

    // Its record removed: hidden at the next read.
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    dnsRecord(DOMAIN, false);
    await refreshDeviceDomain({ force: true });
    expect(shownDomain(TEST_WALLET_ID)).toBeNull();
  });
});
