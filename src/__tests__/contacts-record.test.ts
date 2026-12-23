import { schnorr } from "@noble/curves/secp256k1.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { contactIconOf, contactInitial, contactMark } from "@/components/ui/ContactBadge";
import { CONTACT_ICONS } from "@/config/contacts";
import { majority } from "@/config/registry";
import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountTeamKeys } from "@/features/account/session";
import {
  copyContactPayments,
  noteContactPayment,
  readContactPayments
} from "@/features/contacts/contact-payments";
import {
  addContact,
  advanceContactIndex,
  ContactsError,
  copyContacts,
  readContacts,
  removeContact,
  updateContact,
  type ContactDraft
} from "@/features/contacts/contacts";
import { targetCaption } from "@/features/contacts/kind";
import { encodeWalletSecret } from "@/lib/breez/secret";
import {
  contactPaymentAddress,
  contactPaymentEvent,
  contactPaymentsOf,
  fetchContactPayments,
  parseContactPayment,
  type ContactPayment
} from "@/lib/contacts/payment-record";
import {
  contactAddress,
  contactEntriesOf,
  contactEvent,
  parseContactEntry,
  sameTargetText,
  targetText,
  type Contact
} from "@/lib/contacts/record";
import { NewerRecordError, sealRecord } from "@/lib/nostr/record";
import {
  deriveContactKeys,
  deriveContactPaymentKeys,
  deriveTeamKeys,
  type TeamKeys
} from "@/lib/team/keys";

import { openTestAccount } from "../../jest/account";
import { encodeLnurl } from "../../jest/lightning";
import { majorityOf } from "../../jest/relay-lists";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The owner's contacts (src/lib/contacts/record.ts, src/features/contacts/contacts.ts) and the notes
 * of the sendings made to them (payment-record.ts, contact-payments.ts), on the account's relays.
 */

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

/** BIP-39 test mnemonic (all-zero entropy), never a real wallet's. */
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const team = deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC }));
const keys = deriveContactKeys(team);
const paymentKeys = deriveContactPaymentKeys(team);

/** 16.11.2026 at 12:31 UTC. */
const AT = Date.UTC(2026, 10, 16, 12, 31) / 1000;
const ID = "0f".repeat(16);
/** BIP-84's account 0 of the test mnemonic. */
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
/** BIP-86's account 0 of the test mnemonic, an xpub. */
const XPUB =
  "xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ";

const contact: Contact = {
  version: 1,
  id: ID,
  label: "Alice",
  icon: "user",
  color: "lagoon",
  target: { kind: "lightningAddress", address: "alice@breez.tips" },
  createdAt: AT,
  updatedAt: AT
};

const note: ContactPayment = {
  payment: "payment-1",
  contact: ID,
  label: "Alice",
  icon: "user",
  color: "lagoon",
  at: AT
};

const derive = (info: string) =>
  hkdf(sha256, team.root, utf8ToBytes("sattle.me/team"), utf8ToBytes(info), 32);

describe("the contacts' keys", () => {
  it("derive from the team's root under their own info strings: never change them", () => {
    expect(keys.encryptionKey).toEqual(derive("contacts/encryption-key/v1"));
    expect(keys.addressKey).toEqual(derive("contacts/address-key/v1"));
    expect(keys.nostr.secretKey).toEqual(derive("contacts/author/v1"));
    expect(keys.nostr.publicKey).toBe(
      bytesToHex(schnorr.getPublicKey(derive("contacts/author/v1")))
    );
    expect(contactAddress(keys, ID)).toBe(
      bytesToHex(hmac(sha256, derive("contacts/address-key/v1"), utf8ToBytes(`contact/${ID}`)))
    );
  });

  it("of the sendings' notes too", () => {
    expect(paymentKeys.encryptionKey).toEqual(derive("contact-payments/encryption-key/v1"));
    expect(paymentKeys.addressKey).toEqual(derive("contact-payments/address-key/v1"));
    expect(paymentKeys.nostr.secretKey).toEqual(derive("contact-payments/author/v1"));
    expect(contactPaymentAddress(paymentKeys, "payment-1")).toBe(
      bytesToHex(
        hmac(
          sha256,
          derive("contact-payments/address-key/v1"),
          utf8ToBytes("contact-payment/payment-1")
        )
      )
    );
  });
});

describe("a contact's record", () => {
  it("reads back as written, dated by its last change, at an opaque address", () => {
    const event = contactEvent(keys, contact);
    expect(event.created_at).toBe(AT);
    expect(event.pubkey).toBe(keys.nostr.publicKey);
    expect(event.tags).toEqual([["d", contactAddress(keys, ID)]]);
    expect(event.content).not.toContain("Alice");
    expect(contactEntriesOf(keys, [event]).copies.get(ID)?.entry).toEqual(contact);
  });

  it("keeps the newest copy, and tells a newer format's address", () => {
    const changed = { ...contact, label: "Alice B.", updatedAt: AT + 10 };
    const read = contactEntriesOf(keys, [contactEvent(keys, changed), contactEvent(keys, contact)]);
    expect(read.copies.get(ID)?.entry).toEqual(changed);
    const newer = sealRecord({
      type: "wallet-contact",
      value: { ...contact, version: 2 },
      signer: keys.nostr.secretKey,
      encryptionKey: keys.encryptionKey,
      address: contactAddress(keys, ID),
      createdAt: AT + 20
    });
    expect(contactEntriesOf(keys, [newer]).newer.get(contactAddress(keys, ID))).toBe(AT + 20);
  });

  it("is refused at another contact's address", () => {
    const moved = sealRecord({
      type: "wallet-contact",
      value: contact,
      signer: keys.nostr.secretKey,
      encryptionKey: keys.encryptionKey,
      address: contactAddress(keys, "ab".repeat(16)),
      createdAt: AT
    });
    expect(contactEntriesOf(keys, [moved]).copies.size).toBe(0);
  });

  it("holds an extended key with the format of its wallet and its next index", () => {
    const keyed = {
      ...contact,
      target: { kind: "extendedKey", key: ZPUB, script: "p2wpkh", nextIndex: 12, indexedAt: AT }
    };
    expect(parseContactEntry(keyed)).toEqual(keyed);
    // A zpub's addresses are native SegWit's only.
    expect(parseContactEntry({ ...keyed, target: { ...keyed.target, script: "p2tr" } })).toBeNull();
    expect(
      parseContactEntry({ ...keyed, target: { ...keyed.target, script: "p2pkh" } })
    ).toBeNull();
    // An xpub's record is read in whatever script it names (a new one is legacy's).
    for (const script of ["p2pkh", "p2wpkh", "p2sh-p2wpkh", "p2tr"]) {
      const xpub = { ...keyed, target: { ...keyed.target, key: XPUB, script } };
      expect(parseContactEntry(xpub)).toEqual(xpub);
    }
    expect(
      parseContactEntry({ ...keyed, target: { ...keyed.target, nextIndex: 2 ** 31 } })
    ).toBeNull();
    expect(parseContactEntry({ ...keyed, target: { ...keyed.target, key: "xpub" } })).toBeNull();
  });

  it("refuses what the app never writes, and tells a newer format", () => {
    for (const broken of [
      { ...contact, id: "0F".repeat(16) },
      { ...contact, label: "" },
      { ...contact, label: " Alice" },
      { ...contact, label: "a".repeat(41) },
      { ...contact, icon: "Not an icon" },
      { ...contact, updatedAt: AT - 1 },
      { ...contact, target: { kind: "lightningAddress", address: "alice" } },
      { ...contact, target: { kind: "bitcoinAddress", address: "bc1 q" } },
      { ...contact, target: { kind: "bolt11", invoice: "lnbc1" } },
      { ...contact, version: 0 }
    ]) {
      expect(parseContactEntry(broken)).toBeNull();
    }
    expect(() => parseContactEntry({ ...contact, version: 2 })).toThrow(NewerRecordError);
    expect(() => contactEvent(keys, { ...contact, label: "" })).toThrow(RangeError);
    expect(parseContactEntry({ version: 1, id: ID, removed: true, updatedAt: AT })).toEqual({
      version: 1,
      id: ID,
      removed: true,
      updatedAt: AT
    });
  });
});

describe("a contact's disc", () => {
  it("shows its name's first letter in capital, read as the name's first character", () => {
    expect(contactInitial("alice")).toBe("A");
    expect(contactInitial("  émile ")).toBe("É");
    expect(contactInitial("Alice Martin")).toBe("A");
    expect(contactInitial("7-Eleven")).toBe("7");
    expect(contactInitial("😀 Party")).toBe("😀");
    expect(contactInitial("   ")).toBe("");
    expect(contactInitial("")).toBe("");
  });

  it("shows the initial for the icon `initial` and a newer app's, the silhouette for a name still empty", () => {
    expect(contactMark("initial", "Bakery")).toEqual({
      glyph: "user",
      initial: "B",
      brand: null
    });
    expect(contactMark("initial", "")).toEqual({ glyph: "user", initial: "", brand: null });
    expect(contactMark("piggy-bank", "Bakery")).toEqual({
      glyph: "piggy-bank",
      initial: "",
      brand: null
    });
    expect(contactIconOf("rocket")).toBe("initial");
    expect(contactMark("rocket", "Bakery")).toEqual({
      glyph: "user",
      initial: "B",
      brand: null
    });
  });

  it("shows a hardware wallet's mark in place of the initial", () => {
    expect(contactIconOf("ledger")).toBe("ledger");
    expect(contactMark("trezor", "Vault")).toEqual({ glyph: "user", initial: "", brand: "trezor" });
  });

  it("has icons of unique ids, each kept by a record and a sending's note", () => {
    expect(new Set(CONTACT_ICONS).size).toBe(CONTACT_ICONS.length);
    for (const icon of CONTACT_ICONS) {
      expect(parseContactEntry({ ...contact, icon })).toEqual({ ...contact, icon });
      expect(parseContactPayment({ version: 1, ...note, icon })).toEqual({ ...note, icon });
    }
  });

  it("is read from a record and a sending's note", () => {
    const initial = { ...contact, icon: "initial", color: "raspberry" };
    expect(parseContactEntry(initial)).toEqual(initial);
    const noted = { ...note, icon: "initial" };
    expect(parseContactPayment({ version: 1, ...noted })).toEqual(noted);
  });
});

describe("a contact's destination compared with a recipient read", () => {
  it("ignores a Lightning address's and a bech32 address's case, never base58's", () => {
    expect(sameTargetText(contact.target, " Alice@Breez.Tips ")).toBe(true);
    const bech32 = {
      kind: "bitcoinAddress",
      address: "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"
    };
    expect(sameTargetText(bech32 as Contact["target"], bech32.address.toUpperCase())).toBe(true);
    const base58 = { kind: "bitcoinAddress", address: "16ADswgGdUXTe1GYnrwB7BR3KbfPJcMCWD" };
    expect(sameTargetText(base58 as Contact["target"], base58.address.toLowerCase())).toBe(false);
  });

  it("never matches an extended key: its addresses change", () => {
    const keyed = {
      kind: "extendedKey",
      key: ZPUB,
      script: "p2wpkh",
      nextIndex: 0,
      indexedAt: AT
    } as const;
    expect(targetText(keyed)).toBe(ZPUB);
    expect(sameTargetText(keyed, ZPUB)).toBe(false);
  });
});

describe("a contact's target on the list's line", () => {
  it("keeps a Lightning address whole, an LNURL's domain, the ends of another address", () => {
    const lightning = { kind: "lightningAddress", address: "boulangerie.favre@sattle.me" } as const;
    expect(targetCaption(lightning)).toBe("boulangerie.favre@sattle.me");
    const lnurl = encodeLnurl("https://grainsdor.ch/lnurlp/cafe");
    expect(targetCaption({ kind: "lnurlPay", lnurl })).toBe("grainsdor.ch");
    expect(
      targetCaption({
        kind: "extendedKey",
        key: ZPUB,
        script: "p2wpkh",
        nextIndex: 0,
        indexedAt: AT
      })
    ).toBe(`${ZPUB.slice(0, 8)}…${ZPUB.slice(-4)}`);
    const short = { kind: "bitcoinAddress", address: "1BoatSLRHtKNngkd" } as const;
    expect(targetCaption(short)).toBe("1BoatSLRHtKNngkd");
  });
});

describe("a sending's note", () => {
  it("reads back as written, dated by it, at an opaque address", () => {
    const event = contactPaymentEvent(paymentKeys, note);
    expect(event.created_at).toBe(AT);
    expect(event.tags).toEqual([["d", contactPaymentAddress(paymentKeys, "payment-1")]]);
    expect(event.content).not.toContain("Alice");
    expect(contactPaymentsOf(paymentKeys, [event]).get("payment-1")).toEqual(note);
  });

  it("refuses what the app never writes, and tells a newer format", () => {
    const valid = { version: 1, ...note };
    expect(parseContactPayment(valid)).toEqual(note);
    for (const broken of [
      { ...valid, payment: "" },
      { ...valid, payment: "with space" },
      { ...valid, contact: "x" },
      { ...valid, label: "" },
      { ...valid, at: -1 },
      { ...valid, version: 0 }
    ]) {
      expect(parseContactPayment(broken)).toBeNull();
    }
    expect(() => parseContactPayment({ ...valid, version: 2 })).toThrow(NewerRecordError);
  });

  it("is read only for the payments asked", async () => {
    const call = {
      relays: DEFAULT_RELAYS,
      channel: "account" as const,
      timeoutMs: 1000,
      authKey: paymentKeys.nostr.secretKey
    };
    for (const relay of DEFAULT_RELAYS) {
      relays.stored.set(relay, [
        contactPaymentEvent(paymentKeys, note),
        contactPaymentEvent(paymentKeys, { ...note, payment: "payment-2" })
      ]);
    }
    const read = await fetchContactPayments(paymentKeys, call, ["payment-1", "not asked"]);
    expect(read.answered).toBe(DEFAULT_RELAYS.length);
    expect([...read.notes.keys()]).toEqual(["payment-1"]);
    relays.resetRelays();
  });
});

describe("the account's contacts on its relays", () => {
  let accountTeam: TeamKeys;

  beforeEach(async () => {
    closeAccount();
    relays.resetRelays();
    await openTestAccount({ signUp: "done", usage: "merchant" });
    accountTeam = getAccountTeamKeys()!;
  });

  afterEach(() => closeAccount());

  const draft: ContactDraft = {
    label: " Alice ",
    icon: "user",
    color: "lagoon",
    target: { kind: "lightningAddress", address: "alice@breez.tips" }
  };
  const entriesOn = (relay: string) =>
    contactEntriesOf(deriveContactKeys(accountTeam), relays.stored.get(relay) ?? []).copies;

  it("adds a contact on a majority of them, then reads it back", async () => {
    const added = await addContact(draft, 0);
    expect(added).toMatchObject({ label: "Alice", target: draft.target });
    const holding = DEFAULT_RELAYS.filter((relay) => entriesOn(relay).has(added.id));
    expect(holding.length).toBeGreaterThanOrEqual(majority(DEFAULT_RELAYS.length));
    await expect(readContacts()).resolves.toEqual({
      contacts: [added],
      status: "read",
      newerUnreadable: false
    });
  });

  it("says none only once a majority answered", async () => {
    await expect(readContacts()).resolves.toMatchObject({ contacts: [], status: "read" });
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(readContacts()).resolves.toMatchObject({ status: "partial" });
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await expect(readContacts()).resolves.toMatchObject({ status: "unread" });
  });

  it("saves nothing that no majority took", async () => {
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(addContact(draft, 0)).rejects.toMatchObject({ code: "unreachable" });
  });

  it("refuses a 201st contact", async () => {
    await expect(addContact(draft, 200)).rejects.toBeInstanceOf(ContactsError);
    await expect(addContact(draft, 200)).rejects.toMatchObject({ code: "tooMany" });
  });

  it("changes and removes a contact, each change dated after the last", async () => {
    const added = await addContact(draft, 0);
    const changed = await updateContact(added, { ...draft, label: "Alice B." });
    expect(changed.updatedAt).toBeGreaterThan(added.updatedAt);
    expect((await readContacts()).contacts).toEqual([changed]);
    const removal = await removeContact(changed);
    expect(removal.updatedAt).toBeGreaterThan(changed.updatedAt);
    expect((await readContacts()).contacts).toEqual([]);
    await expect(updateContact(changed, draft)).rejects.toMatchObject({ code: "gone" });
  });

  it("moves an extended key's index forward only", async () => {
    const added = await addContact(
      {
        ...draft,
        target: { kind: "extendedKey", key: ZPUB, script: "p2wpkh", nextIndex: 3, indexedAt: AT }
      },
      0
    );
    await advanceContactIndex(added.id, 5);
    await advanceContactIndex(added.id, 4);
    const [read] = (await readContacts()).contacts;
    expect(read.target).toMatchObject({ kind: "extendedKey", nextIndex: 6 });
    // A change of its name made from an older copy keeps the index counted since.
    const renamed = await updateContact(added, {
      ...draft,
      label: "Savings",
      target: added.target
    });
    expect(renamed.target).toMatchObject({ nextIndex: 6 });
  });

  it("leaves a contact written by a newer app as it is", async () => {
    const added = await addContact(draft, 0);
    const newer = sealRecord({
      type: "wallet-contact",
      value: { ...added, version: 2, updatedAt: added.updatedAt + 5 },
      signer: deriveContactKeys(accountTeam).nostr.secretKey,
      encryptionKey: deriveContactKeys(accountTeam).encryptionKey,
      address: contactAddress(deriveContactKeys(accountTeam), added.id),
      createdAt: added.updatedAt + 5
    });
    for (const relay of DEFAULT_RELAYS) relays.stored.set(relay, [newer]);
    await expect(readContacts()).resolves.toMatchObject({ contacts: [], newerUnreadable: true });
    await expect(updateContact(added, draft)).rejects.toMatchObject({ code: "gone" });
  });

  it("copies the contacts and the sendings' notes to new relays", async () => {
    const added = await addContact(draft, 0);
    noteContactPayment({ ...note, contact: added.id });
    await expect(readContactPayments(["payment-1"])).resolves.toMatchObject({ complete: true });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const fresh = "wss://new.example";
    await expect(
      copyContacts(accountTeam, DEFAULT_RELAYS, [...DEFAULT_RELAYS, fresh])
    ).resolves.toBe(true);
    await expect(
      copyContactPayments(accountTeam, DEFAULT_RELAYS, [...DEFAULT_RELAYS, fresh])
    ).resolves.toBe(true);
    expect(entriesOn(fresh).get(added.id)?.entry).toEqual(added);
  });

  it("writes a sending's note in the background, then reads it", async () => {
    noteContactPayment(note);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const read = await readContactPayments(["payment-1", "payment-2"]);
    expect(read).toEqual({ notes: new Map([["payment-1", note]]), complete: true });
  });
});
