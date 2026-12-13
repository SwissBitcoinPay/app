/*
 * The device's profile slots: what the device keeps for its one account (a passkey's) or for one
 * team (an employee's profile), each under names of its own. Slot 0 keeps the names the app always
 * used (no data of an installed app moves); slot n ≥ 1 keeps `<name>.<n>`. Only what both an
 * account and an employee's profile write is kept per slot (the point of sale's profile and
 * records, the device's relays, the till's mode and currency, the membership and its lot): what
 * belongs to the account only (its cards, passkey, on-chain addresses, dock…) keeps its one name,
 * a device holds one account at most (src/lib/profiles/registry.ts).
 *
 * IRREVERSIBLE: the `.<n>` suffix. Installed apps keep their slots' data under it.
 *
 * The slot in use is set once at launch, before anything reads the storage (src/app/_layout.tsx),
 * and never changes while the app runs: switching to another slot saves the choice, then reloads
 * the app (src/features/profiles/switch.ts), so that nothing of one slot's (its caches, timers,
 * connections) writes into another's.
 */

let active = 0;

/** Whether `value` names a slot: a non-negative integer. */
export function isSlot(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** The slot this run of the app works in (0 until the launch read the device's profiles). */
export function activeSlot(): number {
  return active;
}

/** Sets the slot this run of the app works in: at launch only (registry.ts). */
export function setActiveSlot(slot: number): void {
  if (!isSlot(slot)) throw new Error("Not a profile slot");
  active = slot;
}

/** The storage name of `base` in `slot` (the active one by default): `base` itself in slot 0. */
export function slotKey(base: string, slot: number = active): string {
  if (!isSlot(slot)) throw new Error("Not a profile slot");
  return slot === 0 ? base : `${base}.${slot}`;
}
