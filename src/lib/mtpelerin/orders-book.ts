import {
  ORDERS_FIRST_SLICE_SECONDS,
  ORDERS_MAX_SLICE_SECONDS,
  ORDERS_REUSE_MS,
  ORDERS_WHOLE_READ_PAGES
} from "@/config/mtpelerin";
import { logFailure } from "@/lib/log/log";

import { ORDERS_PAGE_SIZE, type MtpOrdersQuery } from "./api";
import { appMtpEnvironment } from "./environment";
import { limitsFrom } from "./limits";
import { mtpOrdersPace } from "./orders-pace";
import { MTP_ORDERS_MAX, readMtpOrders, writeMtpOrders } from "./orders-store";
import { parseMtpOrders, serializeMtpOrders, type StoredOrders } from "./orders-store-format";
import { orderSettled } from "./sale";
import { MtpSessionLostError } from "./session";
import { SPLIT_CLOCK_GAP_SECONDS } from "./split";
import type { MtpOrder, MtpOrdersPage } from "./types";

/*
 * The orders of a Mt Pelerin profile, read once for every screen: Mt Pelerin lists them 20 a page,
 * thousands for a busy merchant. A book per profile, for as long as its account is open, holds
 * every order of its last reading (`readings`), which is read from now back:
 * - what was made since the reading before it. Usually one page;
 * - the orders of that one not settled yet (sale.ts orderSettled), each alone or several at once,
 *   whichever asks for fewer pages: the settled ones around them are not read again. The two
 *   readings are then one;
 * - then what an asker wants from before.
 * Each part is read whole when it is short (ORDERS_WHOLE_READ_PAGES), else slice by slice, each kept
 * once read to its end: a reading that fails is met by the next one, then goes on, and an asker is
 * answered as soon as what it asked for is there. How Mt Pelerin sorts its list is not documented:
 * nothing relies on it. The orders are kept on the device too (orders-store.ts), for the next
 * opening: none answers before a reading passed over it. One reading at a time, at Mt Pelerin's pace (orders-pace.ts). Times in Unix seconds
 * unless their name says ms.
 */

/** What an asker wants: its orders from `from`, or the latest ones until `enough` says so. */
type Ask = {
  from: number;
  enough: ((orders: readonly MtpOrder[]) => boolean) | null;
  /** The earliest reading that answers it, and the epoch it must be of (Book.epoch). */
  since: number;
  epoch: number;
  list: ListOrders;
  now: () => number;
  resolve: (read: OrdersRead) => void;
  reject: (error: unknown) => void;
};

/** A page of the list, read with the asker's session. */
export type ListOrders = (query: MtpOrdersQuery) => Promise<MtpOrdersPage>;

/** Orders, newest first; `complete`: every one of the period asked, else its latest only. */
export type OrdersRead = { orders: MtpOrder[]; complete: boolean };

/** How far a long reading is: the share of the period read, 0 to 1, and the orders read. */
export type OrdersProgress = { share: number; orders: number };

/** Every order created from `from` to now is read, as of `at` (ms), the book then at `epoch`. */
type Reading = {
  from: number;
  at: number;
  epoch: number;
  /** What comes before `from` is too long to be read whole. */
  slicing: boolean;
};

type Book = {
  personId: string;
  orders: Map<string, MtpOrder>;
  /**
   * What `orders` holds: the last reading, after those it has not joined yet (join), oldest first,
   * nothing known between two of them: the last one only answers. Its `from` is Infinity before its
   * first slice.
   */
  readings: Reading[];
  /** Raised when what was read is known to be out of date (markOrdersStale). */
  epoch: number;
  asks: Ask[];
  running: boolean;
  /** The earliest time asked for since the book opened: the device keeps the orders from then. */
  wantedFrom: number;
  progress: OrdersProgress | null;
  listeners: Set<() => void>;
  /** The device's copy: read once, then what was last written of it; never over a newer app's. */
  stored: { newer: boolean; kept: string } | null;
  /** Dropped (dropOrdersBooks): what it still reads is thrown away. */
  dropped: boolean;
};

const books = new Map<string, Book>();

function bookOf(personId: string): Book {
  let book = books.get(personId);
  if (!book) {
    book = {
      personId,
      orders: new Map(),
      readings: [],
      epoch: 0,
      asks: [],
      running: false,
      wantedFrom: Infinity,
      progress: null,
      listeners: new Set(),
      stored: null,
      dropped: false
    };
    books.set(personId, book);
  }
  return book;
}

/** The ISO 8601 day of `ms` (UTC), as the orders' `fromDate` / `toDate`. */
function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * The orders' days from `fromMs` to `toMs`. Mt Pelerin reads them at midnight in Zurich (`tz`'s
 * default: 2026-01-01 is 2025-12-31T23:00:00Z), the device may be elsewhere: a day more on each
 * side, then the orders of the period only. `toDate` defaults to `fromDate` + 7 days: always given.
 */
export function orderDays(fromMs: number, toMs: number): { fromDate: string; toDate: string } {
  const day = 24 * 60 * 60_000;
  return { fromDate: isoDay(fromMs - day), toDate: isoDay(toMs + 2 * day) };
}

/**
 * The orders of `personId`'s profile created in [`fromMs`, `toMs`) (to now without `toMs`), however
 * many. With `enough`, the latest of them only, as soon as it says so of those read. What was read
 * less than `maxAgeMs` ago is not read again, unless an order was made since (markOrdersStale).
 * Rejects when Mt Pelerin could not be read: never a part told as all.
 */
export async function readOrders(
  personId: string,
  {
    fromMs,
    toMs,
    enough = null,
    maxAgeMs = ORDERS_REUSE_MS,
    now,
    list
  }: {
    fromMs: number;
    toMs?: number;
    enough?: Ask["enough"];
    maxAgeMs?: number;
    now: () => number;
    list: ListOrders;
  }
): Promise<OrdersRead> {
  const book = bookOf(personId);
  const nowMs = now();
  // The device's clock went back: nothing tells how old the last reading is.
  const last = book.readings.at(-1);
  if (last && last.at > nowMs) book.epoch += 1;
  // The reading of what may have changed, awaited already, answers those who ask meanwhile.
  const changing = book.readings.length > 1 || last?.from === Infinity;
  const shared = changing ? book.asks.map(({ since }) => since).filter(Number.isFinite) : [];
  const from = Math.floor(fromMs / 1000);
  book.wantedFrom = Math.min(book.wantedFrom, from);
  const read = await new Promise<OrdersRead>((resolve, reject) => {
    book.asks.push({
      from,
      enough,
      since: Math.min(nowMs - maxAgeMs, ...shared),
      epoch: book.epoch,
      list,
      now,
      resolve,
      reject
    });
    if (!book.running) void run(book);
  });
  if (toMs === undefined) return read;
  const to = Math.floor(toMs / 1000);
  return { ...read, orders: read.orders.filter((order) => order.createdAt < to) };
}

/** Reads until every asker is answered; a failure is all of theirs. */
async function run(book: Book): Promise<void> {
  book.running = true;
  const { now } = book.asks[0]!;
  try {
    await load(book);
    for (;;) {
      if (book.dropped) throw new MtpSessionLostError();
      book.asks = book.asks.filter((ask) => {
        const read = answer(book, ask);
        if (read) ask.resolve(read);
        return read === null;
      });
      if (book.asks.length === 0) return;
      await step(book);
    }
  } catch (error) {
    for (const ask of book.asks.splice(0)) ask.reject(error);
  } finally {
    if (!book.dropped) save(book, now());
    book.running = false;
    tell(book, null);
  }
}

const answers = (reading: Reading, ask: Ask) =>
  reading.epoch >= ask.epoch && reading.at >= ask.since;

/** What the last reading holds for `ask`, null while it does not hold it. */
function answer(book: Book, ask: Ask): OrdersRead | null {
  const last = book.readings.at(-1);
  if (!last || !answers(last, ask)) return null;
  const complete = last.from <= ask.from;
  const from = Math.max(last.from, ask.from);
  const orders = [...book.orders.values()]
    .filter((order) => order.createdAt >= from)
    .sort((a, b) => b.createdAt - a.createdAt);
  return complete || ask.enough?.(orders) ? { orders, complete } : null;
}

/**
 * Until when `reading` holds every order: the hour before it was made is read again. The device's
 * clock may have gone back since.
 */
const heldUntil = ({ from, at }: Reading, now: number) =>
  Math.max(from, Math.min(now, Math.floor(at / 1000)) - SPLIT_CLOCK_GAP_SECONDS);

/** The orders `reading` holds before `top` that were not settled when it was made, newest first. */
function openOrders(book: Book, reading: Reading, top: number, now: number): MtpOrder[] {
  const until = Math.min(top, heldUntil(reading, now));
  const at = Math.floor(reading.at / 1000);
  return [...book.orders.values()]
    .filter(({ createdAt }) => createdAt >= reading.from && createdAt < until)
    .filter((order) => !orderSettled(order, at))
    .sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The last reading brought down over what the one before it holds settled: to its next order not
 * settled, or, without any, the two made one, as of the last. Whether it moved.
 */
function join(book: Book, now: number): boolean {
  const { readings } = book;
  const [before, last] = [readings.at(-2), readings.at(-1)];
  if (!before || !last || last.from > heldUntil(before, now)) return false;
  const next = openOrders(book, before, last.from, now)[0];
  if (!next) {
    readings.splice(-2, 2, { ...last, from: before.from, slicing: before.slicing });
    return true;
  }
  if (next.createdAt + 1 >= last.from) return false;
  last.from = next.createdAt + 1;
  return true;
}

/**
 * How many of `open` (newest first) to read again at once, down from `top`, so that the fewest
 * pages are asked for, as far as the orders held tell: each one left out takes a page of its own.
 * `bottom`: down to where it is read anyway; null, the first one of `open` at least is taken.
 */
function openTaken(book: Book, open: MtpOrder[], top: number, bottom: number | null): number {
  if (open.length === 0) return 0;
  const times = [...book.orders.values()].map(({ createdAt }) => createdAt).sort((a, b) => b - a);
  const pages = (from: number) => {
    const { fromDate, toDate } = orderDays(from * 1000, top * 1000);
    const [first, end] = [Date.parse(fromDate) / 1000, Date.parse(toDate) / 1000];
    const listed = times.filter((time) => time >= first && time < end).length;
    return Math.floor(listed / ORDERS_PAGE_SIZE) + 1;
  };
  let taken = 0;
  let fewest = bottom === null ? Infinity : pages(bottom) + open.length;
  for (const [index, { createdAt }] of open.entries()) {
    if (createdAt < top - ORDERS_MAX_SLICE_SECONDS && taken > 0) break;
    // Those of the same second go together.
    if (open[index + 1]?.createdAt === createdAt) continue;
    const alone = bottom === null && index === 0;
    const asked = (alone ? 1 : pages(createdAt)) + open.length - index - 1;
    if (asked < fewest) [taken, fewest] = [index + 1, asked];
  }
  return taken;
}

/** The next part, or slice of it, read and kept. */
async function step(book: Book): Promise<void> {
  const { list, now: clock } = book.asks.at(-1)!;
  const { readings } = book;
  const nowMs = clock();
  const now = Math.floor(nowMs / 1000);
  const wanted = Math.min(...book.asks.map((ask) => ask.from));
  const last = readings.at(-1);
  if (!last || book.asks.some((ask) => !answers(last, ask))) {
    if (last?.from === Infinity) readings.pop();
    readings.push({ from: Infinity, at: nowMs, epoch: book.epoch, slicing: false });
  } else if (join(book, now)) {
    return;
  }
  // The part to read, [bottom, top), before what `part` holds already.
  const part = readings.at(-1)!;
  const before = readings.at(-2);
  const top = part.from;
  const start = Math.min(top, now);
  const until = before ? Math.max(wanted, heldUntil(before, now)) : wanted;
  const open = before
    ? openOrders(book, before, top, now).filter(({ createdAt }) => createdAt >= wanted)
    : [];
  // All held but these: each reading of some of them is short.
  const reopening = before !== undefined && top <= until;
  const taken = openTaken(book, open, start, reopening ? null : until);
  const bottom = open[taken - 1]?.createdAt ?? until;
  const orderId = reopening && taken === 1 ? open[0]!.id : undefined;
  if (reopening && open.length - taken >= ORDERS_WHOLE_READ_PAGES) part.slicing = true;
  const slice = Math.min(
    ORDERS_MAX_SLICE_SECONDS,
    Math.max(ORDERS_FIRST_SLICE_SECONDS, 3 * (now - start))
  );
  const { slicing } = part;
  const from = slicing ? Math.max(bottom, start - slice) : bottom;
  const pages =
    !slicing && !reopening && start - bottom > slice ? ORDERS_WHOLE_READ_PAGES : Infinity;

  /** The share read of [wanted, now], and the orders, those of the pages just read included. */
  const progress = (read: number): OrdersProgress => {
    const unread = readings.map((reading, index) => {
      const held = readings[index - 1];
      const oldest = held && openOrders(book, held, reading.from, now).at(-1)?.createdAt;
      const down = held ? Math.min(heldUntil(held, now), oldest ?? Infinity) : wanted;
      return Math.max(0, Math.min(reading.from, now) - Math.max(wanted, down));
    });
    const share = 1 - unread.reduce((sum, seconds) => sum + seconds, 0) / Math.max(1, now - wanted);
    return { share, orders: book.orders.size + read };
  };
  const reread = ({ id, createdAt }: MtpOrder) =>
    createdAt >= from && createdAt < top && (orderId === undefined || id === orderId);
  const seen = new Map<string, MtpOrder>();
  const days = orderDays(from * 1000, Math.min(top * 1000, nowMs));
  for (let page = 0; ; page++) {
    if (page === pages) {
      part.slicing = true;
      return;
    }
    if (slicing) {
      tell(book, progress([...seen.keys()].filter((id) => !book.orders.has(id)).length));
    }
    const { orders } = await mtpOrdersPace.run(() =>
      book.dropped
        ? Promise.reject(new MtpSessionLostError())
        : list({ ...days, skip: page * ORDERS_PAGE_SIZE, orderId })
    );
    // One order on two pages (a new one meanwhile): once.
    for (const order of orders) if (reread(order)) seen.set(order.id, order);
    if (orders.length < ORDERS_PAGE_SIZE) break;
  }
  if (book.dropped) return;

  for (const order of book.orders.values()) if (reread(order)) book.orders.delete(order.id);
  for (const order of seen.values()) book.orders.set(order.id, order);
  part.from = from;
  if (from === bottom && !reopening) part.slicing = false;
  join(book, now);
  // A long reading is kept as it goes, a short one at its end (run).
  if (!before || slicing) save(book, nowMs);
}

/** The device's copy taken in, once: this profile's only. Unreadable, it is as none. */
async function load(book: Book): Promise<void> {
  if (book.stored) return;
  book.stored = { newer: false, kept: "" };
  try {
    const now = Math.floor(book.asks[0]!.now() / 1000);
    const record = parseMtpOrders(await readMtpOrders(), now);
    if (record === "damaged") throw new Error("The Mt Pelerin orders kept are damaged");
    if (record === "newer") book.stored.newer = true;
    else if (record?.personId === book.personId && record.environment === appMtpEnvironment()) {
      for (const order of record.orders) book.orders.set(order.id, order);
      // Of no epoch: what may have changed since is read first.
      book.readings = record.periods.map(({ from, until }) => ({
        from,
        at: (until + SPLIT_CLOCK_GAP_SECONDS) * 1000,
        epoch: -1,
        slicing: false
      }));
      book.stored.kept = keptOf(record);
    }
  } catch (error) {
    logFailure("Reading the Mt Pelerin orders kept on this device failed", error, false);
  }
}

/** What tells a record from another: a reading that changes nothing in it is not written. */
function keptOf({ periods, orders }: Pick<StoredOrders, "periods" | "orders">): string {
  const until = periods.at(-1)?.until ?? 0;
  const open = orders.filter((order) => !orderSettled(order, until));
  return [orders.length, open.length, ...periods.map(({ from }) => from)].join();
}

/**
 * The orders of each reading written on the device, when they are not those it has: those the
 * limits count (limits.ts) or asked for, the newest MTP_ORDERS_MAX. A failure (no room left) leaves
 * none there: the book is in memory, read all the same.
 */
function save(book: Book, nowMs: number): void {
  if (!book.stored || book.stored.newer) return;
  const now = Math.floor(nowMs / 1000);
  let first = Math.min(book.wantedFrom, limitsFrom(new Date(nowMs)));
  const periodsKept = () =>
    book.readings
      .map((reading, index, all) => ({
        from: Math.max(first, reading.from),
        until: Math.min(heldUntil(reading, now), all[index + 1]?.from ?? Infinity)
      }))
      .filter(({ from, until }) => from < until);
  let periods = periodsKept();
  const inPeriods = (order: MtpOrder) =>
    periods.some(({ from, until }) => order.createdAt >= from && order.createdAt < until);
  let orders = [...book.orders.values()]
    .filter(inPeriods)
    .sort((a, b) => b.createdAt - a.createdAt);
  if (orders.length > MTP_ORDERS_MAX) {
    // From just after the newest one left out: the periods kept are still held whole.
    first = orders[MTP_ORDERS_MAX]!.createdAt + 1;
    periods = periodsKept();
    orders = orders.filter(inPeriods);
  }
  const kept = keptOf({ periods, orders });
  if (book.stored.kept === kept) return;
  book.stored = { newer: false, kept };
  const { personId } = book;
  const environment = appMtpEnvironment();
  try {
    writeMtpOrders(serializeMtpOrders({ environment, personId, periods, orders }));
  } catch (error) {
    logFailure("Keeping the Mt Pelerin orders on this device failed", error, false);
    removeStored();
  }
}

function removeStored(): void {
  try {
    writeMtpOrders(null);
  } catch (error) {
    logFailure("Removing the Mt Pelerin orders kept on this device failed", error, false);
  }
}

function tell(book: Book, progress: OrdersProgress | null): void {
  if (book.progress === progress) return;
  book.progress = progress;
  for (const listener of book.listeners) listener();
}

/** How far the long reading of `personId`'s orders is; null while none runs. */
export function ordersProgress(personId: string): OrdersProgress | null {
  return books.get(personId)?.progress ?? null;
}

/** Calls `listener` at each change of ordersProgress; returns the unsubscribe function. */
export function subscribeOrdersProgress(personId: string, listener: () => void): () => void {
  const { listeners } = bookOf(personId);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** An order of `personId` was made or paid here: the next reading asks Mt Pelerin again. */
export function markOrdersStale(personId: string): void {
  const book = books.get(personId);
  if (book) book.epoch += 1;
}

/** The account closed: the books go from memory, their readings end. The device's copy stays. */
export function dropOrdersBooks(): void {
  for (const book of books.values()) book.dropped = true;
  books.clear();
}

/** Logged out of Mt Pelerin, or of the device: no order is kept anywhere. */
export function forgetMtpOrders(): void {
  dropOrdersBooks();
  removeStored();
}
