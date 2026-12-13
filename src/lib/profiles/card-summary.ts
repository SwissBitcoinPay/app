import {
  isCardName,
  issuerValue,
  lookValue,
  parseIssuer,
  parseLook,
  type CardIssuer,
  type CardLook,
  type CardState,
  type CardStatus
} from "@/lib/card/card-record";

/*
 * What the profiles' list shows of the account's cards without its passkey
 * (src/features/profiles/lines.ts): each card's name and face, in the account's order. Written
 * whenever the cards known change (src/features/profiles/card-summary.ts). Never a key, a balance
 * nor a limit: the face's image reference only, as the card's record names it.
 */

/** IRREVERSIBLE: the storage key of the summary, on the device only. Never rename it. */
export const PROFILE_CARDS_KEY = "profile-cards";

/** Format of the summary. A change of format needs a new version and a migration. */
export const PROFILE_CARDS_VERSION = 1;

/** At most this many cards in the summary (a list longer than any account's). */
export const MAX_SUMMARY_CARDS = 64;

export type CardSummary = Pick<
  CardState,
  "cardId" | "name" | "uid" | "look" | "issuer" | "status" | "suspended"
>;

export type ProfileCards = {
  version: typeof PROFILE_CARDS_VERSION;
  /** The account's wallet id: another account's summary is none. */
  account: string;
  /** The cards shown ("Cards"), in the account's order. */
  cards: CardSummary[];
};

export function summaryOf(state: CardState): CardSummary {
  return {
    cardId: state.cardId,
    name: state.name,
    uid: state.uid,
    look: state.look,
    issuer: state.issuer,
    status: state.status,
    suspended: state.suspended
  };
}

export function profileCardsValue(summary: ProfileCards): unknown {
  return {
    version: PROFILE_CARDS_VERSION,
    account: summary.account,
    cards: summary.cards.map((card) => ({
      cardId: card.cardId,
      name: card.name,
      uid: card.uid,
      look: card.look === null ? null : lookValue(card.look),
      issuer: card.issuer === null ? null : issuerValue(card.issuer),
      status: card.status,
      suspended: card.suspended
    }))
  };
}

const STATUSES: readonly CardStatus[] = ["active", "reset", "migrating", "deleted"];

function parseCard(value: unknown): CardSummary | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const look: CardLook | null | undefined = parseLook(v.look);
  const issuer: CardIssuer | null | undefined = parseIssuer(v.issuer);
  if (
    typeof v.cardId !== "string" ||
    !/^[0-9a-f]{32}$/.test(v.cardId) ||
    typeof v.uid !== "string" ||
    !/^[0-9a-f]{14}$/.test(v.uid) ||
    !isCardName(v.name) ||
    look === undefined ||
    issuer === undefined ||
    !STATUSES.includes(v.status as CardStatus) ||
    typeof v.suspended !== "boolean"
  ) {
    return null;
  }
  return {
    cardId: v.cardId,
    name: v.name,
    uid: v.uid,
    look,
    issuer,
    status: v.status as CardStatus,
    suspended: v.suspended
  };
}

/** A stored summary, null when none or unreadable (a card that cannot be read is left out). */
export function parseProfileCards(value: unknown): ProfileCards | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (
    v.version !== PROFILE_CARDS_VERSION ||
    typeof v.account !== "string" ||
    !/^[0-9a-f]{66}$/i.test(v.account) ||
    !Array.isArray(v.cards)
  ) {
    return null;
  }
  const cards: CardSummary[] = [];
  for (const item of v.cards.slice(0, MAX_SUMMARY_CARDS)) {
    const card = parseCard(item);
    if (card && !cards.some((other) => other.cardId === card.cardId)) cards.push(card);
  }
  return { version: PROFILE_CARDS_VERSION, account: v.account, cards };
}
