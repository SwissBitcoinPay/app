import { FEE_TERMS, getFeeAddress } from "@/config/fees";
import { hasMainWallet } from "@/features/account/main-wallet";
import {
  getAccountSettings,
  getAccountTeamKeys,
  getAccountWalletId,
  subscribeAccount
} from "@/features/account/session";
import { readMtpSales } from "@/features/sell/sale-records";
import { readRecoveredTransactions } from "@/features/wallet/funds-recovery";
import type { FeeWallet, WalletPayment } from "@/lib/breez/types";
import { accountFeeWallet } from "@/lib/breez/wallet";
import { nowUnix } from "@/lib/clock";
import { feeDayOf, feeDayStart } from "@/lib/fees/fee-day";
import { isInternalTransferId } from "@/lib/fees/fee-id";
import { EMPTY_LEDGER, feeLedger, feeLedgerStart, type FeeLedger } from "@/lib/fees/fee-ledger";
import {
  feeOf,
  keptFeeSats,
  type FeeContext,
  type PaymentFee,
  type RecoveredFunds
} from "@/lib/fees/fee-of";
import { saleWindows, type RecordedSplitSale, type SaleWindow } from "@/lib/fees/sale-windows";
import { logFailure } from "@/lib/log/log";
import {
  everConverts,
  paidHashes,
  pendingFloor,
  pendingSplit,
  type PendingSplit
} from "@/lib/mtpelerin/split";
import type { RecoverySubject } from "@/lib/recovery/record";
import type { AccountSplits, SplitRelease } from "@/lib/settings/merchant";
import { deriveFeeKey, type TeamKeys } from "@/lib/team/keys";
import { within } from "@/lib/within";

import { cardSendsMissing, knownCardSends, readCardSends } from "./card-sends";

/*
 * What a wallet owes sattle.me (src/lib/fees/fee-ledger.ts) and what of it waits for its sale
 * (src/lib/mtpelerin/split.ts), read from its own history (the SDK's local storage, the newest
 * payments first, no further back than needed) and from what tells its receipts apart, on the
 * account's relays and its cards' wallets: the split's sales' records, the funds recovered, the
 * cards' returns. That is read once and kept in memory while the account is open; until it is, what
 * it would tell is not known: no fee and nothing reserved then, never a guess.
 */

/**
 * Payments read in the first page of the wallet's history, then twice as many in each next one, up
 * to MAX_PAGE_SIZE: transfers a month apart make the ledger start months back.
 */
const PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 2_000;

/** Reads of what is missing in a row at most (each goes further back in the history). */
const MAX_ROUNDS = 50;

type Known = {
  team: TeamKeys;
  /** By payment hash: the split's sale it paid, null for any other payment. */
  sales: Map<string, RecordedSplitSale | null>;
  /** By wallet id: its own funds recovered. */
  recovered: Map<string, RecoveredFunds>;
  /** By wallet id: its Spark address. */
  addresses: Map<string, string>;
};

let known: Known | null = null;

subscribeAccount(() => {
  if (known && getAccountTeamKeys() !== known.team) known = null;
});

function knownOf(team: TeamKeys): Known {
  if (known?.team !== team) {
    known = { team, sales: new Map(), recovered: new Map(), addresses: new Map() };
  }
  return known;
}

/** A wallet of the open account: its own, or a card's. */
export type FeeWalletOf = { wallet: FeeWallet; walletId: string; subject: RecoverySubject };

export type WalletFees = {
  ledger: FeeLedger;
  /** sattle.me's fee on a payment of the wallet's (feeOf), null when it pays none. */
  feeOf: (payment: WalletPayment) => PaymentFee | "unknown" | null;
  /** The fee the account's wallet will pay at least on `sats` received now: on the share kept. */
  feeOnNext: (sats: bigint) => bigint;
  /** The account's wallet: what waits for its sale; null while not known, and for a card's. */
  pending: PendingSplit | null;
  /** What keeping it in bitcoin would pay in fees (a release, src/lib/fees/fee-of.ts). */
  releaseSats: bigint;
  /**
   * Reads what is still missing to tell it all, and resolves with whether it told more (the caller
   * then reads again); null when nothing is. Never rejects.
   */
  readMore: (() => Promise<boolean>) | null;
};

const NO_FEES: WalletFees = {
  ledger: EMPTY_LEDGER,
  feeOf: () => null,
  feeOnNext: () => 0n,
  pending: null,
  releaseSats: 0n,
  readMore: null
};

/** Whether that wallet is sattle.me's own, where this build sends the fees. Rejects unread. */
async function receivesFees(
  state: Known,
  { wallet, walletId }: Omit<FeeWalletOf, "subject">
): Promise<boolean> {
  const feeAddress = getFeeAddress();
  if (feeAddress === null) return false;
  const address = state.addresses.get(walletId) ?? (await wallet.getSparkAddress());
  state.addresses.set(walletId, address);
  return address.toLowerCase() === feeAddress;
}

/** receivesFees of the open account's wallet, connected; false without an open account. */
export async function isFeeAccount(): Promise<boolean> {
  const team = getAccountTeamKeys();
  const walletId = getAccountWalletId();
  if (team === null || walletId === null) return false;
  return receivesFees(knownOf(team), { wallet: accountFeeWallet, walletId });
}

/** Whether this build takes fees from that wallet: never from sattle.me's own. */
async function isCharged(state: Known, of: FeeWalletOf): Promise<boolean> {
  return getFeeAddress() !== null && !(await receivesFees(state, of));
}

/** The records of the sales of `hashes`, from a majority of the account's relays. */
async function readSales(state: Known, hashes: readonly string[]): Promise<boolean> {
  const { sales, complete } = await readMtpSales(hashes);
  if (!complete) return false;
  for (const hash of hashes) state.sales.set(hash, sales.get(hash) ?? null);
  return true;
}

/** The transactions that brought its own funds back to the wallet, for its deposits up to `until`. */
async function readRecovered(
  state: Known,
  { walletId, subject }: FeeWalletOf,
  relays: readonly string[],
  until: number
): Promise<boolean> {
  const read = await readRecoveredTransactions(state.team, walletId, subject, relays);
  if (read === null) return false;
  // Recorded before its transaction is sent: known of every deposit received until now.
  state.recovered.set(walletId, { txids: read, through: Math.max(until, nowUnix()) });
  return true;
}

/** The newest of `payments`, in Unix seconds; null for none. */
function newest(payments: readonly WalletPayment[]): number | null {
  return payments.length > 0 ? Math.max(...payments.map(({ timestamp }) => timestamp)) : null;
}

type Missing = () => Promise<boolean>;

/** The wallet as what is known now tells it, and the reads that would tell more. */
async function readNow(
  of: FeeWalletOf,
  since: number | undefined
): Promise<Omit<WalletFees, "readMore"> & { missing: Missing[] }> {
  const nothing = { ...NO_FEES, missing: [] };
  const team = getAccountTeamKeys();
  const settings = getAccountSettings();
  if (!team || !settings || settings.signUp !== "done") return nothing;
  const { walletId } = of;
  const subject = of.subject.kind;
  if (subject === "account" && !hasMainWallet()) return nothing;
  const state = knownOf(team);
  const key = deriveFeeKey(team);
  const splits: AccountSplits = settings;
  const { firstDay } = FEE_TERMS[subject];
  const charged = await isCharged(state, of);
  const converts = subject === "account" && everConverts(splits);
  const now = nowUnix();

  const payments = new Map<string, WalletPayment>();
  const all = () => [...payments.values()];
  const unread = () => [...paidHashes(all())].filter((hash) => !state.sales.has(hash));
  /** The split's sales settled among the payments read, null while a record is not. */
  const settledSales = (): SaleWindow[] | null => {
    if (!converts) return [];
    if (unread().length > 0) return null;
    const sales = [...state.sales.values()].filter((sale) => sale !== null);
    return saleWindows(sales, paidHashes(all()), splits);
  };
  /** Since when what waits for its sale is counted; null while not known, or when nothing ever is. */
  const pendingStart = (): number | null => {
    const sales = converts ? settledSales() : null;
    if (sales === null) return null;
    return Math.max(pendingFloor(splits), ...sales.map(({ checkpoint }) => checkpoint));
  };
  /** Since when the ledger counts: its first day, and the receipts kept in bitcoin since. */
  const ledgerStart = (): number => {
    const { first } = feeLedgerStart(all(), key, walletId, subject);
    const releases = splits.splitReleases.filter(({ at }) => feeDayOf(at) >= first);
    return Math.max(
      feeDayStart(firstDay),
      Math.min(feeDayStart(first), ...releases.map((release) => release.since))
    );
  };

  if (charged || converts) {
    let limit = PAGE_SIZE;
    for (let offset = 0; ; offset += limit, limit = Math.min(2 * limit, MAX_PAGE_SIZE)) {
      const page = await of.wallet.listPaymentsPage({ offset, limit });
      // A payment received meanwhile shifts the pages: one read again is kept once.
      for (const payment of page.payments) payments.set(payment.id, payment);
      const oldest = page.payments.at(-1)?.timestamp;
      const start = Math.min(since ?? now, charged ? ledgerStart() : now, pendingStart() ?? now);
      if (page.listed < limit || (oldest !== undefined && oldest < start)) break;
    }
  }

  const missing: Missing[] = [];
  const sales = settledSales();
  if (sales === null) missing.push(() => readSales(state, unread()));
  const waitsSince = pendingStart();
  const received = all().filter(
    (payment) => payment.direction === "receive" && payment.status !== "failed"
  );
  const pays = ({ timestamp }: WalletPayment) => charged && feeDayOf(timestamp) >= firstDay;
  const spark = newest(
    received.filter(
      (payment) =>
        subject === "account" &&
        payment.network === "spark" &&
        (pays(payment) || (waitsSince !== null && payment.timestamp > waitsSince)) &&
        !isInternalTransferId(key, payment.id)
    )
  );
  if (spark !== null && cardSendsMissing(spark)) missing.push(readCardSends);
  const deposit = newest(
    received.filter((payment) => payment.network === "bitcoin" && pays(payment))
  );
  const recovered = state.recovered.get(walletId) ?? null;
  if (deposit !== null && (recovered === null || deposit > recovered.through)) {
    missing.push(() => readRecovered(state, of, settings.relays, deposit));
  }

  const context: FeeContext = {
    key,
    cardSends: knownCardSends(),
    splits,
    sales,
    legacyTransfers: new Set(settings.legacyTransfers),
    recovered
  };
  const pending =
    subject === "account"
      ? pendingSplit({
          payments: all(),
          splits,
          sales,
          exclusions: { legacyTransfers: context.legacyTransfers, origin: context },
          nowSeconds: now
        })
      : null;
  return {
    ledger: charged
      ? feeLedger({ payments: all(), key, walletId, subject, context, now })
      : EMPTY_LEDGER,
    feeOf: (payment) => (charged ? feeOf(payment, subject, context) : null),
    feeOnNext: (sats) =>
      charged && subject === "account" && feeDayOf(now) >= firstDay
        ? keptFeeSats(sats, splits.bitcoinPercent)
        : 0n,
    pending,
    releaseSats: charged ? releaseFee(all(), context, pending) : 0n,
    missing
  };
}

/** What a release of what waits (`pending`) would make the account's `payments` pay. */
function releaseFee(
  payments: readonly WalletPayment[],
  context: FeeContext,
  pending: PendingSplit | null
): bigint {
  if (pending === null || pending.due === null) return 0n;
  const { checkpoint: through } = pending.due;
  const release: SplitRelease = { since: pending.since, through, at: through };
  const released = { ...context, splits: { ...context.splits, splitReleases: [release] } };
  let sats = 0n;
  for (const payment of payments) {
    if (payment.timestamp <= release.since || payment.timestamp > through) continue;
    const fee = feeOf(payment, "account", released);
    if (fee !== null && fee !== "unknown" && fee.releasedSats !== "unknown") {
      sats += fee.releasedSats;
    }
  }
  return sats;
}

/** Runs the reads of `missing`; resolves with whether one told more. */
async function readAll(missing: readonly Missing[]): Promise<boolean> {
  const told = await Promise.all(
    missing.map((read) =>
      read().catch((error: unknown) => {
        logFailure("Reading what tells the fees failed", error);
        return false;
      })
    )
  );
  return told.some(Boolean);
}

/**
 * What the wallet `of`, connected, owes sattle.me and what of it waits for its sale. `since`: its
 * payments since then are told apart too (the ones a screen lists). `waitMs`: how long what is
 * missing is read for before answering without it (0: at once, `readMore` left to the caller).
 * Rejects when its storage cannot be read.
 */
export async function readWalletFees(
  of: FeeWalletOf,
  { since, waitMs = 0 }: { since?: number; waitMs?: number } = {}
): Promise<WalletFees> {
  const deadline = Date.now() + waitMs;
  for (let round = 0; ; round += 1) {
    const { missing, ...fees } = await readNow(of, since);
    const left = deadline - Date.now();
    if (missing.length === 0) return { ...fees, readMore: null };
    if (left <= 0 || round === MAX_ROUNDS || !(await within(readAll(missing), left))) {
      return { ...fees, readMore: () => readAll(missing) };
    }
  }
}
