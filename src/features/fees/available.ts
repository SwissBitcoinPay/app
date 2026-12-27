import { getAccountWalletId } from "@/features/account/session";
import type { CardWalletLease } from "@/features/card/card-wallet";
import { accountFeeWallet, getWalletBalance } from "@/lib/breez/wallet";

import { readWalletFees, type WalletFees } from "./ledger-read";

/*
 * The balances as the app shows and spends them (ledger-read.ts): a wallet's own less what it owes
 * sattle.me, and, for the account's wallet, less the share that waits for its sale too, which is
 * reserved: sent nowhere, neither put on a card nor sold in "Sell", only sold by the split's sale or
 * kept in bitcoin ("Keep in bitcoin"). The wallet's own balance is shown nowhere. The way out with
 * the recovery phrase (src/features/rescue/) takes that share too, kept in bitcoin then.
 */

export type AccountBalances = {
  /** The wallet's balance less the fees owed: what the split's sale pays from. */
  balanceSats: bigint;
  /** The share that waits for its sale; as last known while the sales are not read, 0 before. */
  reservedSats: bigint;
  /** `balanceSats` less `reservedSats`: what may be sent. */
  sendableSats: bigint;
};

/** How long a balance read before spending it waits for what tells it, when not read yet. */
export const RESERVED_READ_MS = 5_000;

/** What waited for its sale at the last read of the wallet `walletId` that could tell. */
let lastReserved: { walletId: string; sats: bigint } | null = null;

export function atLeastZero(sats: bigint): bigint {
  return sats > 0n ? sats : 0n;
}

/** readWalletFees of the open account's wallet, connected; null without an open account. */
export async function readAccountFees(
  options?: Parameters<typeof readWalletFees>[1]
): Promise<WalletFees | null> {
  const walletId = getAccountWalletId();
  if (walletId === null) return null;
  return readWalletFees(
    { wallet: accountFeeWallet, walletId, subject: { kind: "account" } },
    options
  );
}

/** What waits for its sale in the open account's wallet, as last known; 0 before. */
export function knownReservedSats(): bigint {
  const walletId = getAccountWalletId();
  return walletId !== null && lastReserved?.walletId === walletId ? lastReserved.sats : 0n;
}

/** What the open account's wallet, which holds `sats`, may show and send, as `fees` tells it. */
export function accountBalances(sats: bigint, fees: WalletFees | null): AccountBalances {
  const walletId = getAccountWalletId();
  if (fees === null || walletId === null) {
    return { balanceSats: sats, reservedSats: 0n, sendableSats: sats };
  }
  if (fees.pending !== null) {
    lastReserved = { walletId, sats: fees.pending.due?.dueSats ?? 0n };
  }
  const reservedSats = knownReservedSats();
  const balanceSats = atLeastZero(sats - fees.ledger.dueSats);
  return { balanceSats, reservedSats, sendableSats: atLeastZero(balanceSats - reservedSats) };
}

/** The balances of the open account's wallet, connected (`ensureSynced` as Wallet.getBalance). */
export async function readAccountBalances(
  ensureSynced: boolean,
  options?: Parameters<typeof readWalletFees>[1]
): Promise<AccountBalances> {
  const sats = await getWalletBalance(ensureSynced);
  return accountBalances(sats, await readAccountFees(options));
}

/** What the account's wallet may send, read before spending it. */
export async function readSendableSats(ensureSynced: boolean): Promise<bigint> {
  const { sendableSats } = await readAccountBalances(ensureSynced, { waitMs: RESERVED_READ_MS });
  return sendableSats;
}

/** readWalletFees of a card's wallet. */
export function readCardFees(
  lease: CardWalletLease,
  options?: Parameters<typeof readWalletFees>[1]
): Promise<WalletFees> {
  const { wallet, walletId, cardId, generation } = lease;
  const subject = { kind: "card", cardId, walletGeneration: generation } as const;
  return readWalletFees({ wallet, walletId, subject }, options);
}

/** The balance of a card's wallet less the fees it owes (`ensureSynced` as Wallet.getBalance). */
export async function readCardAvailable(
  lease: CardWalletLease,
  ensureSynced: boolean
): Promise<bigint> {
  const sats = await lease.wallet.getBalance(ensureSynced);
  const { ledger } = await readCardFees(lease, { waitMs: RESERVED_READ_MS });
  return atLeastZero(sats - ledger.dueSats);
}
