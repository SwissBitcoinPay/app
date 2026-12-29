import { FEE_COLLECTION_RETRY_MS } from "@/config/fees";
import { withAccountWallet } from "@/features/account/background-wallet";
import { hasMainWallet } from "@/features/account/main-wallet";
import {
  confirmSettings,
  getAccountSettings,
  getAccountTeamKeys,
  getAccountWalletId,
  subscribeAccount,
  whenAccountSynced
} from "@/features/account/session";
import { toUnlockFailure } from "@/features/account/usePasskeyAccount";
import { confirmAccountPasskey } from "@/features/account/wallet-access";
import { readAccountFees } from "@/features/fees/available";
import { collectFeesInBackground } from "@/features/fees/collect-sync";
import { changeSaleMode } from "@/features/settings/account-settings";
import { readWalletPayments } from "@/features/wallet/payments-history";
import i18n from "@/i18n";
import { holdActivity } from "@/lib/activity";
import { accountFeeWallet } from "@/lib/breez/wallet";
import { splitSaleTransferId } from "@/lib/fees/fee-id";
import { logFailure } from "@/lib/log/log";
import type { MtpDecimal } from "@/lib/mtpelerin/decimal";
import { SPLIT_CLOCK_GAP_SECONDS } from "@/lib/mtpelerin/split";
import { deriveFeeKey, type TeamKeys } from "@/lib/team/keys";
import type { OwnerTerminalProfile } from "@/lib/terminal/model";
import { within } from "@/lib/within";

import { accountMtpAccess, accountSellFlow } from "./account-flow";
import type { SellFlow } from "./flow";
import { quoteSplitSale, readSplitOffer } from "./split-offer";

/*
 * The split's sale made without anyone asking (`saleMode` "auto"): what waits (split-offer.ts) is
 * sold once at each unlock of the owner's, on the background's connection of the wallet once the
 * fees left, else on "Wallet"'s. The same order, the same checks and the same record on the relays
 * as the sale accepted in "Wallet" (SplitSale.tsx), without its panel nor the passkey
 * (wallet-payer.ts), and only to the very bank account of the settings.
 *
 * While the merchant has not chosen (`saleMode` "unset"), nothing is sold: the question is asked
 * instead (AutoSale.tsx), once the sale is set up.
 */

export type AutoSaleResult =
  /** Nothing to sell now, or its sale made on another device. */
  | { kind: "none" }
  | { kind: "sold"; sats: bigint; amount: MtpDecimal; currency: string }
  /** Mt Pelerin's limits leave nothing: an identity verification first. */
  | { kind: "identify" }
  /** No session of Mt Pelerin's, or a step left to the merchant, or no such bank account there. */
  | { kind: "setup" }
  /** Set up, and the merchant has not chosen yet. */
  | { kind: "ask" }
  /** Not read, refused, or its payment failed: still due. */
  | { kind: "failed" };

/** How long the background waits for the wallet to be free ("Wallet" may hold it). */
const WALLET_FREE_MS = 60_000;

/** How long a sale waits for a sync that reached the network. */
const NETWORK_SYNC_MS = 60_000;

/** How long it waits for what tells the receipts apart. */
const CONTEXT_READ_MS = 5 * 60_000;

/** The numbers a sale's payment may take, one after the other once a payment failed. */
const SALE_ATTEMPTS = 8;

/** The account whose attempt is due: from its unlock to an attempt that read what is to sell. */
let due: string | null = null;
let running: Promise<AutoSaleResult> | null = null;
/** The account whose merchant is asked now (AutoSale.tsx). */
let asked: string | null = null;

/**
 * When this device's payments failed (Unix ms), by id: one the wallet still does not hold
 * FEE_COLLECTION_RETRY_MS later was refused, and the next number is taken. Before, the same id is
 * sent again: were the first one to have left, it stays one payment.
 */
const failed = new Map<string, number>();

type Listener = (event: AutoSaleResult) => void;
const listeners = new Set<Listener>();

/** Calls `listener` at each sale made and each question asked; returns the unsubscribe function. */
export function subscribeAutoSale(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Whether the open account's merchant is to be asked how the share is sold. */
export function isAutoSaleAsked(): boolean {
  return asked !== null && asked === getAccountWalletId();
}

/** The question answered or closed: it comes back at the next unlock while there is no answer. */
export function closeAutoSaleQuestion(): void {
  asked = null;
}

subscribeAccount(() => {
  if (getAccountWalletId() === null) {
    due = null;
    asked = null;
  }
});

/** For the tests: as a new run of the app. */
export function resetAutoSale(): void {
  due = null;
  asked = null;
  running = null;
  failed.clear();
}

/**
 * The id of the payment of the sale up to `checkpoint`: the first number no payment has. Null when
 * the sale is paid, or being paid, by another device.
 */
async function salePaymentId(
  team: TeamKeys,
  walletId: string,
  checkpoint: number
): Promise<string | null> {
  const key = deriveFeeKey(team);
  // From the history: the SDK refuses to read a payment the wallet does not have.
  const payments = await readWalletPayments(checkpoint - SPLIT_CLOCK_GAP_SECONDS);
  const statuses = new Map(payments.map(({ id, status }) => [id.toLowerCase(), status]));
  for (let seq = 0; seq < SALE_ATTEMPTS; seq += 1) {
    const id = splitSaleTransferId(key, walletId, checkpoint, seq);
    const status = statuses.get(id);
    if (status === undefined) {
      const failedAt = failed.get(id);
      if (failedAt === undefined || Date.now() - failedAt < FEE_COLLECTION_RETRY_MS) return id;
    } else if (status !== "failed") {
      return null;
    }
  }
  throw new Error("Every payment of the split's sale failed");
}

/** One attempt, the wallet connected while `own()`. Rejects when anything cannot be read. */
async function sell(owner: OwnerTerminalProfile, own: () => boolean): Promise<AutoSaleResult> {
  const confirmed = await confirmSettings();
  const settings = getAccountSettings();
  const team = getAccountTeamKeys();
  if (!settings || !team || !hasMainWallet() || !own()) return { kind: "failed" };
  if (settings.bitcoinPercent >= 100 || settings.saleMode === "manual") return { kind: "none" };

  let saleId: string | null = null;
  // Whether the payment was handed to the SDK: only then may its failure free its number.
  let sending = false;
  const flow: SellFlow | null = accountSellFlow({
    owner,
    language: i18n.language,
    own,
    saleId: () => {
      if (saleId === null) throw new Error("No split's sale to pay");
      sending = true;
      return saleId;
    }
  });
  if (!flow) return { kind: "failed" };

  const start = async (): Promise<AutoSaleResult | null> => {
    await flow.start();
    const { view } = flow.getState();
    if (view.name === "unread" || view.name === "starting") return { kind: "failed" };
    return view.name === "ready" ? null : { kind: "setup" };
  };

  try {
    if (settings.saleMode === "unset") return (await start()) ?? { kind: "ask" };

    // The split or a release changed on another device may be missed: another share would be sold.
    if (!confirmed) return { kind: "failed" };
    const synced = accountFeeWallet.waitNetworkSync().then(() => true);
    if ((await within(synced, NETWORK_SYNC_MS)) === null) return { kind: "failed" };
    const fees = await readAccountFees({ waitMs: CONTEXT_READ_MS });
    if (!fees?.pending || !own()) return { kind: "failed" };
    // Nothing waits: nothing is asked of Mt Pelerin.
    if (fees.pending.due === null) return { kind: "none" };

    const unready = await start();
    if (unready) return unready;
    const { view } = flow.getState();
    if (view.name !== "ready") return { kind: "failed" };
    const { person, accounts } = view.ready;
    const account = accounts.find(({ id }) => id === settings.payoutAccountId);
    if (!account) return { kind: "setup" };
    const read = await readSplitOffer({
      flow,
      person,
      account,
      pending: fees.pending,
      readPayments: readWalletPayments,
      nowMs: Date.now
    });
    if (read.kind !== "offer") return { kind: read.kind };
    const { offer } = read;
    saleId = await salePaymentId(team, owner.walletId, offer.due.checkpoint);
    if (saleId === null) return { kind: "none" };

    const release = holdActivity({ activity: false });
    try {
      const quoted = await quoteSplitSale(flow, offer);
      if (!quoted.ok) {
        logFailure(`The automatic sale's order was refused (${quoted.issue})`);
        return { kind: "failed" };
      }
      // Chosen otherwise meanwhile, here or on another device.
      const now = getAccountSettings();
      if (now?.saleMode !== "auto" || now.payoutAccountId !== account.id) return { kind: "none" };
      const { quote } = quoted;
      if ((await flow.paySale(quote)) !== "paid") return { kind: "failed" };
      const { destAmount: amount, destCurrency: currency } = quote.order;
      return { kind: "sold", sats: quote.sats, amount, currency };
    } catch (error) {
      if (sending) failed.set(saleId, Date.now());
      throw error;
    } finally {
      release();
    }
  } finally {
    flow.close();
  }
}

/**
 * The attempt of this unlock, when it is still due, on the wallet connected while `own()`: one at a
 * time on this device; one under way is waited for, then made here if it could not be. Never
 * rejects.
 */
export async function attemptAutoSale(
  owner: OwnerTerminalProfile,
  own: () => boolean
): Promise<void> {
  while (running) await running;
  if (due === null || due !== getAccountWalletId() || !own()) return;
  const walletId = due;
  running = sell(owner, own).catch((error: unknown): AutoSaleResult => {
    logFailure("Selling the split's share automatically failed", error);
    return { kind: "failed" };
  });
  const result = await running;
  running = null;
  if (due !== walletId) return;
  if (result.kind !== "failed") due = null;
  if (result.kind === "ask") asked = walletId;
  if (result.kind === "ask" || result.kind === "sold") {
    for (const listener of listeners) listener(result);
  }
}

/**
 * Whether an attempt may come to anything, the wallet not needed to tell: a share to convert, not
 * accepted in "Wallet" each time, and Mt Pelerin logged in.
 */
async function worthAttempting(): Promise<boolean> {
  await whenAccountSynced();
  const settings = getAccountSettings();
  if (!settings || settings.bitcoinPercent >= 100 || settings.saleMode === "manual") return false;
  const session = await accountMtpAccess()?.sessions.load();
  return session?.refreshToken != null;
}

/**
 * At each unlock of the owner's, and once the merchant chose the automatic sale: the fees of the
 * months over leave, then the share that waits is sold, on one connection in the background, made
 * only for one or the other. "Wallet" holding the wallet makes the attempt itself (useSplitSale). Never
 * rejects.
 */
export async function sellAtUnlock(owner: OwnerTerminalProfile): Promise<void> {
  const walletId = getAccountWalletId();
  if (walletId?.toLowerCase() !== owner.walletId.toLowerCase()) return;
  due = walletId;
  try {
    if (!(await worthAttempting())) {
      if (due === walletId) due = null;
      await collectFeesInBackground(walletId);
      return;
    }
    await withAccountWallet(Date.now() + WALLET_FREE_MS, async (_, own) => {
      await collectFeesInBackground(walletId);
      await attemptAutoSale(owner, own);
    });
  } catch (error) {
    logFailure("Starting the automatic sale failed", error, false);
  }
}

/**
 * "Turn on the automatic sale": the passkey, the choice saved, the first attempt at once. False when
 * the passkey's prompt was dismissed: nothing changes. Rejects when it is not saved.
 */
export async function turnOnAutoSale(owner: OwnerTerminalProfile): Promise<boolean> {
  try {
    await confirmAccountPasskey({ accountWallet: false });
  } catch (error) {
    if (toUnlockFailure(error) === null) return false;
    throw error;
  }
  await changeSaleMode("auto");
  void sellAtUnlock(owner);
  return true;
}
