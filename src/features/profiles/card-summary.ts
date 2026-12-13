import { useEffect, useSyncExternalStore } from "react";

import { getAccountWalletId, subscribeAccount } from "@/features/account/session";
import {
  knownCardOrder,
  knownCardStates,
  knownCardsConclusive,
  knownCardsWallet,
  refreshCardStates,
  subscribeCardStates,
  withCardAccess
} from "@/features/card/states";
import { orderCards } from "@/lib/card/card-order";
import { isCardShown, type CardState } from "@/lib/card/card-record";
import { logFailure } from "@/lib/log/log";
import {
  MAX_SUMMARY_CARDS,
  PROFILE_CARDS_VERSION,
  summaryOf,
  type ProfileCards
} from "@/lib/profiles/card-summary";
import { loadProfileCards, saveProfileCards } from "@/lib/profiles/card-summary-store";

/*
 * The summary of the account's cards the profiles' list reads without the passkey
 * (src/lib/profiles/card-summary.ts): written again whenever the cards known change (a refresh, a
 * card added, renamed, ordered or deleted), read once per run, then followed in memory.
 */

let summary: ProfileCards | null | undefined;
let reading: Promise<ProfileCards | null> | null = null;
const listeners = new Set<() => void>();

function publish(next: ProfileCards | null): void {
  summary = next;
  for (const listener of listeners) listener();
}

/** The summary as stored (read once, then from memory). Never rejects. */
export function getProfileCards(): Promise<ProfileCards | null> {
  if (summary !== undefined) return Promise.resolve(summary);
  reading ??= loadProfileCards().then((read) => {
    if (summary === undefined) publish(read);
    reading = null;
    return summary ?? null;
  });
  return reading;
}

/** The summary once read, undefined before. */
export function profileCardsNow(): ProfileCards | null | undefined {
  return summary;
}

export function subscribeProfileCards(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The summary, followed: undefined until read (getProfileCards, asked here). */
export function useProfileCards(): ProfileCards | null | undefined {
  const now = useSyncExternalStore(subscribeProfileCards, profileCardsNow, profileCardsNow);
  useEffect(() => {
    void getProfileCards();
  }, []);
  return now;
}

/**
 * The cards shown ("Cards", isCardShown) in the account's order: the one read this session, else
 * the summary's (the order is never kept on the device, read again with the cards), the others by
 * id after them.
 */
export function summaryOfCards(
  walletId: string,
  states: readonly CardState[],
  order: ReturnType<typeof knownCardOrder>,
  previous: ProfileCards | null
): ProfileCards {
  const byId = states.filter(isCardShown).sort((a, b) => a.cardId.localeCompare(b.cardId));
  let cards: CardState[];
  if (order) cards = orderCards(byId, order);
  else {
    const before = previous?.account === walletId ? previous.cards.map((card) => card.cardId) : [];
    const rank = (card: CardState) => {
      const index = before.indexOf(card.cardId);
      return index === -1 ? before.length : index;
    };
    cards = [...byId].sort((a, b) => rank(a) - rank(b));
  }
  return {
    version: PROFILE_CARDS_VERSION,
    account: walletId,
    cards: cards.slice(0, MAX_SUMMARY_CARDS).map(summaryOf)
  };
}

let writing: Promise<void> = Promise.resolve();

/**
 * Writes the summary of the cards known now, when it changed. An absence is told only from a
 * majority's answers: with no card's state known (none on the device, a read the relays left
 * unanswered), nothing is written until a read had a majority answer (knownCardsConclusive). A
 * summary without any card says the account holds none (the hint "Your cards are here" is over for
 * good then: hint.ts).
 */
function keep(): void {
  const walletId = knownCardsWallet();
  if (!walletId) return;
  const states = knownCardStates(walletId);
  if (states.length === 0 && !knownCardsConclusive(walletId)) return;
  const order = knownCardOrder(walletId);
  writing = writing.then(async () => {
    const previous = await getProfileCards();
    const next = summaryOfCards(walletId, states, order, previous);
    if (previous && JSON.stringify(previous) === JSON.stringify(next)) return;
    publish(next);
    try {
      await saveProfileCards(next);
    } catch (error) {
      logFailure("Saving the summary of the cards failed", error);
    }
  });
}

/**
 * Keeps the summary in step with the cards known, while mounted (the app's layout): those known
 * already as it mounts, then each change.
 */
export function useCardSummaryKeeper(): void {
  useEffect(() => {
    keep();
    return subscribeCardStates(keep);
  }, []);
  // The account opened where the summary is none of its own (a browser's first visit, which syncs
  // no card): its cards read once, which writes it.
  useEffect(() => {
    let read: string | null = null;
    const onAccount = () => {
      const walletId = getAccountWalletId();
      if (!walletId || walletId === read) return;
      read = walletId;
      void getProfileCards().then((summary) => {
        if (summary?.account === walletId || getAccountWalletId() !== walletId) return;
        withCardAccess(refreshCardStates).catch((error: unknown) => {
          logFailure("Reading the cards of the profiles' list failed", error);
        });
      });
    };
    onAccount();
    return subscribeAccount(onAccount);
  }, []);
}

/** Tests only: forgets what was read. */
export function resetProfileCards(): void {
  summary = undefined;
  reading = null;
  writing = Promise.resolve();
}
