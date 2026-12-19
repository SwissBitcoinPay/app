import { MAX_CONTACTS } from "@/config/contacts";
import { majority } from "@/config/registry";
import { getAccountSettings, getAccountTeamKeys } from "@/features/account/session";
import { ROSTER_REFRESH_SECONDS } from "@/features/team/roster";
import { nowUnix } from "@/lib/clock";
import {
  contactAddress,
  contactEntriesOf,
  contactEvent,
  contactsFilter,
  isContactRemoval,
  newContactId,
  parseContactEntry,
  type Contact,
  type ContactEntry,
  type ContactRemoval,
  type ContactTarget
} from "@/lib/contacts/record";
import { logFailure } from "@/lib/log/log";
import {
  copyEveryEvent,
  publishToQuorum,
  queryRelays,
  queryRelaysPaged,
  type RelayCall
} from "@/lib/nostr/pool";
import { sameRelayList } from "@/lib/relays/list";
import { deriveContactKeys, type TeamKeys } from "@/lib/team/keys";
import { TEAM_TIMEOUT_MS } from "@/lib/team/shared";

/*
 * The open account's contacts (src/lib/contacts/record.ts), as the owner's devices read and write
 * them ("Send"): what the relays hold, and what this device knows of them since the account opened.
 * Needs the account open: the contacts' keys derive from the team's root, wiped with it.
 *
 * Every write reads the contact's address again on a majority of the relays first and starts from
 * the newest copy, so that a change on another device is never lost: an extended key's `nextIndex`
 * is the highest of what was read, known and written (it never goes back, whatever two devices do
 * at once). A write counts once a majority of the relays took it. A record of a newer format is
 * never written over.
 */

export type ContactsErrorCode =
  /** No account open, or its sign-up is not done. */
  | "noAccount"
  /** No name, or a target out of shape. */
  | "invalid"
  /** MAX_CONTACTS reached. */
  | "tooMany"
  /** Removed meanwhile on another device, or written by a newer app: left as it is. */
  | "gone"
  /** No majority of the relays answered or took it: nothing was saved. */
  | "unreachable";

export class ContactsError extends Error {
  readonly code: ContactsErrorCode;

  constructor(code: ContactsErrorCode, message: string) {
    super(message);
    this.name = "ContactsError";
    this.code = code;
  }
}

/** How much the relays told of the contacts. */
export type ContactsStatus =
  /** A majority of the relays answered: every contact saved is in it. */
  | "read"
  /** Fewer did: a contact may be missing. */
  | "partial"
  /** None did. */
  | "unread";

export type ContactsRead = {
  /** The contacts (removed ones left out), in no order: the screens sort them by name. */
  contacts: Contact[];
  status: ContactsStatus;
  /** Some contact's newest record is of a newer format (a newer app of the owner's): not listed. */
  newerUnreadable: boolean;
};

type Known = {
  team: TeamKeys;
  /** The newest entry read or written of each contact, by id. */
  entries: Map<string, ContactEntry>;
  /** Addresses whose newest record is of a newer format: neither listed nor written. */
  newer: Set<string>;
};

let known: Known | null = null;

/** What this device knows of `team`'s contacts: another account's is forgotten. */
function knownOf(team: TeamKeys): Known {
  if (known?.team !== team) known = { team, entries: new Map(), newer: new Set() };
  return known;
}

/** The newest of two entries of a contact, an extended key's `nextIndex` kept as the highest. */
function newest(a: ContactEntry | undefined, b: ContactEntry): ContactEntry {
  if (!a) return b;
  const [older, newer] = a.updatedAt > b.updatedAt ? [b, a] : [a, b];
  if (isContactRemoval(older) || isContactRemoval(newer)) return newer;
  return { ...newer, target: mergedTarget(newer.target, older.target) };
}

/** `target` with the highest `nextIndex` of `other`'s, for the same key and script. */
function mergedTarget(target: ContactTarget, other: ContactTarget): ContactTarget {
  if (
    target.kind !== "extendedKey" ||
    other.kind !== "extendedKey" ||
    target.key !== other.key ||
    target.script !== other.script ||
    other.nextIndex <= target.nextIndex
  ) {
    return target;
  }
  return { ...target, nextIndex: other.nextIndex, indexedAt: other.indexedAt };
}

function learn(state: Known, entry: ContactEntry): void {
  state.entries.set(entry.id, newest(state.entries.get(entry.id), entry));
}

type Open = { team: TeamKeys; relays: string[] };

function openContacts(): Open {
  const team = getAccountTeamKeys();
  const settings = getAccountSettings();
  if (!team || !settings || settings.signUp !== "done") {
    throw new ContactsError("noAccount", "No finished account is open");
  }
  return { team, relays: settings.relays };
}

/** A call to `relays` as the contacts' author: a relay gives and takes its events from it only. */
function contactsCall(team: TeamKeys, relays: readonly string[], timeoutMs: number): RelayCall {
  return {
    relays,
    timeoutMs,
    channel: "account",
    authKey: () => deriveContactKeys(team).nostr.secretKey
  };
}

/** The contacts this device knows: removed ones and those of a newer format left out. */
function listOf(state: Known): Contact[] {
  const keys = deriveContactKeys(state.team);
  return [...state.entries.values()].flatMap((entry) =>
    isContactRemoval(entry) || state.newer.has(contactAddress(keys, entry.id)) ? [] : [entry]
  );
}

/**
 * Every contact the account's relays hold, read page by page until a majority answered, with what
 * this device knows since the account opened. A read of a majority dates again the records
 * unchanged for ROSTER_REFRESH_SECONDS (relays refuse events too old), in the background. Rejects
 * with ContactsError "noAccount" only.
 */
export async function readContacts(): Promise<ContactsRead> {
  const { team, relays } = openContacts();
  const keys = deriveContactKeys(team);
  const call = contactsCall(team, relays, TEAM_TIMEOUT_MS.waiting);
  const answers = await queryRelaysPaged(contactsFilter(keys), call, { quorum: "majority" });
  const { copies, newer } = contactEntriesOf(keys, [...answers.values()].flat());
  const state = knownOf(team);
  for (const { entry } of copies.values()) learn(state, entry);
  const dated = new Map(
    [...copies.values()].map(({ event, entry }) => [contactAddress(keys, entry.id), event])
  );
  for (const [address, at] of newer) {
    if ((dated.get(address)?.created_at ?? -1) < at) state.newer.add(address);
  }
  const status: ContactsStatus =
    answers.size >= majority(relays.length) ? "read" : answers.size > 0 ? "partial" : "unread";
  if (status === "read") {
    const now = nowUnix();
    const stale = [...copies.values()].filter(
      ({ event, entry }) =>
        now - event.created_at > ROSTER_REFRESH_SECONDS &&
        !state.newer.has(contactAddress(keys, entry.id))
    );
    for (const { entry } of stale) {
      void publishEntry(team, relays, { ...entry, updatedAt: Math.max(now, entry.updatedAt + 1) })
        .then((published) => learn(state, published))
        .catch((error: unknown) => logFailure("Refreshing a contact's record failed", error));
    }
  }
  return { contacts: listOf(state), status, newerUnreadable: state.newer.size > 0 };
}

/**
 * The newest entry of contact `id` a majority of the relays holds (null: none), with what this
 * device knows. ContactsError "unreachable" without a majority's answer, "gone" for a record of a
 * newer format.
 */
async function freshEntry(team: TeamKeys, relays: readonly string[], id: string) {
  const keys = deriveContactKeys(team);
  const address = contactAddress(keys, id);
  const answers = await queryRelays(
    { ...contactsFilter(keys), "#d": [address] },
    contactsCall(team, relays, TEAM_TIMEOUT_MS.waiting)
  );
  if (answers.size < majority(relays.length)) {
    throw new ContactsError("unreachable", "No majority of the relays answered");
  }
  const { copies, newer } = contactEntriesOf(keys, [...answers.values()].flat());
  const state = knownOf(team);
  const copy = copies.get(id);
  const newerAt = newer.get(address);
  if (newerAt !== undefined && (!copy || copy.event.created_at < newerAt)) {
    state.newer.add(address);
    throw new ContactsError("gone", "A newer app wrote the contact");
  }
  if (copy) learn(state, copy.entry);
  return state.entries.get(id) ?? null;
}

/** Publishes `entry` once a majority of the relays took it. ContactsError "unreachable" else. */
async function publishEntry<T extends ContactEntry>(
  team: TeamKeys,
  relays: readonly string[],
  entry: T
): Promise<T> {
  try {
    await publishToQuorum(
      contactEvent(deriveContactKeys(team), entry),
      contactsCall(team, relays, TEAM_TIMEOUT_MS.background),
      majority(relays.length)
    );
  } catch {
    throw new ContactsError("unreachable", "No majority of the relays took the contact");
  }
  learn(knownOf(team), entry);
  return entry;
}

/** What the owner typed in the contact's editor. */
export type ContactDraft = {
  label: string;
  icon: string;
  color: string;
  target: ContactTarget;
};

/** The contact `draft` makes, checked as its reader checks it. ContactsError "invalid" else. */
function checked(contact: Contact): Contact {
  if (parseContactEntry(contact) === null) {
    throw new ContactsError("invalid", "A contact needs a name and a destination");
  }
  return contact;
}

/**
 * Adds a contact, saved once a majority of the relays took it. `count`: how many contacts the
 * screen lists. Rejects with a ContactsError.
 */
export async function addContact(draft: ContactDraft, count: number): Promise<Contact> {
  const { team, relays } = openContacts();
  if (count >= MAX_CONTACTS) throw new ContactsError("tooMany", "Too many contacts");
  const now = nowUnix();
  const contact = checked({
    version: 1,
    id: newContactId(),
    label: draft.label.trim(),
    icon: draft.icon,
    color: draft.color,
    target: draft.target,
    createdAt: now,
    updatedAt: now
  });
  return publishEntry(team, relays, contact);
}

/** The base a change of `contact` starts from: its newest copy read now, or ContactsError. */
async function changeBase(team: TeamKeys, relays: readonly string[], contact: Contact) {
  const fresh = await freshEntry(team, relays, contact.id);
  const base = fresh ? newest(fresh, contact) : contact;
  if (isContactRemoval(base)) throw new ContactsError("gone", "The contact was removed");
  return base;
}

/**
 * Changes `contact` as `draft` says, from its newest copy (an extended key's `nextIndex` never goes
 * back), dated after it. Rejects with a ContactsError: nothing changes then.
 */
export async function updateContact(contact: Contact, draft: ContactDraft): Promise<Contact> {
  const { team, relays } = openContacts();
  const base = await changeBase(team, relays, contact);
  const changed = checked({
    ...base,
    label: draft.label.trim(),
    icon: draft.icon,
    color: draft.color,
    target: mergedTarget(draft.target, base.target),
    updatedAt: Math.max(nowUnix(), base.updatedAt + 1)
  });
  return publishEntry(team, relays, changed);
}

/** Removes `contact`: its removal at its address, dated after its newest copy. */
export async function removeContact(contact: Contact): Promise<ContactRemoval> {
  const { team, relays } = openContacts();
  const fresh = await freshEntry(team, relays, contact.id);
  const base = fresh ? newest(fresh, contact) : contact;
  return publishEntry(team, relays, {
    version: 1,
    id: contact.id,
    removed: true,
    updatedAt: Math.max(nowUnix(), base.updatedAt + 1)
  });
}

/**
 * Notes that a payment to contact `id`'s extended key left to the address of `usedIndex`: its
 * `nextIndex` becomes the one after, unless already beyond, from its copy read now on a majority.
 * Rejects with a ContactsError ("unreachable": the next payment's catch-up writes it again).
 */
export async function advanceContactIndex(id: string, usedIndex: number): Promise<void> {
  const { team, relays } = openContacts();
  const base = await freshEntry(team, relays, id);
  if (!base || isContactRemoval(base) || base.target.kind !== "extendedKey") return;
  if (base.target.nextIndex > usedIndex) return;
  const now = nowUnix();
  await publishEntry(team, relays, {
    ...base,
    target: { ...base.target, nextIndex: usedIndex + 1, indexedAt: now },
    updatedAt: Math.max(now, base.updatedAt + 1)
  });
}

/**
 * Copies the contacts' records to the relays `next` after a change of the account's relays
 * (copyMovedRecords), each as it is (copyEveryEvent). Resolves with whether a majority of `next`
 * holds every record. Never rejects.
 */
export async function copyContacts(
  team: TeamKeys,
  before: readonly string[],
  next: readonly string[]
): Promise<boolean> {
  if (sameRelayList(before, next)) return true;
  try {
    const copied = await copyEveryEvent(
      contactsFilter(deriveContactKeys(team)),
      contactsCall(team, before, TEAM_TIMEOUT_MS.background),
      next
    );
    if (!copied) logFailure("Copying the contacts: not every record reached the new relays");
    return copied;
  } catch (error) {
    // The account closed meanwhile (its team keys wiped): copied again at its next opening.
    logFailure("Copying the contacts to the new relays failed", error);
    return false;
  }
}
