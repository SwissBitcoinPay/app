import { ORDERS_STORE_MAX_WEB } from "@/config/mtpelerin";
import { wipeDevice } from "@/features/settings/device-wipe.web";
import type { MtpOrdersQuery } from "@/lib/mtpelerin/api";
import { dropOrdersBooks, readOrders } from "@/lib/mtpelerin/orders-book";
import { mtpOrdersPace } from "@/lib/mtpelerin/orders-pace";
import { parseMtpOrders } from "@/lib/mtpelerin/orders-store-format";
import type { MtpOrder } from "@/lib/mtpelerin/types";

/*
 * The Mt Pelerin orders the web app keeps in this browser (orders-store.web.ts): the newest only, a
 * site's storage being small, and none once logged out. The rest: mtpelerin-orders-book.test.ts.
 */

jest.mock("@/lib/mtpelerin/orders-store", () =>
  jest.requireActual("@/lib/mtpelerin/orders-store.web")
);
jest.mock("@/config/mtpelerin", () => ({
  ...jest.requireActual("@/config/mtpelerin"),
  ORDERS_STORE_MAX_WEB: 30
}));

const NOW = Date.UTC(2026, 10, 15, 12);
const YEAR = Date.UTC(2026, 0, 1);
const DAY = 24 * 3600;

const entries = new Map<string, string>();
const storage = {
  getItem: (key: string) => entries.get(key) ?? null,
  setItem: (key: string, value: string) => void entries.set(key, value),
  removeItem: (key: string) => void entries.delete(key),
  clear: () => entries.clear()
};

/** A sale wired `days` days before NOW. */
const sale = (days: number): MtpOrder => ({
  id: `order-${days}`,
  shortId: `s${days}`,
  type: "fixing",
  status: "finished",
  sourceCurrency: "sat",
  sourceAmount: { units: 10_000n, scale: 0 },
  destCurrency: "CHF",
  destAmount: { units: 832n, scale: 2 },
  sourceWithFees: null,
  rate: null,
  network: null,
  beneficiaryId: null,
  createdAt: NOW / 1000 - days * DAY,
  expiresAt: null,
  transactionStatus: "finished",
  oid: null,
  paymentHash: null
});

const orders = Array.from({ length: 50 }, (_, index) => sale(index + 1));
const calls: MtpOrdersQuery[] = [];

const read = async () => {
  const reading = readOrders("person-1", {
    fromMs: YEAR,
    now: () => Date.now(),
    list: async (query) => {
      calls.push(query);
      const [from, to] = [query.fromDate, query.toDate].map((day) => Date.parse(day) / 1000);
      const listed = orders.filter(({ createdAt }) => createdAt >= from! && createdAt < to!);
      return { orders: listed.slice(query.skip, query.skip + 20) };
    }
  });
  await jest.advanceTimersByTimeAsync(5_000);
  return reading;
};

beforeAll(() =>
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true })
);
afterAll(() => Reflect.deleteProperty(globalThis, "localStorage"));

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  // Its clock is the fake one.
  mtpOrdersPace.reset();
  entries.clear();
  calls.length = 0;
});

afterEach(() => {
  dropOrdersBooks();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("keeps the newest orders only, and reads the older ones again at each opening", async () => {
  expect((await read()).orders).toHaveLength(50);
  const record = parseMtpOrders(entries.get("mtpelerin-orders")!, NOW / 1000 + 60);
  expect(record).toMatchObject({ orders: { length: ORDERS_STORE_MAX_WEB } });
  // From just after the newest one left out: the period kept is held whole.
  expect(record).toHaveProperty("periods.0.from", orders[ORDERS_STORE_MAX_WEB]!.createdAt + 1);

  dropOrdersBooks();
  calls.length = 0;
  expect((await read()).orders).toEqual(orders);
  // The last hour, then what is older than those kept.
  expect(calls.map(({ skip }) => skip)).toEqual([0, 0, 20]);
  expect(calls[1]!.toDate < "2026-10-20").toBe(true);
});

it("reads all the same in a browser without room left, nothing kept", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(storage, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  expect((await read()).orders).toHaveLength(50);
  expect(entries.size).toBe(0);
});

it("keeps none once logged out of the device", async () => {
  await read();
  expect(entries.has("mtpelerin-orders")).toBe(true);
  await wipeDevice();
  expect(entries.has("mtpelerin-orders")).toBe(false);
});
