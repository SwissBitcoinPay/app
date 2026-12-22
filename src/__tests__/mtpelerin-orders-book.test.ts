import { Directory, File, Paths } from "expo-file-system";

import { ORDERS_REUSE_MS } from "@/config/mtpelerin";
import { wipeDevice } from "@/features/settings/device-wipe";
import { readLog } from "@/lib/log/log";
import type { MtpOrdersQuery } from "@/lib/mtpelerin/api";
import { MtPelerinError } from "@/lib/mtpelerin/errors";
import {
  dropOrdersBooks,
  forgetMtpOrders,
  markOrdersStale,
  ordersProgress,
  readOrders,
  subscribeOrdersProgress,
  type OrdersProgress
} from "@/lib/mtpelerin/orders-book";
import { mtpOrdersPace } from "@/lib/mtpelerin/orders-pace";
import { MTP_ORDERS_DIR_NAME } from "@/lib/mtpelerin/orders-store";
import { parseMtpOrders, serializeMtpOrders } from "@/lib/mtpelerin/orders-store-format";
import { MtpSessionLostError } from "@/lib/mtpelerin/session";
import type { MtpOrder } from "@/lib/mtpelerin/types";

/*
 * The orders of a Mt Pelerin profile, read once for every screen and kept on the device
 * (src/lib/mtpelerin/orders-book.ts, orders-store*.ts), at Mt Pelerin's pace (orders-pace.ts):
 * against a list in memory, on Jest's fake clock. Fictitious data only.
 */

const PERSON = "person-1";
const NOW = Date.UTC(2026, 10, 15, 12);
const YEAR = Date.UTC(2026, 0, 1);
const HOUR = 3600;
const DAY = 24 * HOUR;

let serial = 0;

/** A sale wired, made `ago` seconds before NOW. */
function sale(ago: number, patch: Partial<MtpOrder> = {}): MtpOrder {
  serial += 1;
  const createdAt = NOW / 1000 - ago;
  return {
    id: `order-${serial}`,
    shortId: `s${serial}`,
    type: "fixing",
    status: "finished",
    sourceCurrency: "sat",
    sourceAmount: { units: 10_000n, scale: 0 },
    destCurrency: "CHF",
    destAmount: { units: 832n, scale: 2 },
    sourceWithFees: null,
    rate: { units: 84318n, scale: 8 },
    network: "lightning_mainnet",
    beneficiaryId: "bank-1",
    createdAt,
    expiresAt: createdAt + HOUR,
    transactionStatus: "finished",
    oid: null,
    paymentHash: "ab".repeat(32),
    ...patch
  };
}

/** `count` sales wired, one every `every` seconds, the last one a day old. */
const sales = (count: number, every: number) =>
  Array.from({ length: count }, (_, index) => sale(DAY + index * every));

/** Mt Pelerin's list of `orders`, in the order they are given: each call, and when it came. */
function mtPelerin(orders: MtpOrder[]) {
  const calls: (MtpOrdersQuery & { at: number })[] = [];
  /** The answer of the next calls, in place of the list. */
  const failures: (Error | null)[] = [];
  const list = async (query: MtpOrdersQuery) => {
    calls.push({ ...query, at: Date.now() });
    const failure = failures.shift();
    if (failure) throw failure;
    const [from, to] = [query.fromDate, query.toDate].map((day) => Date.parse(day) / 1000);
    const listed = orders.filter(
      ({ id, createdAt }) => createdAt >= from! && createdAt < to! && (query.orderId ?? id) === id
    );
    return { orders: listed.slice(query.skip, query.skip + 20) };
  };
  return { orders, calls, failures, list };
}

type Server = ReturnType<typeof mtPelerin>;

/** `readOrders` of the year (or `options`), once its reading is over. */
async function read(
  server: Server,
  options: Partial<Parameters<typeof readOrders>[1]> = {},
  personId = PERSON
) {
  const reading = readOrders(personId, {
    fromMs: YEAR,
    now: () => Date.now(),
    list: server.list,
    ...options
  });
  // A failure is the caller's: never unhandled while the clock runs.
  reading.catch(() => undefined);
  await settle(reading);
  return reading;
}

/** Runs the clock until `promise` is settled. */
async function settle(promise: Promise<unknown>) {
  let over = false;
  promise.then(
    () => (over = true),
    () => (over = true)
  );
  for (let turn = 0; !over && turn < 5_000; turn++) await jest.advanceTimersByTimeAsync(250);
}

const ids = (orders: readonly MtpOrder[]) => orders.map(({ id }) => id);
const newestFirst = (orders: readonly MtpOrder[]) =>
  ids([...orders].sort((a, b) => b.createdAt - a.createdAt));
const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
const stored = () => new File(new Directory(Paths.document, MTP_ORDERS_DIR_NAME), "orders.json");
const storedRecord = async () =>
  stored().exists ? parseMtpOrders(await stored().text(), Date.now() / 1000) : null;

/** The app closed and opened again: its memory gone, the device's copy there. */
function restart() {
  dropOrdersBooks();
  mtpOrdersPace.reset();
}

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  forgetMtpOrders();
  mtpOrdersPace.reset();
});

afterEach(() => {
  forgetMtpOrders();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("a reading", () => {
  it("takes one call for a small account, without any progress to show", async () => {
    const server = mtPelerin(sales(12, DAY));
    const told = jest.fn();
    subscribeOrdersProgress(PERSON, told);
    await expect(read(server)).resolves.toEqual({
      orders: [...server.orders],
      complete: true
    });
    expect(server.calls).toHaveLength(1);
    expect(told).not.toHaveBeenCalled();
  });

  it.each(["newest first", "oldest first", "in no order"])(
    "reads thousands of orders whole, slice by slice, whatever the list's order (%s)",
    async (order) => {
      const all = sales(3_000, 9_000);
      const listed = [...all];
      if (order === "oldest first") listed.reverse();
      if (order === "in no order") {
        listed.sort((a, b) => (Number(a.id.slice(6)) % 7) - (Number(b.id.slice(6)) % 7));
      }
      const server = mtPelerin(listed);
      const told: OrdersProgress[] = [];
      subscribeOrdersProgress(PERSON, () => {
        const progress = ordersProgress(PERSON);
        if (progress) told.push(progress);
      });
      const { orders, complete } = await read(server);
      expect(complete).toBe(true);
      expect(ids(orders)).toEqual(newestFirst(all));
      // How far it is only goes forward, up to its end; nothing is told once it is over.
      const shares = told.map(({ share }) => share);
      expect(shares).toEqual([...shares].sort((a, b) => a - b));
      expect(shares[0]).toBe(0);
      expect(shares.at(-1)).toBeGreaterThan(0.8);
      expect(shares.at(-1)).toBeLessThan(1);
      expect(told.at(-1)!.orders).toBeGreaterThan(2_500);
      expect(ordersProgress(PERSON)).toBeNull();
      // Four calls a second at most.
      const gaps = server.calls.slice(1).map(({ at }, index) => at - server.calls[index]!.at);
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(250);
    }
  );

  it("gives the latest ones as soon as they are read, the year's reading going on", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    const year = read(server);
    let over = false;
    void year.then(() => (over = true));
    const latest = await read(server, { enough: (orders) => orders.length >= 21 });
    expect(latest.complete).toBe(false);
    expect(ids(latest.orders).slice(0, 21)).toEqual(newestFirst(server.orders).slice(0, 21));
    expect(server.calls.length).toBeLessThan(15);
    expect(over).toBe(false);
    await expect(year).resolves.toMatchObject({ complete: true });
  });

  it("stops once the latest ones asked for are read", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    await read(server, { enough: (orders) => orders.length >= 21 });
    const calls = server.calls.length;
    await wait(60_000);
    expect(server.calls).toHaveLength(calls);
  });

  it("is one for those who ask at once", async () => {
    const server = mtPelerin(sales(30, DAY));
    const [year, month] = await Promise.all([
      read(server),
      read(server, { fromMs: NOW - 10 * DAY * 1000, toMs: NOW - 5 * DAY * 1000 })
    ]);
    expect(year.orders).toHaveLength(30);
    expect(month.orders.map(({ createdAt }) => NOW / 1000 - createdAt)).toEqual(
      [6, 7, 8, 9, 10].map((days) => days * DAY)
    );
    expect(server.calls.map(({ skip }) => skip)).toEqual([0, 20]);
  });

  it("goes on after a failure from the last slice read", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    server.failures.push(...Array<null>(60).fill(null));
    server.failures.push(new MtPelerinError("server", 500), new MtPelerinError("server", 500));
    await expect(read(server)).rejects.toMatchObject({ code: "server" });
    expect(ordersProgress(PERSON)).toBeNull();
    const first = server.calls.splice(0);
    const { orders } = await read(server);
    expect(ids(orders)).toEqual(newestFirst(server.orders));
    // What was read is not read again: less is left than the whole takes.
    expect(server.calls.length).toBeLessThan(170 - 30);
    // The recent orders once more, then the slices never read: none that ends among those read.
    const deepest = first.at(-1)!.toDate;
    expect(server.calls.slice(1).every(({ toDate }) => toDate <= deepest)).toBe(true);
  });

  it("waits when Mt Pelerin asks to, then reads the same page again", async () => {
    const server = mtPelerin(sales(30, DAY));
    server.failures.push(
      null,
      new MtPelerinError("refused", 429),
      new MtPelerinError("server", 503)
    );
    const paused: (string | undefined)[] = [];
    const unsubscribe = mtpOrdersPace.subscribe((pause) => paused.push(pause?.reason));
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 30 } });
    unsubscribe();
    expect(server.calls.map(({ skip }) => skip)).toEqual([0, 20, 20, 20]);
    expect(paused).toEqual(["refused", undefined, "refused", undefined]);
    // Pauses of 2 s, then of 5 s.
    expect(server.calls[2]!.at - server.calls[1]!.at).toBeGreaterThanOrEqual(2_000);
    expect(server.calls[3]!.at - server.calls[2]!.at).toBeGreaterThanOrEqual(5_000);
  });

  it("fails at once offline, and for a session lost without asking again", async () => {
    const server = mtPelerin(sales(3, DAY));
    server.failures.push(new MtPelerinError("offline"), new MtPelerinError("offline"));
    await expect(read(server)).rejects.toMatchObject({ code: "offline" });
    expect(Date.now() - NOW).toBeLessThan(2_000);
    server.calls.length = 0;
    server.failures.push(new MtpSessionLostError());
    await expect(read(server)).rejects.toBeInstanceOf(MtpSessionLostError);
    expect(server.calls).toHaveLength(1);
  });
});

describe("what was read already", () => {
  it("answers for a few seconds, then only what may have changed is read", async () => {
    const server = mtPelerin(sales(40, DAY));
    await read(server);
    server.calls.length = 0;
    await read(server);
    expect(server.calls).toEqual([]);
    await wait(ORDERS_REUSE_MS + 1);
    const made = sale(-10);
    server.orders.push(made);
    const { orders } = await read(server);
    expect(orders).toHaveLength(41);
    expect(orders[0]).toEqual(made);
    // The last hour (a day more for the time zones), in one call.
    expect(server.calls.map(({ fromDate, skip }) => [fromDate, skip])).toEqual([["2026-11-14", 0]]);
  });

  it("is read again at once after an order was made here", async () => {
    const server = mtPelerin(sales(3, DAY));
    await read(server);
    const made = sale(0);
    server.orders.push(made);
    markOrdersStale(PERSON);
    // However old an answer may be otherwise.
    const { orders } = await read(server, { maxAgeMs: Infinity });
    expect(orders).toContainEqual(made);
  });

  it("is read again where an order was not settled: its new state, or its end", async () => {
    const open = sale(20 * DAY, { status: "validated", transactionStatus: "pending" });
    const gone = sale(10 * DAY, { status: "pending", transactionStatus: "onhold" });
    const server = mtPelerin([...sales(40, DAY), open, gone]);
    await read(server);
    await wait(ORDERS_REUSE_MS + 1);
    server.calls.length = 0;
    server.orders[server.orders.indexOf(open)] = { ...open, transactionStatus: "finished" };
    server.orders.splice(server.orders.indexOf(gone), 1);
    const { orders } = await read(server);
    expect(orders.find(({ id }) => id === open.id)?.transactionStatus).toBe("finished");
    expect(ids(orders)).not.toContain(gone.id);
    // The recent ones down to the first, in one page, then the second alone.
    expect(server.calls.map(({ fromDate, orderId }) => [fromDate, orderId])).toEqual([
      ["2026-11-04", undefined],
      ["2026-10-25", open.id]
    ]);
    // All settled now: the last hour only.
    await wait(ORDERS_REUSE_MS + 1);
    server.calls.length = 0;
    await read(server);
    expect(server.calls.map(({ fromDate }) => fromDate)).toEqual(["2026-11-14"]);
  });

  it("is dropped with its reading when the account closes", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    const reading = read(server);
    reading.catch(() => undefined);
    await wait(5_000);
    dropOrdersBooks();
    await expect(reading).rejects.toBeInstanceOf(MtpSessionLostError);
    const calls = server.calls.length;
    await wait(10_000);
    expect(server.calls).toHaveLength(calls);
  });
});

describe("what may have changed, when it is long", () => {
  const DAYS = DAY * 1000;

  /** 100 sales read, then 1 500 more in forty days, from another device. */
  async function away() {
    const server = mtPelerin(sales(100, 2 * DAY));
    await read(server);
    await wait(40 * DAYS);
    server.orders.push(...Array.from({ length: 1_500 }, (_, index) => sale(-60 - index * 2_300)));
    return server;
  }

  /** Reads until `calls` calls are made, then fails: the network gone. */
  async function cut(server: Server, calls: number) {
    server.calls.length = 0;
    server.failures.push(
      ...Array<null>(calls).fill(null),
      new MtPelerinError("server", 500),
      new MtPelerinError("server", 500)
    );
    await expect(read(server)).rejects.toMatchObject({ code: "server" });
    server.calls.length = 0;
  }

  it.each(["in memory", "after a restart"])(
    "goes on from the last slice read, %s",
    async (where) => {
      const server = await away();
      await cut(server, 70);
      if (where === "after a restart") restart();
      await wait(HOUR * 1000);
      const made = sale(Math.ceil((NOW - Date.now()) / 1000) + 60);
      server.orders.push(made);
      const { orders, complete } = await read(server);
      expect(complete).toBe(true);
      expect(ids(orders)).toEqual(newestFirst(server.orders));
      // Of 98 uncut: the slice under way when it was cut is read again, those before are not.
      expect(server.calls.length).toBeLessThan(60);
    }
  );

  it("goes on after several cuts, each new order and change read", async () => {
    const server = mtPelerin(sales(100, 2 * DAY));
    await read(server);
    // Forty days away, 1 500 sales more, one of them not settled yet.
    restart();
    await wait(40 * DAYS);
    const more = Array.from({ length: 1_500 }, (_, index) => sale(-39 * DAY + index * 2_200));
    const open = sale(-30 * DAY, { transactionStatus: "pending" });
    server.orders.push(...more, open);
    for (const part of [30, 25, 20]) {
      await cut(server, part);
      restart();
      await wait(HOUR * 1000);
      server.orders.push(sale(Math.ceil((NOW - Date.now()) / 1000) + 60));
    }
    server.orders[server.orders.indexOf(open)] = { ...open, transactionStatus: "finished" };
    const { orders } = await read(server);
    expect(ids(orders)).toEqual(newestFirst(server.orders));
    expect(orders.find(({ id }) => id === open.id)?.transactionStatus).toBe("finished");
    expect(ordersProgress(PERSON)).toBeNull();
    // What is kept at the end is one period again.
    const record = await storedRecord();
    expect(record).toHaveProperty("periods.length", 1);
  });

  it("never tells a period with a hole as read", async () => {
    const server = await away();
    await cut(server, 40);
    const record = await storedRecord();
    if (record === null || typeof record === "string") throw new Error("Nothing kept");
    const [before, after] = record.periods;
    expect(record.periods).toHaveLength(2);
    // Up to an hour before the first reading, then from the last slice read: nothing in between.
    expect(before!.until).toBe(NOW / 1000 - HOUR);
    expect(after!.from).toBeGreaterThan(before!.until + 10 * DAY);
    const between = (order: MtpOrder) =>
      order.createdAt >= before!.until && order.createdAt < after!.from;
    expect(record.orders.some(between)).toBe(false);
    expect(server.orders.some(between)).toBe(true);
  });

  describe("with the latest sales asked for, whatever their age", () => {
    /** 200 sales read, then 200 more in five days, from another device: the latest 21 read. */
    async function away(failing: boolean) {
      const server = mtPelerin(sales(200, DAY));
      await read(server);
      await wait(5 * DAYS);
      server.orders.push(...Array.from({ length: 200 }, (_, index) => sale(-index * 2_100 - 60)));
      server.calls.length = 0;
      const year = failing ? read(server) : null;
      year?.catch(() => undefined);
      const latest = await read(server, { enough: (orders) => orders.length >= 21 });
      expect(ids(latest.orders).slice(0, 21)).toEqual(newestFirst(server.orders).slice(0, 21));
      if (year) {
        server.failures.push(new MtPelerinError("server", 500), new MtPelerinError("server", 500));
        await expect(year).rejects.toMatchObject({ code: "server" });
      }
      return server;
    }
    const more = (server: Server, count: number) =>
      read(server, { enough: (orders) => orders.length >= count, maxAgeMs: Infinity });

    it("reads the next ones where the last reading stopped, none missing", async () => {
      const server = await away(false);
      for (const count of [41, 61, 81, 301]) {
        const { orders } = await more(server, count);
        expect(ids(orders).slice(0, count)).toEqual(newestFirst(server.orders).slice(0, count));
      }
    });

    it("fails rather than skip those not read, then reads them", async () => {
      const server = await away(true);
      server.failures.push(new MtPelerinError("server", 500), new MtPelerinError("server", 500));
      await expect(more(server, 100)).rejects.toMatchObject({ code: "server" });
      const { orders } = await more(server, 100);
      expect(ids(orders).slice(0, 100)).toEqual(newestFirst(server.orders).slice(0, 100));
    });
  });

  it("gives those who ask at once after a cut the same new reading", async () => {
    const server = await away();
    await cut(server, 40);
    await wait(HOUR * 1000);
    const made = sale(Math.ceil((NOW - Date.now()) / 1000) + 60);
    server.orders.push(made);
    const hour = { fromMs: Date.now() - HOUR * 1000 };
    for (const { orders } of await Promise.all([read(server, hour), read(server, hour)])) {
      expect(orders[0]).toEqual(made);
    }
    expect(server.calls.length).toBeLessThan(10);
  });

  it("reads again an order that was awaited, however long ago", async () => {
    // A bank transfer awaited, paid once read, its week then over.
    const transfer = sale(5 * DAY, {
      type: "buy",
      status: "pending",
      network: "sepa",
      transactionStatus: null,
      paymentHash: null
    });
    const server = mtPelerin([...sales(30, DAY), transfer]);
    await read(server);
    server.orders[server.orders.indexOf(transfer)] = { ...transfer, transactionStatus: "finished" };
    await wait(8 * DAYS);
    const { orders } = await read(server);
    expect(orders.find(({ id }) => id === transfer.id)?.transactionStatus).toBe("finished");
  });
});

describe("the deferred sales Mt Pelerin has not wired yet", () => {
  const deferred = (ago: number) =>
    sale(ago, { type: "spot", status: "validated", transactionStatus: null });

  /** 1 500 sales since February, `waiting` among them, all read, then the app a day later. */
  async function merchant(waiting: MtpOrder[], where: string) {
    const server = mtPelerin([...sales(1_500, 4 * HOUR), ...waiting]);
    await read(server);
    if (where === "after a restart") restart();
    await wait(DAY * 1000);
    server.orders.push(sale(-DAY + 60));
    server.calls.length = 0;
    return server;
  }

  it.each(["in memory", "after a restart"])(
    "are read again alone, never all that was sold since, %s",
    async (where) => {
      const [first, wired, gone] = [270, 180, 90].map((days) => deferred(days * DAY + 60));
      const server = await merchant([first!, wired!, gone!], where);
      server.orders[server.orders.indexOf(wired!)] = { ...wired!, status: "finished" };
      server.orders.splice(server.orders.indexOf(gone!), 1);
      const { orders, complete } = await read(server);
      expect(complete).toBe(true);
      expect(ids(orders)).toEqual(newestFirst(server.orders));
      expect(orders.find(({ id }) => id === wired!.id)?.status).toBe("finished");
      // The last day, then each of them.
      expect(server.calls.map(({ orderId }) => orderId)).toEqual([
        undefined,
        gone!.id,
        wired!.id,
        first!.id
      ]);
      // Wired or gone, they are no longer asked for, the app opened again included.
      restart();
      server.calls.length = 0;
      await read(server);
      expect(server.calls.map(({ orderId }) => orderId)).toEqual([undefined, first!.id]);
    }
  );

  it("are read together when it takes fewer pages", async () => {
    const close = Array.from({ length: 12 }, (_, index) => deferred(100 * DAY + index * HOUR + 60));
    const server = await merchant(close, "in memory");
    const { orders } = await read(server);
    expect(ids(orders)).toEqual(newestFirst(server.orders));
    expect(server.calls.length).toBeLessThan(5);
  });

  it("never ask for more than reading all since the first, were every sale one of them", async () => {
    const server = mtPelerin(Array.from({ length: 1_000 }, (_, i) => deferred(DAY + i * 6 * HOUR)));
    await read(server);
    await wait(DAY * 1000);
    server.calls.length = 0;
    const told: OrdersProgress[] = [];
    subscribeOrdersProgress(PERSON, () => {
      const progress = ordersProgress(PERSON);
      if (progress) told.push(progress);
    });
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 1_000 } });
    // 50 pages, and the days read twice at the edges.
    expect(server.calls.length).toBeLessThan(75);
    // Long, it is told as such.
    const shares = told.map(({ share }) => share);
    expect(shares.length).toBeGreaterThan(30);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares.at(-1)).toBeLessThan(1);
  });

  it("answer nothing before they are read again, and go on after a cut", async () => {
    const waiting = [270, 180, 90].map((days) => deferred(days * DAY + 60));
    const server = await merchant(waiting, "after a restart");
    server.failures.push(null, null, new MtPelerinError("server", 500));
    server.failures.push(new MtPelerinError("server", 500));
    await expect(read(server)).rejects.toMatchObject({ code: "server" });
    server.orders[server.orders.indexOf(waiting[1]!)] = { ...waiting[1]!, status: "finished" };
    server.calls.length = 0;
    const { orders } = await read(server);
    expect(orders.find(({ id }) => id === waiting[1]!.id)?.status).toBe("finished");
    // The one read just before the cut is not read again.
    expect(server.calls.map(({ orderId }) => orderId)).toEqual([waiting[1]!.id, waiting[0]!.id]);
  });

  it("are waited for only once the latest sales asked for reach them", async () => {
    const server = await merchant([deferred(270 * DAY + 60)], "after a restart");
    const latest = (count: number) =>
      read(server, { enough: (orders) => orders.length >= count, maxAgeMs: Infinity });
    const { orders } = await latest(21);
    expect(ids(orders).slice(0, 21)).toEqual(newestFirst(server.orders).slice(0, 21));
    expect(server.calls).toHaveLength(1);
    expect(ids((await latest(9_999)).orders)).toEqual(newestFirst(server.orders));
    expect(server.calls).toHaveLength(2);
  });
});

describe("the device's copy", () => {
  it("answers the next opening with one call, every field as it was", async () => {
    const odd = sale(40 * DAY, {
      sourceAmount: { units: 491638795986n, scale: 8 },
      sourceWithFees: { units: 120n, scale: 2 },
      oid: "sattle-split-1:1763168400"
    });
    const bare = sale(41 * DAY, {
      status: "cancelled",
      rate: null,
      network: null,
      beneficiaryId: null,
      expiresAt: null,
      transactionStatus: null,
      paymentHash: null
    });
    const server = mtPelerin([...sales(300, DAY / 2), odd, bare]);
    const before = await read(server);
    restart();
    await wait(DAY * 1000);
    server.calls.length = 0;
    await expect(read(server)).resolves.toEqual(before);
    expect(server.calls).toHaveLength(1);
  });

  it("goes on with a reading the app's closing cut", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    const cut = read(server);
    cut.catch(() => undefined);
    await wait(20_000);
    restart();
    await settle(cut);
    const record = await storedRecord();
    if (record === null || typeof record === "string") throw new Error("Nothing kept");
    expect(record.orders.length).toBeGreaterThan(100);
    server.calls.length = 0;
    const { orders } = await read(server);
    expect(ids(orders)).toEqual(newestFirst(server.orders));
    const until = new Date((record.periods[0]!.from + 2 * DAY) * 1000).toISOString().slice(0, 10);
    expect(server.calls.slice(1).every(({ toDate }) => toDate <= until)).toBe(true);
  });

  it("holds the orders not settled too, up to an hour before they were read", async () => {
    const open = sale(20 * DAY, { status: "validated", transactionStatus: "pending" });
    const server = mtPelerin([...sales(40, DAY), open]);
    await read(server);
    const record = await storedRecord();
    expect(record).toMatchObject({
      personId: PERSON,
      periods: [{ from: YEAR / 1000, until: NOW / 1000 - HOUR }],
      orders: { length: 41 }
    });
  });

  it("keeps the year when a later opening asks for its last days only", async () => {
    const server = mtPelerin(sales(300, DAY));
    await read(server);
    restart();
    await wait(DAY * 1000);
    await read(server, { fromMs: Date.now() - 7 * DAY * 1000 });
    restart();
    server.calls.length = 0;
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 300 } });
    expect(server.calls).toHaveLength(1);
  });

  it("is written again once it holds more, not at each reading", async () => {
    const server = mtPelerin(sales(5, DAY));
    await read(server);
    const write = jest.spyOn(File.prototype, "writeSync");
    await wait(ORDERS_REUSE_MS + 1);
    await read(server);
    expect(write).not.toHaveBeenCalled();
    server.orders.push(sale(0));
    await wait(2 * HOUR * 1000);
    await read(server);
    expect(write).toHaveBeenCalledTimes(1);
    expect(await storedRecord()).toHaveProperty("orders.length", 6);
  });

  it.each([
    ["another profile's", (text: string) => text.replace(PERSON, "person-2"), false],
    ["another Mt Pelerin's", (text: string) => text.replace("production", "test"), false],
    ["cut", (text: string) => text.slice(0, -5), true],
    ["of a damaged amount", (text: string) => text.replace('"8.32"', '"8,32"'), true],
    ["of a damaged reference", (text: string) => text.replace("split-1:", "split-1: "), true],
    [
      "of a period that ends before",
      (text: string) => text.replace(/("periods":\[\[)/, "$19"),
      true
    ],
    [
      "of an order in no period",
      (text: string) => text.replace(/("periods":\[\[1)7/, "$179"),
      true
    ],
    ["of a period not over", (text: string) => text.replace(/("periods":\[\[\d+,)1/, "$19"), true]
  ])("is ignored whole when it is %s", async (_, change, damaged) => {
    const server = mtPelerin([
      ...sales(5, DAY),
      sale(9 * DAY, { oid: "sattle-split-1:1763168400" })
    ]);
    await read(server);
    const text = await stored().text();
    expect(change(text)).not.toBe(text);
    stored().writeSync(change(text));
    restart();
    server.calls.length = 0;
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 6 } });
    // The year again, then written in its place.
    expect(server.calls[0]!.fromDate).toBe("2025-12-31");
    expect(await stored().text()).toBe(text);
    const failed = "Reading the Mt Pelerin orders kept on this device failed";
    expect(readLog().entries.some(({ event }) => event === failed)).toBe(damaged);
  });

  it("is never written over when a newer app wrote it", async () => {
    const newer = JSON.stringify({ version: 2 });
    new Directory(Paths.document, MTP_ORDERS_DIR_NAME).create({
      intermediates: true,
      idempotent: true
    });
    stored().writeSync(newer);
    const server = mtPelerin(sales(5, DAY));
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 5 } });
    expect(await stored().text()).toBe(newer);
  });

  it("is none when it cannot be written: the orders are read all the same", async () => {
    jest.spyOn(File.prototype, "writeSync").mockImplementation(() => {
      throw new Error("No space left on device");
    });
    const server = mtPelerin(sales(5, DAY));
    await expect(read(server)).resolves.toMatchObject({ orders: { length: 5 } });
    expect(stored().exists).toBe(false);
  });

  it("is gone with the device's data, a reading under way writing nothing after", async () => {
    const server = mtPelerin(sales(3_000, 9_000));
    const reading = read(server);
    reading.catch(() => undefined);
    await wait(20_000);
    expect(stored().exists).toBe(true);
    const wiping = wipeDevice();
    await settle(wiping);
    await wiping;
    await wait(60_000);
    expect(new Directory(Paths.document, MTP_ORDERS_DIR_NAME).exists).toBe(false);
  });

  it("keeps the name and the format installed apps wrote it with", () => {
    expect(MTP_ORDERS_DIR_NAME).toBe("mtpelerin-orders");
    const text =
      '{"version":1,"environment":"production","personId":"person-1",' +
      '"periods":[[1767225600,1769904000],[1794600000,1794740400]],"orders":[["order-a","sa","fixing","finished","sat","10000","CHF",' +
      '"8.32","10131.5","0.00084318","lightning_mainnet","bank-1",1794650400,1794654000,' +
      `"finished","sattle-split-1:1763168400","${"ab".repeat(32)}"]]}`;
    const record = parseMtpOrders(text, NOW / 1000);
    if (record === null || typeof record === "string") throw new Error(`Not read: ${record}`);
    expect(record.orders[0]).toMatchObject({
      id: "order-a",
      destAmount: { units: 832n, scale: 2 },
      createdAt: 1_794_650_400,
      transactionStatus: "finished"
    });
    expect(serializeMtpOrders(record)).toBe(text);
  });

  it("reads nothing from none", () => {
    expect(parseMtpOrders(null, NOW / 1000)).toBeNull();
    const record = {
      environment: "production" as const,
      personId: PERSON,
      periods: [{ from: YEAR / 1000, until: NOW / 1000 }],
      orders: []
    };
    expect(parseMtpOrders(serializeMtpOrders(record), NOW / 1000)).toEqual(record);
  });
});
