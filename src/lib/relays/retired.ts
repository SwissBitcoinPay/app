import { DEFAULT_RELAYS, FORMER_DEFAULT_RELAYS, RETIRED_RELAYS } from "@/config/relays";

import { parseRelayList, sameRelayList } from "./list";

/*
 * The relays sattle.me retired (RETIRED_RELAYS): what an account's
 * list becomes once each of them is replaced, and what is left of the list once they are gone.
 * And the default list of the versions before (FORMER_DEFAULT_RELAYS), which an account that
 * still holds it exactly trades for DEFAULT_RELAYS: what a list becomes by itself (updatedRelays),
 * and how a list the merchant chose is saved so that it never does (chosenRelays).
 */

/**
 * The list `list` with each relay of `retired` replaced by the relay that takes its place, where it
 * stood; dropped when that relay is in the list already. The other relays stay as they are, in
 * their order: one the merchant chose is never touched. Null when the list holds no retired relay,
 * or when what it would become is no valid list (a table whose replacement is not a relay address:
 * nothing is moved rather than a damaged list saved).
 */
export function replaceRetiredRelays(
  list: readonly string[],
  retired: ReadonlyMap<string, string> = RETIRED_RELAYS
): string[] | null {
  if (!list.some((relay) => retired.has(relay))) return null;
  const next: string[] = [];
  for (const relay of list) {
    const kept = retired.get(relay) ?? relay;
    if (!next.includes(kept) && !(retired.has(relay) && list.includes(kept))) next.push(kept);
  }
  return parseRelayList(next);
}

/** The relays of `list` that are not retired, in their order (none when all are). */
export function keptRelays(
  list: readonly string[],
  retired: ReadonlyMap<string, string> = RETIRED_RELAYS
): string[] {
  return list.filter((relay) => !retired.has(relay));
}

/**
 * The relays of `list` to read and write: those not retired (keptRelays), whose majority decides,
 * as the list sattle.me left them; the whole list when every one of them is retired (nothing else
 * could answer).
 */
export function liveRelays(
  list: readonly string[],
  retired: ReadonlyMap<string, string> = RETIRED_RELAYS
): readonly string[] {
  const kept = keptRelays(list, retired);
  return kept.length > 0 ? kept : list;
}

/**
 * DEFAULT_RELAYS when `list` is exactly FORMER_DEFAULT_RELAYS, in its order: the list a device of
 * the versions before started with, never changed since. Null for any other list, which the
 * merchant chose (in another order, with a relay more or less: chosenRelays).
 */
export function extendedRelays(list: readonly string[]): string[] | null {
  return sameRelayList(list, FORMER_DEFAULT_RELAYS) ? [...DEFAULT_RELAYS] : null;
}

/**
 * What `list` becomes by itself, at the opening of the account on one of the owner's devices
 * (src/features/relays/retired-relays.ts): DEFAULT_RELAYS when it is FORMER_DEFAULT_RELAYS exactly,
 * before or after its retired relays are replaced (extendedRelays), so that a list of the versions
 * before reaches DEFAULT_RELAYS in one change; else the list with its retired relays replaced
 * (replaceRetiredRelays). Null when it stays as it is, or when what it would become is no valid
 * list.
 */
export function updatedRelays(
  list: readonly string[],
  retired: ReadonlyMap<string, string> = RETIRED_RELAYS
): string[] | null {
  const replaced = replaceRetiredRelays(list, retired);
  const next = extendedRelays(replaced ?? list) ?? replaced;
  const valid = next && parseRelayList(next);
  return valid && !sameRelayList(valid, list) ? valid : null;
}

/**
 * The list `list` as saved when the merchant chose it ("Nostr relays", or the device's relays
 * before a sign-in): FORMER_DEFAULT_RELAYS exactly, in its order, has its first relay moved last,
 * so that it is never taken for the list of the versions before and extended (updatedRelays): the
 * merchant who removed the relays DEFAULT_RELAYS added keeps the others only. Any other list as it
 * is.
 */
export function chosenRelays(list: readonly string[]): string[] {
  return extendedRelays(list) ? [...list.slice(1), list[0]] : [...list];
}
