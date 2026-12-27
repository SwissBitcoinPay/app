import { CARD_WALLET_CHECK_MS } from "@/config/card";
import { FEE_CARD_SENDS_MARGIN_SECONDS, FEE_COLLECTION_RETRY_MS } from "@/config/fees";
import { getAccountTeamKeys, subscribeAccount } from "@/features/account/session";
import {
  leaseCardWallet,
  listCardWalletPayments,
  type CardWalletOf
} from "@/features/card/card-wallet";
import { readAllCardIds, withCardAccess } from "@/features/card/states";
import { nowUnix } from "@/lib/clock";
import type { CardSends } from "@/lib/fees/receipt-origin";
import { logFailure } from "@/lib/log/log";
import type { TeamKeys } from "@/lib/team/keys";
import { within } from "@/lib/within";

/*
 * What the cards' wallets of the account sent by Spark transfer, which alone tells a card's return
 * from a transfer of anyone else (src/lib/fees/receipt-origin.ts): a return of this version names
 * itself (internalTransferId), one of an earlier version is found here, under the same id on both
 * sides. Read only once a Spark transfer received needs it: each card's wallet connects for it, in
 * turn. In memory only, while the account is open.
 */

type Known = {
  team: TeamKeys;
  sends: CardSends | null;
  running: Promise<boolean> | null;
  /** Failed: when the next read may be (Unix ms). */
  nextRead: number;
};

let known: Known | null = null;

subscribeAccount(() => {
  if (known && getAccountTeamKeys() !== known.team) known = null;
});

function knownNow(): Known | null {
  const team = getAccountTeamKeys();
  if (!team) return null;
  if (known?.team !== team) known = { team, sends: null, running: null, nextRead: 0 };
  return known;
}

/** What the open account's cards' wallets sent, as last read; null before. */
export function knownCardSends(): CardSends | null {
  return knownNow()?.sends ?? null;
}

/**
 * Whether reading the cards' wallets now would tell more on a transfer received at `timestamp`:
 * not once they were read past it, nor before a read can vouch for it
 * (FEE_CARD_SENDS_MARGIN_SECONDS).
 */
export function cardSendsMissing(timestamp: number): boolean {
  const state = knownNow();
  if (state === null || (state.running === null && Date.now() < state.nextRead)) return false;
  if (state.sends === null) return true;
  return timestamp > state.sends.through && timestamp <= nowUnix() - FEE_CARD_SENDS_MARGIN_SECONDS;
}

/**
 * The Spark transfers the wallet `card` sent, once synced; null when it could not be read within
 * CARD_WALLET_CHECK_MS.
 */
async function sparkSends(card: CardWalletOf): Promise<string[] | null> {
  return within(
    (async () => {
      const lease = await withCardAccess((access) => leaseCardWallet(access, card));
      try {
        await lease.wallet.waitNetworkSync();
        return (await listCardWalletPayments(lease))
          .filter(
            ({ direction, network, status }) =>
              direction === "send" && network === "spark" && status !== "failed"
          )
          .map(({ id }) => id.toLowerCase());
      } finally {
        await lease.release();
      }
    })(),
    CARD_WALLET_CHECK_MS
  );
}

async function readSends(): Promise<CardSends | null> {
  const through = nowUnix() - FEE_CARD_SENDS_MARGIN_SECONDS;
  const cards = await withCardAccess(readAllCardIds);
  // A card missed would make its returns look external.
  if (!cards.conclusive || cards.newer) return null;
  const ids = new Set<string>();
  for (const card of cards.wallets) {
    const sent = await sparkSends(card);
    if (sent === null) return null;
    for (const id of sent) ids.add(id);
  }
  return { ids, through };
}

/**
 * Reads every card's wallet of the open account, deleted and reset ones included, one read at a
 * time. Resolves with whether it told more; a read that failed is not made again for
 * FEE_COLLECTION_RETRY_MS. Never rejects.
 */
export function readCardSends(): Promise<boolean> {
  const state = knownNow();
  if (state === null) return Promise.resolve(false);
  state.running ??= readSends()
    .catch((error: unknown) => {
      logFailure("Reading the cards' transfers failed", error);
      return null;
    })
    .then((sends) => {
      if (sends === null) state.nextRead = Date.now() + FEE_COLLECTION_RETRY_MS;
      else state.sends = sends;
      return sends !== null;
    })
    .finally(() => {
      state.running = null;
    });
  return state.running;
}
