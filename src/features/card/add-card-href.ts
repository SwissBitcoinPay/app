import type { Href } from "expo-router";

/**
 * "Cards" with "Add a card" opened over it, as its header's button opens it on this device
 * (CardsScreen.tsx): the end of a merchant's migration who also holds cards ("Both",
 * src/app/migration/choice.tsx). `add` tells each request apart (it opens once).
 */
export function addCardHref(now: number = Date.now()): Href {
  return { pathname: "/cards", params: { add: String(now) } };
}

/**
 * The request of an address "Cards" was opened with (addCardHref), checked: its parameters are
 * untrusted (a link of the app's own scheme can carry any, a key given twice comes as a list).
 * Null unless digits only.
 */
export function addCardRequestOf(add: string | string[] | undefined): string | null {
  return typeof add === "string" && /^[0-9]{1,15}$/.test(add) ? add : null;
}
