import { logFailure } from "@/lib/log/log";
import { isMemberProfile } from "@/lib/terminal/model";
import { loadTerminalProfile } from "@/lib/terminal/profile";

import {
  MAX_SLOTS,
  RELAUNCH_WINDOW_MS,
  UNKNOWN_SLOTS,
  accountSlotOf,
  implicitProfiles,
  readySlots,
  type DeviceProfiles,
  type ProfileLine,
  type SlotKind
} from "./registry-format";
import { clearStoredProfiles, loadStoredProfiles, saveStoredProfiles } from "./registry-store";
import { activeSlot, setActiveSlot } from "./slots";

/*
 * The device's profiles (registry-format.ts) in memory: read once at launch, before anything reads
 * the storage (src/app/_layout.tsx), which sets the slot this run works in (slots.ts). A device
 * that kept none yet (an app from before profiles, or a new one) has slot 0, of its profile's kind
 * if it has one; that record is written at once. A damaged record is written anew, its next slot
 * past any it may have named (UNKNOWN_SLOTS). A record of a newer app, or one the storage could
 * not read, is never written over: the device then works in slot 0 only (or the slot read), and
 * nothing can be added nor switched.
 *
 * The line this run shows (shownLine) is its own: another tab of the web app choosing another line
 * changes what opens next, not what this tab shows.
 */

export class NewerProfilesError extends Error {
  constructor() {
    super("The device's profiles were written by a newer app");
    this.name = "NewerProfilesError";
  }
}

export class TooManyProfilesError extends Error {
  constructor() {
    super("The device keeps as many profiles as it may");
    this.name = "TooManyProfilesError";
  }
}

/** `frozen`: a newer app's record, or one the storage could not read: never written over. */
type State = { profiles: DeviceProfiles; frozen: boolean };

/** What the launch read: `relaunchAt` taken out of the record (read once). */
type Read = State & { relaunchAt?: number };

let state: State | null = null;
/** The line this run shows: read at launch, then what this run chose within its slot. */
let shown: ProfileLine = { slot: 0, cardId: null };
/** Whether this run follows a reload of the app's own (relaunch.ts, `relaunchAt`). */
let relaunched = false;
let loading: Promise<State> | null = null;
/** The writes, one after the other: each reads what the one before wrote. */
let queue: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

function publish(next: State): void {
  state = next;
  for (const listener of listeners) listener();
}

/** The kind of slot 0's profile, null when it has none. */
async function slotZeroKind(): Promise<SlotKind | null> {
  const profile = await loadTerminalProfile(0);
  if (!profile) return null;
  return isMemberProfile(profile) ? "member" : "account";
}

/**
 * `profiles` with a line the device can open: the active slot is one of its ready slots, or one
 * not taken yet (a device without profile: the welcome screen, in a slot never used). A slot being
 * removed is never opened: the line before it, else the first ready slot, else a new slot.
 */
function settled(profiles: DeviceProfiles): DeviceProfiles {
  const { active } = profiles;
  const kept = profiles.slots.find((slot) => slot.slot === active.slot);
  if (kept ? kept.state === "ready" : active.slot < profiles.nextSlot) return profiles;
  const ready = readySlots(profiles);
  const previous = profiles.previous;
  if (previous && ready.some((slot) => slot.slot === previous.slot)) {
    return { ...profiles, active: previous, previous: undefined };
  }
  if (ready.length > 0) {
    return { ...profiles, active: { slot: ready[0]!.slot, cardId: null }, previous: undefined };
  }
  return {
    ...profiles,
    active: { slot: profiles.nextSlot, cardId: null },
    nextSlot: profiles.nextSlot + 1,
    previous: undefined
  };
}

/** Without the optional parts left `undefined` (as stored: JSON drops them anyway). */
function cleaned(profiles: DeviceProfiles): DeviceProfiles {
  const copy = { ...profiles };
  for (const key of [
    "previous",
    "pending",
    "notice",
    "relaunchAt",
    "pendingMemberships"
  ] as const) {
    if (copy[key] === undefined) delete copy[key];
  }
  return copy;
}

async function read(): Promise<Read> {
  let stored: Awaited<ReturnType<typeof loadStoredProfiles>>;
  try {
    stored = await loadStoredProfiles();
  } catch (error) {
    // Not read: what it holds is not known, it is never written over (frozen).
    logFailure("Reading the device's profiles failed", error);
    return { profiles: implicitProfiles(await slotZeroKind()), frozen: true };
  }
  if (stored !== null && stored !== "newer" && stored !== "unreadable") {
    // The reload's mark is this launch's only: a later one opens its link.
    const profiles = cleaned({ ...settled(stored), relaunchAt: undefined });
    if (JSON.stringify(profiles) !== JSON.stringify(stored)) await save(profiles);
    return { profiles, frozen: false, relaunchAt: stored.relaunchAt };
  }
  if (stored === "newer") return { profiles: implicitProfiles(await slotZeroKind()), frozen: true };
  // Damaged: slot 0 only, the slots it may have named never used again.
  if (stored === "unreadable") logFailure("Unreadable profiles of the device: slot 0 only");
  const profiles = implicitProfiles(
    await slotZeroKind(),
    stored === "unreadable" ? UNKNOWN_SLOTS : 1
  );
  await save(profiles);
  return { profiles, frozen: false };
}

async function save(profiles: DeviceProfiles): Promise<void> {
  try {
    await saveStoredProfiles(profiles);
  } catch (error) {
    // In memory all the same: this run works on, the next launch reads the device again.
    logFailure("Saving the device's profiles failed", error);
  }
}

/**
 * Reads the device's profiles, once, and sets the slot this run works in. Never rejects: an
 * unreadable record leaves the device in slot 0.
 */
export function loadDeviceProfiles(): Promise<DeviceProfiles> {
  if (state) return Promise.resolve(state.profiles);
  loading ??= read().then(({ relaunchAt, ...read }) => {
    if (!state) {
      shown = read.profiles.active;
      relaunched =
        relaunchAt !== undefined && Math.abs(Date.now() - relaunchAt) < RELAUNCH_WINDOW_MS;
      publish(read);
      setActiveSlot(read.profiles.active.slot);
    }
    loading = null;
    return state!;
  });
  return loading.then(({ profiles }) => profiles);
}

/** The device's profiles once read (null before: loadDeviceProfiles). */
export function deviceProfiles(): DeviceProfiles | null {
  return state?.profiles ?? null;
}

/**
 * Whether the device's profiles cannot be changed: written by a newer app, or not read. The device
 * works in the slot read then, nothing added nor switched.
 */
export function profilesOfNewerApp(): boolean {
  return state?.frozen ?? false;
}

/** The line this run shows (its slot is the active one): another tab's choice changes it not. */
export function shownLine(): ProfileLine {
  return shown;
}

/** Whether this run follows a reload of the app's own (relaunch.ts): its first link is not new. */
export function launchedByRelaunch(): boolean {
  return relaunched;
}

/** The account's slot, null when the device keeps no account (or before the launch read it). */
export function accountSlot(): number | null {
  return state ? accountSlotOf(state.profiles) : null;
}

/** Calls `listener` whenever the device's profiles change; returns the unsubscribe function. */
export function subscribeDeviceProfiles(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Changes the device's profiles: `change` gets them as stored now (another tab of the web app may
 * have changed them) and returns the next ones, or null for no change. One change after the other.
 * Rejects with NewerProfilesError on a newer app's record, or when the record could not be saved
 * (nothing changed then).
 */
export function updateDeviceProfiles(
  change: (current: DeviceProfiles) => DeviceProfiles | null
): Promise<DeviceProfiles> {
  const run = queue.then(async () => {
    await loadDeviceProfiles();
    if (state!.frozen) throw new NewerProfilesError();
    // As stored now (another tab may have changed it); none stored (wiped meanwhile): this run's.
    // A newer app's record, or one that cannot be read now, is never written over.
    const stored = await loadStoredProfiles();
    if (stored === "newer" || stored === "unreadable") throw new NewerProfilesError();
    const current = stored ?? state!.profiles;
    const next = change(current);
    if (!next) {
      if (current !== state!.profiles) publish({ profiles: current, frozen: false });
      return current;
    }
    const profiles = cleaned(next);
    await saveStoredProfiles(profiles);
    publish({ profiles, frozen: false });
    return profiles;
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Reads the stored record again (another tab of the web app changed it). Never rejects. */
export async function refreshDeviceProfiles(): Promise<DeviceProfiles | null> {
  if (!state || state.frozen) return deviceProfiles();
  try {
    const stored = await loadStoredProfiles();
    if (stored !== null && stored !== "newer" && stored !== "unreadable") {
      publish({ profiles: stored, frozen: false });
    }
  } catch (error) {
    logFailure("Reading the device's profiles failed", error);
  }
  return deviceProfiles();
}

/**
 * `slot` holds a profile of `kind` now (a profile saved or read there): the slot is the device's,
 * of that kind. Nothing before the launch read the device's profiles (it then reads slot 0's
 * profile), nor for a second account slot (the screens never make one). Never rejects.
 */
export async function noteSlotProfile(slot: number, kind: SlotKind): Promise<void> {
  if (!state || state.frozen) return;
  const known = state.profiles.slots.find((entry) => entry.slot === slot);
  if (known?.kind === kind) return;
  try {
    await updateDeviceProfiles((current) => {
      const entry = current.slots.find((other) => other.slot === slot);
      if (entry?.kind === kind) return null;
      const account = accountSlotOf(current);
      if (kind === "account" && account !== null && account !== slot) {
        logFailure("A second account slot was refused");
        return null;
      }
      const slots = entry
        ? current.slots.map((other) => (other.slot === slot ? { ...other, kind } : other))
        : [...current.slots, { slot, kind, state: "ready" as const }];
      return { ...current, slots, nextSlot: Math.max(current.nextSlot, slot + 1) };
    });
  } catch (error) {
    logFailure("Noting the profile of a slot failed", error);
  }
}

/**
 * Makes a new slot of `kind` the active line (its profile to set up), the line shown now kept as
 * the one to go back to; `activate` false: the slot only, the line unchanged (a profile written
 * there from this run, memberships.ts). Rejects with TooManyProfilesError past MAX_SLOTS, or when
 * an account slot exists already for "account". The app must reload after an active one
 * (src/features/profiles/switch.ts).
 */
export function addSlot(
  kind: SlotKind,
  { pending, activate = true }: Pick<DeviceProfiles, "pending"> & { activate?: boolean } = {}
): Promise<DeviceProfiles> {
  return updateDeviceProfiles((current) => {
    if (readySlots(current).length >= MAX_SLOTS) throw new TooManyProfilesError();
    if (kind === "account" && accountSlotOf(current) !== null) {
      throw new Error("The device keeps an account already");
    }
    const slot = current.nextSlot;
    const slots = [...current.slots, { slot, kind, state: "ready" as const }];
    if (!activate) return { ...current, slots, nextSlot: slot + 1 };
    return {
      ...current,
      slots,
      nextSlot: slot + 1,
      previous: current.active,
      active: { slot, cardId: null },
      pending,
      notice: undefined
    };
  });
}

/**
 * Makes `line` the line opened at the next launch, and the one this run shows when it is in this
 * run's slot (shownLine; another slot's opens once the app reloads in it).
 */
export async function setActiveLine(
  line: ProfileLine,
  keepPrevious = true
): Promise<DeviceProfiles> {
  const saved = await updateDeviceProfiles((current) => {
    if (current.active.slot === line.slot && current.active.cardId === line.cardId) return null;
    const previous =
      keepPrevious && current.active.slot !== line.slot ? current.active : current.previous;
    return { ...current, active: line, previous };
  });
  if (line.slot === activeSlot() && line.cardId !== shown.cardId) {
    shown = line;
    for (const listener of listeners) listener();
  }
  return saved;
}

/**
 * Forgets everything of the device's profiles (a device wiped, device-wipe.ts), stored and in
 * memory: a device that kept none, until the app reloads (sign-out.ts). After the changes asked
 * before. Rejects when the record could not be removed (memory unchanged then).
 */
export function clearDeviceProfiles(): Promise<void> {
  const run = queue.then(async () => {
    await clearStoredProfiles();
    shown = { slot: 0, cardId: null };
    loading = null;
    publish({ profiles: implicitProfiles(null), frozen: false });
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Tests only: forgets what was read, back to slot 0. */
export function resetDeviceProfiles(): void {
  state = null;
  loading = null;
  queue = Promise.resolve();
  shown = { slot: 0, cardId: null };
  relaunched = false;
  setActiveSlot(0);
  for (const listener of listeners) listener();
}
