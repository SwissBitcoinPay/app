import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { sentLinks, withInvoices } from "@/features/invoices/activity";
import { rememberOwnerRows } from "@/features/invoices/rows";
import { refreshInvoices, useInvoices } from "@/features/invoices/store";
import { readLegacyHistory, subscribeHistoryChanges } from "@/features/migration/history-import";
import { askOwnerFinals } from "@/features/payment-link/finals-wake";
import { watchWhileActive } from "@/features/relays/live-watch";
import { openTeam } from "@/features/team/owner";
import type { Roster } from "@/features/team/roster";
import { syncPageLots } from "@/features/team/page-addresses";
import { readMtpSales } from "@/features/sell/sale-records";
import { readContactPayments } from "@/features/contacts/contact-payments";
import { contactsMatching } from "@/features/contacts/ContactList";
import { useContacts } from "@/features/contacts/useContacts";
import { usePointOfSaleProfile, usePosProfile } from "@/features/terminal/pos";
import { useBusinessRegistry } from "@/features/terminal/registry-key";
import { everyPaymentSince, LIST_LIMIT } from "@/features/wallet/model";
import { useReceiveOnchain } from "@/features/wallet/receive/onchain-receive";
import { useWalletData } from "@/features/wallet/useWalletData";
import type { PendingDeposit, WalletPayment } from "@/lib/breez/types";
import { nowUnix } from "@/lib/clock";
import type { Contact } from "@/lib/contacts/record";
import type { Invoice } from "@/lib/invoice/record";
import { logFailure } from "@/lib/log/log";
import { currentRelays } from "@/lib/relays/current";
import { deriveLinkOwner, type TeamKeys } from "@/lib/team/keys";
import { isMemberProfile } from "@/lib/terminal/model";

import type { AcceptanceReader } from "./acceptance";
import type { AddressReads, IntegrationOrder, WalletView } from "./integration-orders";
import {
  loadDeclarations,
  loadIntegrationOrders,
  loadMemberActivity,
  loadOnchainSales,
  loadOwnerRecords,
  loadRecoveredTransactions,
  type MemberActivityData,
  type OwnerRecords
} from "./load";
import {
  awaitsPageLink,
  linksAwaitingFinal,
  memberActivity,
  nextEnd,
  ownerActivity,
  pageLinksOf,
  removedKey,
  type ActivityBy,
  type ActivityItem,
  type BankCardSale,
  type DeclaredSale,
  type LinkInfo,
  type RecordedSale,
  type RemovedBy,
  withSattleFees
} from "./model";
import { depositTxid } from "./onchain-sales";
import { legacyHistoryItems, listWindow } from "./legacy-history";
import { ownerLiveWatch, settled, watchOwnerActivity, type LiveSource } from "./live";
import { useAcceptances } from "./useAcceptances";
import { useNowUntil } from "./useNowUntil";

/**
 * While the screen shows, the employees' records and links are read again this often: each read
 * goes through every employee's month of records (paged), slower than the wallet's own storage.
 */
export const ACTIVITY_REFRESH_MS = 60_000;

/** A read of the registry without a majority's answer is tried again this much later. */
export const ACTIVITY_RETRY_MS = 30_000;

/**
 * How many deposits nothing explains the explorer is asked about at each read, for a payment page's
 * sale (page-deposits.ts): the list waits for its first read.
 */
const EXPLORER_READS = 10;

const NONE_SALES: readonly RecordedSale[] = [];
const NONE_LINKS: readonly LinkInfo[] = [];
const NONE_BANK_CARD_SALES: readonly BankCardSale[] = [];
const NO_LINKS: ReturnType<typeof sentLinks> = [];
const NO_ORDERS: readonly IntegrationOrder[] = [];
const NO_ITEMS: readonly ActivityItem[] = [];
const NONE_ONLY: ReadonlySet<string> = new Set();

/**
 * The payments received (but failed ones), as `hash:at`: each hash once, at its earliest date, as
 * the owner's copy of the declarations groups them by month (archive.ts). Their declarations tell
 * their sales (loadDeclarations).
 */
export function receivedPayments(payments: readonly WalletPayment[]): Map<string, number> {
  const received = new Map<string, number>();
  for (const payment of payments) {
    if (payment.direction === "receive" && payment.paymentHash && payment.status !== "failed") {
      const known = received.get(payment.paymentHash);
      received.set(payment.paymentHash, Math.min(known ?? Infinity, payment.timestamp));
    }
  }
  return received;
}

/**
 * The deposits received (but failed ones), as `txid:at`: each transaction once, at its earliest
 * date. Their sales, when an integration's order leased the address, come from the registry
 * (onchain-sales.ts).
 */
export function receivedDeposits(
  payments: readonly WalletPayment[],
  deposits: readonly PendingDeposit[]
): Map<string, number> {
  const received = new Map<string, number>();
  for (const payment of payments) {
    // A transaction id (hex): anything else names no witness, and would break the `txid:at` keys.
    const txid = depositTxid(payment);
    if (txid !== null)
      received.set(txid, Math.min(received.get(txid) ?? Infinity, payment.timestamp));
  }
  // Received at 3 confirmations but not credited yet: an integration's sale shows paid all the
  // same (model.ts). The wallet gives them no date: asked as of the start of today (the same
  // `txid:at` at each read of the wallet), their witnesses looked for from WITNESS_LOOKBACK_SECONDS
  // before it, as a deposit claimed today.
  const today = Math.floor(nowUnix() / DAY_SECONDS) * DAY_SECONDS;
  for (const deposit of deposits) {
    if (deposit.mature && !received.has(deposit.txid)) received.set(deposit.txid, today);
  }
  return received;
}

/**
 * Who "By" names, as ownerActivity takes them (`members`, `integrations`, `removed`): the team as
 * the roster has it (its assistants among the members, said to be assistants), with the photos the
 * records' last read gave and the integrations' platforms (their logos); an employee removed since
 * that read vouches only for a sale paid before its removal (model.ts, markVouches), by its name.
 * Empty while the roster was not read (`records` null, or its roster): no employee's nor
 * integration's mark vouches for a sale then.
 */
export function activityPeople(
  records: OwnerRecords | null
): Pick<Parameters<typeof ownerActivity>[0], "members" | "integrations" | "removed"> {
  const roster = records?.roster ?? null;
  return {
    members: new Map([
      ...(roster?.employees ?? []).map(({ id, name }): [string, ActivityBy] => [
        id,
        records?.members.get(id) ?? { kind: "member", id, name }
      ]),
      // An assistant's mark is a member's (takers.ts): "By" names it, as an assistant.
      ...(roster?.assistants ?? []).map(({ id, name }): [string, ActivityBy] => [
        id,
        { kind: "member", id, name, assistant: true }
      ])
    ]),
    integrations: new Map(
      (roster?.integrations ?? []).map(({ id, name, platform }): [string, ActivityBy] => [
        id,
        { kind: "integration", id, name, platform }
      ])
    ),
    removed: new Map(
      (roster?.removed ?? [])
        // A payment page's sale is named by its link (page-links.ts).
        .filter(({ role }) => role !== "page")
        .map(({ role, id, name, removedAt, platform }): [string, RemovedBy] =>
          role === "integration"
            ? [
                removedKey("integration", id),
                { removedAt, by: { kind: "integration", id, name, platform } }
              ]
            : [
                removedKey("member", id),
                {
                  removedAt,
                  by: {
                    kind: "member",
                    id,
                    name,
                    ...(role === "assistant" ? { assistant: true } : {})
                  }
                }
              ]
        )
    )
  };
}

const DAY_SECONDS = 24 * 3600;

/**
 * What the wallet tells of the integrations' orders (integration-orders.ts): the deposits it
 * claimed, the Lightning payments it received, and since when it lists every payment (once synced:
 * `lastDays` holds every payment of its window).
 */
function walletViewOf(
  data: NonNullable<ReturnType<typeof useWalletData>["data"]>,
  synced: boolean
): WalletView {
  const claimed = new Set<string>();
  const lightning = new Set<string>();
  for (const payment of [...data.lastDays, ...data.payments]) {
    if (payment.direction !== "receive" || payment.status !== "completed") continue;
    if (payment.network === "bitcoin" && payment.txId) claimed.add(payment.txId.toLowerCase());
    if (payment.network === "lightning" && payment.paymentHash) lightning.add(payment.paymentHash);
  }
  return { claimed, lightning, completeSince: synced ? data.since : null };
}

/**
 * "Wallet": the wallet (useWalletData: its connection, sync and payments, read every 15 s) and what
 * the relays add to it: the registry's declaration of each payment received (read once per payment)
 * and the employees' sales and links (read every ACTIVITY_REFRESH_MS). `items` waits for the first
 * of both reads (or their failure), so that the rows do not regroup under a finger.
 *
 * About `listLimit` movements, the newest (listWindow), the history copied from the v2 account
 * among them: "Show more" asks LIST_LIMIT more. The rows of the older payments it reads show once
 * their sales were asked too (`loadingMore` meanwhile, the list as it was), as the first ones: they
 * would otherwise regroup under a finger. Fewer asked (a search cleared): the list is shortened at
 * once.
 *
 * `ownLimit`: what the list holds without the search that asks for more (`listLimit`); the rows
 * the search alone brings are told apart (`searchOnly`).
 */
export function useOwnerActivity(listLimit: number = LIST_LIMIT, ownLimit: number = listLimit) {
  const wallet = useWalletData(listLimit);
  const focused = useIsFocused();
  // The invoices of "New invoice" (src/features/invoices/): their links are read whatever their
  // age, drafts and sent invoices show among the rows.
  const invoices = useInvoices(focused && wallet.connected);
  const invoiceLinks =
    invoices.status === "ready" ? sentLinks(invoices.invoices, invoices.authors) : NO_LINKS;
  const invoiceLinksKey = invoiceLinks.map(({ id }) => id).join(",");
  // The business's links name it: an employee's link of another one is left out (load.ts). An empty
  // address is none known ("Open with my 12 words", RescueScreen.tsx): the links are then told by
  // the business's keys alone.
  const lightningAddress = usePointOfSaleProfile().lightningAddress || null;
  const linksRef = useRef(invoiceLinks);
  useEffect(() => {
    linksRef.current = invoiceLinks;
  });
  const [records, setRecords] = useState<OwnerRecords | null>(null);
  const [recordsRead, setRecordsRead] = useState(false);
  // The reads the live watch asks again (live.ts): set by the effects that make them.
  const readRecords = useRef<(() => void) | null>(null);
  const readOrders = useRef<(() => void) | null>(null);
  // Declarations by payment hash, read once each: a payment's sale never changes.
  const [declared, setDeclared] = useState<ReadonlyMap<string, DeclaredSale[]>>(new Map());
  // A read of the declarations ended (those without a majority's answer show as the wallet has
  // them, asked again ACTIVITY_RETRY_MS later).
  const [declarationsTried, setDeclarationsTried] = useState(false);
  const [declarationsRetry, setDeclarationsRetry] = useState(0);
  // The payments (by hash) and deposits (by txid) whose sales a read ended for, found or not: the
  // rows "Show more" brings wait for theirs (see above).
  const [triedHashes, setTriedHashes] = useState<ReadonlySet<string>>(new Set());
  const [triedTxids, setTriedTxids] = useState<ReadonlySet<string>>(new Set());
  // The sales of deposits by txid (an integration's order that leased the address), read once each.
  const [onchainSales, setOnchainSales] = useState<ReadonlyMap<string, DeclaredSale[]>>(new Map());
  // The payment page of the deposits whose sale is not told (page-deposits.ts).
  const [depositPages, setDepositPages] = useState<ReadonlyMap<string, ActivityBy>>(new Map());
  // The history copied from the v2 account (legacy-history.ts), read again once a copy wrote it:
  // never awaited by the list, which shows without it until it is read.
  const [legacy, setLegacy] = useState<readonly ActivityItem[]>(NO_ITEMS);
  const [legacyWrites, setLegacyWrites] = useState(0);
  // Whether a read of it succeeded; null: none ended yet.
  const [legacyRead, setLegacyRead] = useState<boolean | null>(null);
  useEffect(() => subscribeHistoryChanges(() => setLegacyWrites((count) => count + 1)), []);
  const [onchainTried, setOnchainTried] = useState(false);
  const [onchainRetry, setOnchainRetry] = useState(0);

  useEffect(() => {
    if (!focused || !wallet.connected) return;
    let alive = true;
    // A month of every employee's records, page by page, may take longer than the interval: one
    // read at a time, so that an older one never replaces a newer one's data. Asked while one runs
    // (the live watch), once more after it: what was asked for may have come after its answers.
    let reading = false;
    let again = false;
    const read = () => {
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      loadOwnerRecords(nowUnix(), lightningAddress, linksRef.current)
        .then(
          (next) => {
            if (!alive) return;
            setRecords(next);
            setRecordsRead(true);
          },
          (error: unknown) => {
            logFailure("Reading the employees' records failed", error);
            if (alive) setRecordsRead(true);
          }
        )
        .finally(() => {
          reading = false;
          if (again && alive) {
            again = false;
            read();
          }
        });
    };
    read();
    readRecords.current = read;
    const timer = setInterval(read, ACTIVITY_REFRESH_MS);
    return () => {
      alive = false;
      readRecords.current = null;
      clearInterval(timer);
    };
    // Read again when an invoice is sent (its link to read), not at each render of the list.
  }, [focused, wallet.connected, lightningAddress, invoiceLinksKey]);

  useEffect(() => {
    if (!focused || !wallet.connected) return;
    let alive = true;
    void readLegacyHistory().then((history) => {
      if (!alive) return;
      if (history) setLegacy(legacyHistoryItems(history.rows));
      setLegacyRead((read) => read === true || history !== null);
    });
    return () => {
      alive = false;
    };
  }, [focused, wallet.connected, legacyWrites]);

  const data = wallet.connected ? wallet.data : null;
  const missing = [...receivedPayments(data?.payments ?? [])].filter(
    ([hash]) => !declared.has(hash)
  );
  const missingKey = missing.map(([hash, at]) => `${hash}:${at}`).join(",");
  const hasData = data !== null;
  useEffect(() => {
    if (!focused || !hasData || missingKey === "") return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // Not restarted by the wallet's reads (every 15 s): a read of many payments, 50 at a time,
    // each waiting for the slowest relay, may take longer. A new payment restarts it, with every
    // hash still missing: what a read restarted meanwhile found is kept all the same (a payment's
    // sale never changes), else a busy shop's reads would never end and the list never show.
    const asked = missingKey.split(",").map((entry) => {
      const [hash, at] = entry.split(":");
      return { hash: hash!, at: Number(at) };
    });
    const tried = () => {
      setDeclarationsTried(true);
      setTriedHashes((known) => new Set([...known, ...asked.map(({ hash }) => hash)]));
    };
    loadDeclarations(asked).then(
      (found) => {
        tried();
        const told = found && declarationsTold(found);
        if (told) setDeclared((known) => new Map([...known, ...told]));
        if (alive && (!told || told.size < found.size)) {
          retry = setTimeout(() => setDeclarationsRetry((n) => n + 1), ACTIVITY_RETRY_MS);
        }
      },
      (error: unknown) => {
        logFailure("Reading the registry failed", error);
        tried();
        if (alive) retry = setTimeout(() => setDeclarationsRetry((n) => n + 1), ACTIVITY_RETRY_MS);
      }
    );
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [focused, hasData, missingKey, declarationsRetry]);

  const missingDeposits = [...receivedDeposits(data?.payments ?? [], data?.deposits ?? [])].filter(
    ([txid]) => !onchainSales.has(txid)
  );
  const missingDepositsKey = missingDeposits.map(([txid, at]) => `${txid}:${at}`).join(",");
  useEffect(() => {
    if (!focused || !hasData || missingDepositsKey === "") return;
    let alive = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      if (alive) retry = setTimeout(() => setOnchainRetry((n) => n + 1), ACTIVITY_RETRY_MS);
    };
    // As the declarations above: what a read restarted meanwhile found is kept (a deposit's sale
    // never changes); those it could not decide are asked again.
    const asked = missingDepositsKey.split(",").map((entry) => {
      const [txid, at] = entry.split(":");
      return { txid: txid!, at: Number(at) };
    });
    const tried = () => {
      setOnchainTried(true);
      setTriedTxids((known) => new Set([...known, ...asked.map(({ txid }) => txid)]));
    };
    loadOnchainSales(asked, undefined, EXPLORER_READS).then(
      (found) => {
        tried();
        if (!found) return again();
        setOnchainSales((known) => new Map([...known, ...found.sales]));
        setDepositPages((known) => new Map([...known, ...found.pages]));
        // A payment page's address was paid: its lot gets another one.
        if (
          found.pages.size > 0 ||
          [...found.sales.values()].flat().some(({ link }) => link?.page)
        ) {
          void syncPageLots();
        }
        if (found.retry.length > 0) again();
      },
      (error: unknown) => {
        logFailure("Reading the deposits' sales failed", error);
        tried();
        again();
      }
    );
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [focused, hasData, missingDepositsKey, onchainRetry]);

  // The payment pages' sales without their final version (useAskOwnerFinals has it made): read
  // again until it comes.
  const unsettledHashes = unsettledPages(receivedPayments(data?.payments ?? []), declared);
  const unsettledTxids = unsettledPages(
    receivedDeposits(data?.payments ?? [], data?.deposits ?? []),
    onchainSales
  );
  useEffect(() => {
    if (!focused || (unsettledHashes === "" && unsettledTxids === "")) return;
    let alive = true;
    const failed = (error: unknown) => {
      logFailure("Reading the payment pages' sales again failed", error);
    };
    const timer = setInterval(() => {
      const hashes = askedOf(unsettledHashes).map(([hash, at]) => ({ hash, at }));
      if (hashes.length > 0) {
        loadDeclarations(hashes).then((found) => {
          if (alive && found) {
            setDeclared((known) => new Map([...known, ...declarationsTold(found)]));
          }
        }, failed);
      }
      const txids = askedOf(unsettledTxids).map(([txid, at]) => ({ txid, at }));
      if (txids.length > 0) {
        loadOnchainSales(txids, undefined, EXPLORER_READS).then((found) => {
          if (!alive || !found) return;
          setOnchainSales((known) => new Map([...known, ...found.sales]));
          setDepositPages((known) => new Map([...known, ...found.pages]));
        }, failed);
      }
    }, ACTIVITY_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [focused, unsettledHashes, unsettledTxids]);

  // The transactions that brought funds back to the wallet (funds-recovery.ts): their deposits are
  // "Funds recovered", never a sale nor a reception. Read when a deposit none names yet comes (not
  // at each read of the wallet); the rows do not wait for it: unread, such a deposit shows as a
  // reception, never as a sale (no sale's address receives it).
  const [recovered, setRecovered] = useState<ReadonlyMap<string, bigint>>(new Map());
  const account = usePosProfile().profile;
  const walletId = wallet.connected && !isMemberProfile(account) ? account.walletId : null;
  // The payments this device saw to "Receive"'s bitcoin addresses (onchain-receive.ts): their rows
  // until the wallet credits them.
  const receiveOnchain = useReceiveOnchain(walletId);
  const unnamedDepositsKey = [
    ...receivedDeposits(data?.payments ?? [], data?.deposits ?? []).keys()
  ]
    .filter((txid) => !recovered.has(txid))
    .sort()
    .join(",");
  useEffect(() => {
    if (!focused || !walletId || unnamedDepositsKey === "") return;
    let alive = true;
    loadRecoveredTransactions(walletId).then(
      (found) => {
        if (alive && found) setRecovered((known) => new Map([...known, ...found]));
      },
      (error: unknown) => {
        logFailure("Reading the recovered funds failed", error);
      }
    );
    return () => {
      alive = false;
    };
  }, [focused, walletId, unnamedDepositsKey]);

  // The sales to Mt Pelerin the wallet's sendings paid (sale-records.ts): their rows a sale to Mt
  // Pelerin, with the sale as agreed in their details. The contacts the sendings went to
  // (contact-payments.ts): their names on the rows. The rows do not wait for them: unread, a
  // sending shows as the wallet has it.
  const sends = (data?.payments ?? []).filter((payment) => payment.direction === "send");
  const mtpNotes = useSendingNotes(
    focused,
    walletId,
    sends.flatMap((payment) => (payment.paymentHash ? [payment.paymentHash] : [])),
    readMtpSalesFound,
    "Reading the Mt Pelerin sales failed"
  );
  const contactNotes = useSendingNotes(
    focused,
    walletId,
    sends.map((payment) => payment.id),
    readContactPaymentsFound,
    "Reading the sendings' contacts failed"
  );
  const mtpSales = mtpNotes.notes;
  const contactPayments = contactNotes.notes;
  // The contacts as they are now (renamed since a sending: its new name), read at each focus.
  const { languageTag } = usePosProfile();
  const book = useContacts(focused && walletId !== null);
  const contactsView = book.view;
  const contacts = useMemo(
    () =>
      contactsView.state === "ready"
        ? contactsMatching(contactsView.contacts, "", languageTag)
        : [],
    [contactsView, languageTag]
  );

  // The integrations' orders paid on-chain not final yet ("Confirming", "Underpaid"): the wallet
  // knows nothing of them before it claims their deposits. Read when the wallet's data comes, again
  // once it is synced (an order with a Lightning invoice is told only then), and every
  // ACTIVITY_REFRESH_MS, with the wallet's last read. The list does not wait for them: an order's
  // row comes when read. A read without a majority's answer, or failing, keeps the orders read. The
  // wallet's last read, told (walletViewOf) only when the orders are read, not at each render.
  const walletRead = useRef<{ data: typeof data; synced: boolean }>({ data, synced: false });
  const synced = wallet.synced;
  useEffect(() => {
    walletRead.current = { data, synced };
  });
  const [orders, setOrders] = useState<readonly IntegrationOrder[]>(NO_ORDERS);
  // What the explorer listed at the orders' addresses (readIntegrationOrders): an address whose
  // orders can no longer change is not asked again, one the explorer fails shows as last read.
  const addressReads = useRef<AddressReads>(new Map());
  useEffect(() => {
    if (!focused || !hasData) return;
    let alive = true;
    // One read at a time: witnesses, leases, then the explorer may take longer than the interval.
    // Asked while one runs (the live watch), once more after it, as the records.
    let reading = false;
    let again = false;
    const read = () => {
      const { data: last, synced: lastSynced } = walletRead.current;
      if (!last) return;
      if (reading) {
        again = true;
        return;
      }
      const view = walletViewOf(last, lastSynced);
      reading = true;
      loadIntegrationOrders(view, addressReads.current)
        .then(
          (found) => {
            if (alive && found) setOrders(found);
          },
          (error: unknown) => {
            logFailure("Reading the integrations' orders failed", error);
          }
        )
        .finally(() => {
          reading = false;
          if (again && alive) {
            again = false;
            read();
          }
        });
    };
    read();
    readOrders.current = read;
    const timer = setInterval(read, ACTIVITY_REFRESH_MS);
    return () => {
      alive = false;
      readOrders.current = null;
      clearInterval(timer);
    };
  }, [focused, hasData, synced]);

  // Live (live.ts): a new record of an author of the list asks its read again at once. The
  // authors follow the roster as the records' last read gave it.
  const liveRoster = records?.roster ?? null;
  const liveKey = liveRoster === null ? "" : rosterKey(liveRoster);
  useEffect(() => {
    if (!focused || !wallet.connected) return;
    const watch = ownerLiveWatch();
    if (!watch) return;
    const asks: Record<LiveSource, ReturnType<typeof settled>> = {
      records: settled(() => readRecords.current?.()),
      invoices: settled(() => void refreshInvoices()),
      orders: settled(() => readOrders.current?.())
    };
    const stop = watchWhileActive(() =>
      watchOwnerActivity(watch.authors, watch.relays, (source) => asks[source].request())
    );
    return () => {
      stop();
      for (const ask of Object.values(asks)) ask.cancel();
    };
  }, [focused, wallet.connected, liveKey]);

  const links = records?.links ?? NONE_LINKS;
  const sales = records?.sales ?? NONE_SALES;
  const bankCardSales = records?.bankCardSales ?? NONE_BANK_CARD_SALES;
  const now = useNowUntil((at) => nextEnd(sales, links, at));
  // The payments listed: those of the last read, or of the list as it was while "Show more"'s rows
  // wait for their sales (see above).
  const [shownLimit, setShownLimit] = useState(listLimit);
  const caughtUp =
    missing.every(([hash]) => triedHashes.has(hash)) &&
    missingDeposits.every(([txid]) => triedTxids.has(txid));
  if (data && data.listLimit !== shownLimit && (data.listLimit < shownLimit || caughtUp)) {
    setShownLimit(data.listLimit);
  }
  // Fewer asked than read: none more shown meanwhile.
  const limit = Math.min(listLimit, shownLimit);
  const payments =
    data && data.payments.length > limit ? data.payments.slice(0, limit) : data?.payments;
  // All the wallet has: every payment it read, and it read them all.
  const listedAll = data !== null && data.listedAll && data.payments.length <= limit;
  // Nothing to ask for the payments listed (none received, or every one read already): tried. Those
  // "Show more" reads never take the list away meanwhile.
  const ready =
    data !== null &&
    recordsRead &&
    (declarationsTried ||
      [...receivedPayments(payments ?? []).keys()].every((hash) => declared.has(hash))) &&
    (onchainTried ||
      [...receivedDeposits(payments ?? [], data.deposits ?? []).keys()].every((txid) =>
        onchainSales.has(txid)
      ));
  // Since when the list holds every payment: on sattle.me's own account, whole months were read.
  const wholeMonths = data?.feeReceipts && data.payments.length <= limit;
  const listedSince =
    wholeMonths && !listedAll ? data.since : everyPaymentSince(payments ?? [], listedAll);
  // The payments seen to "Receive"'s bitcoin addresses since then: one seen before may be credited
  // beyond the list (ownerActivity).
  const onchainReceipts = useMemo(
    () => new Map([...receiveOnchain.receipts].filter(([, { seenAt }]) => seenAt >= listedSince)),
    [receiveOnchain.receipts, listedSince]
  );
  // Built again only when what it is built from changes (useMemo): the rows' identity tells the
  // acceptances' read (useAcceptances) and an invoice's details (rows.ts) that nothing changed.
  const deposits = data?.deposits;
  const feeOf = data?.feeOf ?? noFee;
  const rowsOf = useCallback(
    (listed: readonly WalletPayment[], receipts: typeof onchainReceipts) =>
      ownerActivity({
        payments: listed,
        declarations: declared,
        onchainSales,
        depositPages,
        deposits: deposits ?? [],
        links,
        receiptLinks: records?.receiptLinks,
        sales,
        bankCardSales,
        ...activityPeople(records),
        integrationOrders: orders,
        recovered,
        mtpSales,
        contactPayments,
        contacts,
        onchainReceipts: receipts,
        now
      }),
    [
      declared,
      onchainSales,
      depositPages,
      deposits,
      links,
      sales,
      bankCardSales,
      records,
      orders,
      recovered,
      mtpSales,
      contactPayments,
      contacts,
      now
    ]
  );
  const built: ActivityItem[] | null = useMemo(
    () => (ready ? withSattleFees(rowsOf(payments ?? [], onchainReceipts), feeOf) : null),
    [ready, rowsOf, payments, onchainReceipts, feeOf]
  );
  // The rows of the older payments a search reads, which the list does not hold without it: "To
  // follow up" leaves them out, the same before, during and after a search.
  const searchOnly = useMemo(() => {
    if (built === null || !payments || payments.length <= ownLimit) return NONE_ONLY;
    const own = payments.slice(0, ownLimit);
    const since = everyPaymentSince(own, false);
    const receipts = new Map([...onchainReceipts].filter(([, { seenAt }]) => seenAt >= since));
    const listed = new Set(rowsOf(own, receipts).map(({ id }) => id));
    return new Set(built.flatMap(({ id }) => (listed.has(id) ? [] : [id])));
  }, [built, payments, ownLimit, onchainReceipts, rowsOf]);
  const settling = useMemo(
    () => [
      ...links,
      ...pageLinksOf({
        payments: payments ?? [],
        deposits: deposits ?? [],
        declarations: declared,
        onchainSales
      })
    ],
    [links, payments, deposits, declared, onchainSales]
  );
  useAskOwnerFinals(built, settling, focused);
  // The owner's acceptances of its sales "Underpaid" (acceptance.ts).
  const accepted = useAcceptances(built, ownerAcceptanceReader(), focused && wallet.connected);
  const listed = accepted.items;
  // The invoices read too (or their read failed: the rows show without them), so that rows do not
  // regroup under a finger when they come.
  const list =
    listed === null || invoices.status === "loading"
      ? null
      : listWindow({
          items: withInvoices(listed, invoices.status === "ready" ? invoices.invoices : []),
          legacy,
          walletFrom: listedSince,
          limit,
          walletMore: !listedAll
        });
  const items = list?.items ?? null;
  // For an invoice's details (src/features/invoices/rows.ts).
  useEffect(() => {
    if (items && !isMemberProfile(account)) rememberOwnerRows(account.walletId, items);
  }, [items, account]);
  // What "Export" builds its rows from (src/features/wallet/export/), over the payments of the
  // period it asks: the same records, orders and invoices as the list, once the list shows.
  const exportSources: ExportSources | null =
    items === null
      ? null
      : {
          records,
          orders,
          // Not read (yet): null, never "no invoice".
          invoices: invoices.status === "ready" ? invoices.invoices : null,
          contacts
        };
  return {
    wallet,
    items,
    invoices,
    exportSources,
    /** Since when every movement is listed (Unix seconds; null until the list shows). */
    listedFrom: list?.listedFrom ?? null,
    /** Older movements are left out of `items`: "Show more" asks for them. */
    more: list?.more ?? false,
    /** "Show more" asked for more than the list shows yet. */
    loadingMore: listLimit > shownLimit,
    /** The rows only a search lists, by id (`ownLimit`). */
    searchOnly,
    /** What names the rows listed is still being read for the first time. */
    naming: legacyRead === null || mtpNotes.reading || contactNotes.reading,
    /**
     * A read the rows listed need ended without its answer: some may miss, or miss their name.
     * Never told of a read only running.
     */
    unread:
      missing.some(([hash]) => triedHashes.has(hash)) ||
      missingDeposits.some(([txid]) => triedTxids.has(txid)) ||
      (recordsRead && (records === null || records.unread > 0)) ||
      invoices.status === "failed" ||
      legacyRead === false ||
      mtpNotes.unread ||
      contactNotes.unread,
    /** Reads the acceptances again: the owner just accepted a sale. */
    refreshAcceptances: accepted.refresh
  };
}

const noFee = () => null;

/** The declarations of `found` that are told: not those that wait for a payment page's link. */
function declarationsTold(
  found: ReadonlyMap<string, DeclaredSale[]>
): ReadonlyMap<string, DeclaredSale[]> {
  return new Map([...found].filter(([, sales]) => !sales.some(awaitsPageLink)));
}

/** The payments of `received` a payment page's sale without a final version claims, as `id:at`. */
function unsettledPages(
  received: ReadonlyMap<string, number>,
  sales: ReadonlyMap<string, readonly DeclaredSale[]>
): string {
  return [...received]
    .filter(([id]) => sales.get(id)?.some(({ link }) => link?.final === null))
    .map(([id, at]) => `${id}:${at}`)
    .join(",");
}

/** The payments an `id:at` list names. */
function askedOf(key: string): [id: string, at: number][] {
  return key === ""
    ? []
    : key.split(",").map((entry) => {
        const [id, at] = entry.split(":");
        return [id!, Number(at)];
      });
}

const readMtpSalesFound = (hashes: readonly string[]) =>
  readMtpSales(hashes).then(({ sales, complete }) => ({ found: sales, complete }));
const readContactPaymentsFound = (ids: readonly string[]) =>
  readContactPayments(ids).then(({ notes, complete }) => ({ found: notes, complete }));

/**
 * The account's notes of the wallet's sendings, by `keys` (a payment's hash, its id): read for the
 * keys whose note was not looked for yet (not at each read of the wallet), until a majority of the
 * relays answered for them; asked again at the next focus of the screen otherwise. `reading`: some
 * were never answered for yet; `unread`: a read of some ended without a majority's answer.
 */
function useSendingNotes<T>(
  focused: boolean,
  walletId: string | null,
  keys: readonly string[],
  read: (keys: readonly string[]) => Promise<{ found: ReadonlyMap<string, T>; complete: boolean }>,
  failure: string
): { notes: ReadonlyMap<string, T>; reading: boolean; unread: boolean } {
  const [notes, setNotes] = useState<ReadonlyMap<string, T>>(new Map());
  const [keysRead, setKeysRead] = useState<ReadonlySet<string>>(new Set());
  // Those a read ended for, answered or not.
  const [keysTried, setKeysTried] = useState<ReadonlySet<string>>(new Set());
  const unreadKeys = [...new Set(keys)].filter((key) => !keysRead.has(key));
  const unreadKey = unreadKeys.sort().join(",");
  // Those being read: not asked again as older sendings join the list, their answer kept.
  const asking = useRef(new Set<string>());
  useEffect(() => {
    if (!focused || !walletId || unreadKey === "") return;
    const asked = unreadKey.split(",").filter((key) => !asking.current.has(key));
    if (asked.length === 0) return;
    for (const key of asked) asking.current.add(key);
    const tried = () => {
      for (const key of asked) asking.current.delete(key);
      setKeysTried((known) => new Set([...known, ...asked]));
    };
    read(asked).then(
      ({ found, complete }) => {
        tried();
        if (found.size > 0) setNotes((known) => new Map([...known, ...found]));
        // Without a majority's answer, the keys without a note are asked again at the next focus
        // of the screen.
        const done = complete ? asked : [...found.keys()];
        if (done.length > 0) setKeysRead((known) => new Set([...known, ...done]));
      },
      (error: unknown) => {
        logFailure(failure, error);
        tried();
      }
    );
  }, [failure, focused, read, walletId, unreadKey]);
  return {
    notes,
    reading: unreadKeys.some((key) => !keysTried.has(key)),
    unread: unreadKeys.some((key) => keysTried.has(key))
  };
}

/**
 * A link of `items` paid without its final version ("Confirming", linksAwaitingFinal): the owner's
 * device settles it now rather than at its next round (finals-wake.ts), while the list shows
 * (`active`). Asked again at each read of the links (a new `links`), which askOwnerFinals lets
 * through once per link and gap.
 */
export function useAskOwnerFinals(
  items: readonly ActivityItem[] | null,
  links: readonly LinkInfo[],
  active: boolean
): void {
  const awaiting = items === null ? "" : linksAwaitingFinal(items, links).join(",");
  useEffect(() => {
    if (!active || awaiting === "") return;
    const pages = links.flatMap(({ id, saleAuthor, key, page }) =>
      page ? [{ id, sale: saleAuthor, saleKey: key, page: page.id, paidAt: page.paidAt }] : []
    );
    askOwnerFinals(awaiting.split(","), undefined, pages);
  }, [active, awaiting, links]);
}

/** Who the live watch listens to, as text: it starts again when the roster's seats change. */
function rosterKey(roster: Roster): string {
  return [
    ...roster.employees.map(({ id }) => `e:${id}`),
    ...roster.assistants.map(({ id, invoicing }) => `a:${id}:${invoicing === false ? 0 : 1}`),
    ...roster.integrations.map(({ id }) => `i:${id}`),
    ...roster.removed.map(({ role, id }) => `r:${role}:${id}`)
  ].join(",");
}

/** The owner's team keys and link owner key, by team (a derivation per render would cost). */
const linkOwners = new WeakMap<TeamKeys, string>();

/**
 * Who reads the acceptances on the owner's devices: the open account's team keys and relays; null
 * without an account.
 */
function ownerAcceptanceReader(): AcceptanceReader | null {
  try {
    const { team, settings } = openTeam();
    let owner = linkOwners.get(team);
    if (owner === undefined) {
      owner = deriveLinkOwner(team).publicKey;
      linkOwners.set(team, owner);
    }
    return { owner, team, relays: settings.relays };
  } catch {
    return null;
  }
}

/**
 * What the owner's list was built from besides the wallet's payments (useOwnerActivity): the
 * employees' records and links (null when no read gave them), the integrations' orders not final
 * yet, the invoices of "New invoice" (null while not read), and the contacts by name (none while
 * not read: the sendings' notes name them then).
 */
export type ExportSources = {
  records: OwnerRecords | null;
  orders: readonly IntegrationOrder[];
  invoices: readonly Invoice[] | null;
  contacts?: readonly Contact[];
};

/**
 * "My activity": this employee's sales and payment links from its own records, read when the screen
 * shows and every ACTIVITY_REFRESH_MS while it does. `failed` when no relay answered and nothing
 * was read yet: data already shown stays.
 */
export function useMemberActivity() {
  const focused = useIsFocused();
  const [data, setData] = useState<MemberActivityData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!focused) return;
    let alive = true;
    // A month of records, page by page, may take longer than the interval: one read at a time, so
    // that an older one never replaces a newer one's data.
    let reading = false;
    const read = () => {
      if (reading) return Promise.resolve();
      reading = true;
      return loadMemberActivity(nowUnix())
        .then(
          (next) => {
            if (!alive) return;
            if (next) {
              setData(next);
              setFailed(false);
            } else setFailed(true);
          },
          (error: unknown) => {
            logFailure("Reading this employee's records failed", error);
            if (alive) setFailed(true);
          }
        )
        .finally(() => {
          reading = false;
        });
    };
    void read();
    const timer = setInterval(() => void read(), ACTIVITY_REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [focused, attempt]);

  const now = useNowUntil((at) =>
    nextEnd(data?.sales ?? NONE_SALES, data?.links ?? NONE_LINKS, at)
  );
  const built = data
    ? memberActivity({
        sales: data.sales,
        links: data.links,
        receiptLinks: data.receiptLinks,
        bankCardSales: data.bankCardSales,
        now
      })
    : null;
  // The owner's acceptances of its sales "Underpaid" (acceptance.ts), signed by the owner's key of
  // each sale, which the business's link owner key gives (its channel's).
  const registry = useBusinessRegistry(usePosProfile().profile);
  const reader: AcceptanceReader | null = registry
    ? { owner: registry.owner, team: null, relays: currentRelays() }
    : null;
  const { items } = useAcceptances(built, reader, focused, false);
  return {
    items,
    failed: failed && data === null,
    retry: () => {
      setFailed(false);
      setAttempt((n) => n + 1);
    }
  };
}
