import { FEE_COLLECTION_INTERVAL_MS, FEE_COLLECTION_RETRY_MS, getFeeAddress } from "@/config/fees";
import { withAccountWallet } from "@/features/account/background-wallet";
import { getAccountTeamKeys, getAccountWalletId } from "@/features/account/session";
import { isAccountWalletOpen } from "@/features/account/wallet-access";
import { leaseCardWallet, type CardWalletLease } from "@/features/card/card-wallet";
import { withCardAccess } from "@/features/card/states";
import { createAttempts } from "@/features/wallet/attempts";
import { accountFeeWallet, cardWallet, getWalletConnectionId } from "@/lib/breez/wallet";
import type { CardWalletOf } from "@/lib/card/keys";
import { within } from "@/lib/within";

import { collectFees, type FeeCollection } from "./collect";

/*
 * When sattle.me's fees are sent (collect.ts), on a connection made for something else, as the
 * recovery of funds (src/features/wallet/funds-recovery-sync.ts):
 * - the account's wallet, once "Wallet" synced it (useWalletData), and in the background at each
 *   opening of the account (useTeamSync);
 * - a card's wallet, once "Cards" read it (CardsScreen), on the screen's lease; never during a
 *   card's payment.
 * And at once, the current month included, before a wallet is emptied or must be empty (settle…Now).
 */

const attempts = createAttempts<{ status: FeeCollection }>({
  what: "sending the fees",
  retryMs: FEE_COLLECTION_RETRY_MS,
  delayAfter: (outcome) =>
    outcome?.status === "later" ? FEE_COLLECTION_RETRY_MS : FEE_COLLECTION_INTERVAL_MS
});

/** Whether the open account is `walletId`'s (lowercase). */
function isOpen(walletId: string): boolean {
  return getAccountWalletId()?.toLowerCase() === walletId;
}

/**
 * Sends the account's wallet's fees on the connection made now, while `held` tells it is still its
 * own. Null when the account closed.
 */
async function collectAccount(
  walletId: string,
  held: () => boolean,
  through: "closed" | "now"
): Promise<FeeCollection | null> {
  const team = getAccountTeamKeys();
  if (!team || !isOpen(walletId)) return null;
  return collectFees({
    wallet: accountFeeWallet,
    walletId,
    subject: { kind: "account" },
    team,
    own: () => held() && isOpen(walletId),
    through
  });
}

function outcomeOf(status: FeeCollection | null): { status: FeeCollection } | null {
  return status === null ? null : { status };
}

/**
 * Sends the fees of the months over from the open account's wallet `walletId`, on the connection
 * "Wallet" holds, as long as it holds it. Never rejects.
 */
export function collectAccountFees(walletId: string, now: number = Date.now()): Promise<void> {
  if (getFeeAddress() === null) return Promise.resolve();
  const id = walletId.toLowerCase();
  return attempts.once(`account/${id}`, now, async () => {
    const connection = getWalletConnectionId();
    // The screen left (or never opened it): tried again at its next opening.
    if (connection === null || !isAccountWalletOpen()) return { status: "later" };
    const held = () => getWalletConnectionId() === connection && isAccountWalletOpen();
    return outcomeOf(await collectAccount(id, held, "closed"));
  });
}

/** How long a pass in the background waits for the wallet to be free. */
const WALLET_FREE_MS = 60_000;

/** As collectAccountFees, on a connection of its own in the background (withAccountWallet). */
export function collectFeesInBackground(walletId: string, now: number = Date.now()): Promise<void> {
  if (getFeeAddress() === null) return Promise.resolve();
  const id = walletId.toLowerCase();
  return attempts.once(`account/${id}`, now, async () =>
    outcomeOf(
      await withAccountWallet(Date.now() + WALLET_FREE_MS, (_, own) =>
        collectAccount(id, own, "closed")
      )
    )
  );
}

/** How long what waits for the fees to be sent at once does: it goes on without them past it. */
const SETTLE_MS = 30_000;

/**
 * Sends everything the open account's wallet, connected (`own`), owes, the current month included:
 * before the wallet is checked empty ("Delete account"). Never rejects.
 */
export async function settleAccountFeesNow(own: () => boolean): Promise<void> {
  const walletId = getAccountWalletId();
  if (walletId === null) return;
  await within(collectAccount(walletId.toLowerCase(), own, "now"), SETTLE_MS);
}

/** Sends the fees of the card's wallet leased, as long as it is connected. */
async function collectCard(
  { wallet, walletId, cardId, generation }: CardWalletLease,
  through: "closed" | "now"
): Promise<FeeCollection | null> {
  const team = getAccountTeamKeys();
  const account = getAccountWalletId();
  if (!team || account === null) return null;
  return collectFees({
    wallet,
    walletId,
    subject: { kind: "card", cardId, walletGeneration: generation },
    team,
    own: () => wallet.isConnected() && getAccountWalletId() === account,
    through
  });
}

/**
 * Sends the fees of the months over from the wallet of the card `card` of the open account
 * `walletId`, on the connection "Cards" holds; never connected for it. Never rejects.
 */
export function collectCardFees(
  walletId: string,
  card: CardWalletOf,
  now: number = Date.now()
): Promise<void> {
  if (getFeeAddress() === null) return Promise.resolve();
  const id = walletId.toLowerCase();
  const key = `card/${id}/${card.cardId}/${card.walletGeneration}`;
  return attempts.once(key, now, async () => {
    if (!isOpen(id)) return null;
    const lease = await withCardAccess(async (access) =>
      cardWallet(card.cardId, card.walletGeneration).isConnected()
        ? leaseCardWallet(access, card)
        : null
    );
    if (lease === null) return { status: "later" };
    try {
      return outcomeOf(await collectCard(lease, "closed"));
    } finally {
      await lease.release();
    }
  });
}

/**
 * Sends everything the card's wallet leased owes, the current month included: before all of it is
 * sent, or the wallet is checked empty. Never rejects: what could not be sent stays owed.
 */
export async function settleCardFeesNow(lease: CardWalletLease): Promise<void> {
  await within(collectCard(lease, "now"), SETTLE_MS);
}

/** Forgets the attempts made (tests). */
export function resetFeeCollections(): void {
  attempts.reset();
}
