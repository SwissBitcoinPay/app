import {
  PROFILE_CARDS_KEY,
  parseProfileCards,
  profileCardsValue,
  type ProfileCards
} from "./card-summary";

/**
 * Same API as card-summary-store.ts, in the browser's `localStorage`: the web app keeps no card's
 * state (card-store.web.ts), only what its profiles' list shows.
 */

export async function loadProfileCards(): Promise<ProfileCards | null> {
  try {
    const stored = localStorage.getItem(PROFILE_CARDS_KEY);
    return stored === null ? null : parseProfileCards(JSON.parse(stored));
  } catch {
    return null;
  }
}

export async function saveProfileCards(summary: ProfileCards): Promise<void> {
  localStorage.setItem(PROFILE_CARDS_KEY, JSON.stringify(profileCardsValue(summary)));
}

export async function clearProfileCards(): Promise<void> {
  localStorage.removeItem(PROFILE_CARDS_KEY);
}
