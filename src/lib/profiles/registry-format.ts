import { isSlot } from "./slots";

/*
 * The device's profiles (slots.ts): which slots it keeps, of which kind, and which line of the
 * profiles' list shows (src/features/profiles/lines.ts). No secret: slot numbers, a card id, a
 * step to resume and a business's name.
 */

/**
 * IRREVERSIBLE: the storage key of the device's profiles, beside the card items (card-keychain.ts:
 * the iOS extension reads which slot is the account's). Never rename it.
 */
export const DEVICE_PROFILES_KEY = "device-profiles";

/** Format of the record. A change of format needs a new version and a migration. */
export const DEVICE_PROFILES_VERSION = 1;

/** The account's slot (one at most: a passkey's), or a team's (an employee's profile). */
export type SlotKind = "account" | "member";

/** "wiping": its data is being removed (removeSlot); finished at the next launch if stopped. */
export type SlotState = "ready" | "wiping";

export type ProfileSlot = { slot: number; kind: SlotKind; state: SlotState };

/** A line of the list: a slot, and the card shown in it (null: its point of sale). */
export type ProfileLine = { slot: number; cardId: string | null };

/**
 * What the app takes up once it reloaded in a slot it just made: joining a team by its link, the
 * welcome screen's way to make or open the account, a card to add, or a card's printed link. Taken
 * once (cleared before use).
 */
export type PendingStep =
  | { kind: "join"; url: string }
  | { kind: "create" }
  | { kind: "logIn" }
  | { kind: "boltCard" }
  | { kind: "addCard" }
  | { kind: "printedCard"; number: string; scan: number };

/**
 * Told once after a reload: the team removed the employee, or its profile opened elsewhere; the
 * account deleted on another device ("deleted"), or on this one ("deletedHere").
 */
export type ProfileNotice =
  { kind: "removed" | "takenOver" | "deleted"; business: string } | { kind: "deletedHere" };

export type DeviceProfiles = {
  version: typeof DEVICE_PROFILES_VERSION;
  /** Every slot the device keeps, in the order they were made. */
  slots: ProfileSlot[];
  /** The next slot to make: slot numbers are never used twice. */
  nextSlot: number;
  /** The line shown, and the one the app opens on. */
  active: ProfileLine;
  /** The line shown before the last switch (a slot added and left empty goes back to it). */
  previous?: ProfileLine;
  pending?: PendingStep;
  notice?: ProfileNotice;
  /**
   * Unix ms: when the app last reloaded itself in a slot (src/features/profiles/relaunch.ts). The
   * launch that follows within RELAUNCH_WINDOW_MS opens the start (`/`), not the link the process
   * was first opened with, which a reload would otherwise replay (src/app/+native-intent.ts).
   */
  relaunchAt?: number;
  /**
   * The employee's profiles the account (`account`, its wallet id) keeps that this device opens
   * again by itself (src/features/profiles/memberships.ts): every one after a login here (`teams`
   * null), then those it could not open yet (their teams' keys), tried again at each opening of the
   * account.
   */
  pendingMemberships?: PendingMemberships;
};

export type PendingMemberships = { account: string; teams: string[] | null };

/** At most this many teams waiting (the account keeps 10, src/config/profiles.ts). */
const MAX_PENDING_TEAMS = 32;

/** How long after `relaunchAt` a launch is that reload's. */
export const RELAUNCH_WINDOW_MS = 30_000;

/**
 * The slot numbers a device whose profiles could not be read may have used: its next slot when
 * its record is written anew, and what "Log out" looks at past slot 0 (device-wipe.ts). More than a
 * device makes in practice (MAX_SLOTS at once, a number never used twice).
 */
export const UNKNOWN_SLOTS = 64;

/** At most this many slots on a device (src/config/profiles.ts mirrors it for the screens). */
export const MAX_SLOTS = 8;

const CARD_ID = /^[0-9a-f]{32}$/;
/** A team's link (`/join#…`) or another page of the app: never longer, never another scheme. */
const MAX_URL_LENGTH = 4096;
const MAX_NAME_LENGTH = 200;

function parseLine(value: unknown): ProfileLine | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!isSlot(v.slot)) return null;
  if (v.cardId !== null && (typeof v.cardId !== "string" || !CARD_ID.test(v.cardId))) return null;
  return { slot: v.slot, cardId: v.cardId };
}

function parseSlot(value: unknown): ProfileSlot | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (!isSlot(v.slot)) return null;
  if (v.kind !== "account" && v.kind !== "member") return null;
  if (v.state !== "ready" && v.state !== "wiping") return null;
  return { slot: v.slot, kind: v.kind, state: v.state };
}

function parsePending(value: unknown): PendingStep | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  switch (v.kind) {
    case "join":
      // The invitation's page only (src/app/join.tsx), never another of the app's.
      return typeof v.url === "string" &&
        /^\/join(?:#|$)/.test(v.url) &&
        v.url.length <= MAX_URL_LENGTH
        ? { kind: "join", url: v.url }
        : null;
    case "create":
    case "logIn":
    case "boltCard":
    case "addCard":
      return { kind: v.kind };
    case "printedCard":
      // A v2 card's printed number (card-record.ts, ISSUER_NUMBER), and its link's scan.
      return typeof v.number === "string" &&
        /^[0-9A-Za-z-]{1,32}$/.test(v.number) &&
        typeof v.scan === "number" &&
        Number.isSafeInteger(v.scan) &&
        v.scan >= 0
        ? { kind: "printedCard", number: v.number, scan: v.scan }
        : null;
    default:
      return null;
  }
}

function parseNotice(value: unknown): ProfileNotice | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.kind === "deletedHere") return { kind: v.kind };
  if (v.kind !== "removed" && v.kind !== "takenOver" && v.kind !== "deleted") return null;
  if (typeof v.business !== "string" || v.business.length > MAX_NAME_LENGTH) return null;
  return { kind: v.kind, business: v.business };
}

/**
 * A stored record: "newer" when written by a newer app (never written over: the device then works
 * in slot 0 only), null when unreadable. A record that breaks its own rules (two account slots, a
 * slot twice, `nextSlot` not past them) is unreadable.
 */
export function parseDeviceProfiles(value: unknown): DeviceProfiles | "newer" | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > DEVICE_PROFILES_VERSION) return "newer";
  if (v.version !== DEVICE_PROFILES_VERSION) return null;
  if (!Array.isArray(v.slots) || v.slots.length > MAX_SLOTS * 4) return null;
  const slots: ProfileSlot[] = [];
  for (const item of v.slots) {
    const slot = parseSlot(item);
    if (!slot || slots.some((other) => other.slot === slot.slot)) return null;
    slots.push(slot);
  }
  if (slots.filter((slot) => slot.kind === "account").length > 1) return null;
  const nextSlot = v.nextSlot;
  if (!isSlot(nextSlot) || nextSlot < 1 || slots.some((slot) => slot.slot >= nextSlot)) {
    return null;
  }
  const active = parseLine(v.active);
  if (!active) return null;
  const profiles: DeviceProfiles = {
    version: DEVICE_PROFILES_VERSION,
    slots,
    nextSlot,
    active
  };
  // The optional parts: one that cannot be read is dropped, the rest stays.
  const previous = v.previous === undefined ? null : parseLine(v.previous);
  if (previous) profiles.previous = previous;
  const pending = v.pending === undefined ? null : parsePending(v.pending);
  if (pending) profiles.pending = pending;
  const notice = v.notice === undefined ? null : parseNotice(v.notice);
  if (notice) profiles.notice = notice;
  if (typeof v.relaunchAt === "number" && Number.isSafeInteger(v.relaunchAt) && v.relaunchAt > 0) {
    profiles.relaunchAt = v.relaunchAt;
  }
  const memberships =
    v.pendingMemberships === undefined ? null : parsePendingMemberships(v.pendingMemberships);
  if (memberships) profiles.pendingMemberships = memberships;
  return profiles;
}

function parsePendingMemberships(value: unknown): PendingMemberships | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.account !== "string" || !/^[0-9a-f]{66}$/.test(v.account)) return null;
  if (v.teams === null) return { account: v.account, teams: null };
  if (
    !Array.isArray(v.teams) ||
    v.teams.length > MAX_PENDING_TEAMS ||
    !v.teams.every((team) => typeof team === "string" && /^[0-9a-f]{64}$/.test(team))
  ) {
    return null;
  }
  return { account: v.account, teams: [...(v.teams as string[])] };
}

/**
 * The record of a device that kept none yet: slot 0 with the kind of its profile, if any. `nextSlot`:
 * past every slot a damaged record may have named (UNKNOWN_SLOTS), so that none is used again.
 */
export function implicitProfiles(kind: SlotKind | null, nextSlot = 1): DeviceProfiles {
  return {
    version: DEVICE_PROFILES_VERSION,
    slots: kind ? [{ slot: 0, kind, state: "ready" }] : [],
    nextSlot,
    active: { slot: 0, cardId: null }
  };
}

/** The account's slot, null when the device keeps no account. */
export function accountSlotOf(profiles: DeviceProfiles): number | null {
  return profiles.slots.find((slot) => slot.kind === "account")?.slot ?? null;
}

/** The slots of the device that are not being removed. */
export function readySlots(profiles: DeviceProfiles): ProfileSlot[] {
  return profiles.slots.filter((slot) => slot.state === "ready");
}
