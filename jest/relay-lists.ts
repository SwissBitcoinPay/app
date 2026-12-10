/**
 * Parts of a list of relays for the tests, told by the majority every call of the app waits for
 * (majority, src/config/registry.ts), never by a count of relays: a test that takes "a majority
 * down" or "a minority out of reach" keeps its meaning whatever the length of DEFAULT_RELAYS.
 */
import { majority } from "../src/config/registry";

/** The first relays of `list` that make a majority of it: the fewest that decide. */
export function majorityOf<T>(list: readonly T[]): T[] {
  return list.slice(0, majority(list.length));
}

/** The relays of `list` after its first majority (majorityOf): a minority of it. */
export function afterMajorityOf<T>(list: readonly T[]): T[] {
  return list.slice(majority(list.length));
}

/**
 * The first relays of `list` that make its largest minority: one short of a majority, the most
 * that can fail with the list still answering.
 */
export function minorityOf<T>(list: readonly T[]): T[] {
  return list.slice(0, majority(list.length) - 1);
}

/** The relays of `list` after its largest minority (minorityOf): its last majority. */
export function afterMinorityOf<T>(list: readonly T[]): T[] {
  return list.slice(majority(list.length) - 1);
}

/**
 * The first relays of `list` whose outage leaves no majority of it: the fewest that stop it. A
 * majority of an odd list (majorityOf), half of an even one.
 */
export function fewestDownOf<T>(list: readonly T[]): T[] {
  return list.slice(0, list.length - majority(list.length) + 1);
}

/** Every largest minority of `list` (each the size of minorityOf), in the list's order. */
export function largestMinoritiesOf<T>(list: readonly T[]): T[][] {
  const choose = (from: readonly T[], size: number): T[][] =>
    size === 0
      ? [[]]
      : from.flatMap((first, index) =>
          choose(from.slice(index + 1), size - 1).map((rest) => [first, ...rest])
        );
  return choose(list, minorityOf(list).length);
}
