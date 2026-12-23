import type { AccountMtpAccess } from "@/features/sell/account-flow";
import { readCardTopUps, topUpPhone } from "@/features/card/card-topups";
import { readLog } from "@/lib/log/log";
import { createMtPelerinApi } from "@/lib/mtpelerin/api";
import { mtpOrdersPace } from "@/lib/mtpelerin/orders-pace";
import type { MtpSessionState } from "@/lib/mtpelerin/session-format";
import type { MtpSessionStore } from "@/lib/mtpelerin/session-sync";

import { scenarioServer } from "../../jest/mtpelerin-fake/scenarios";
import { FAKE_ADOPTED_PHONE, type FakeMtPelerin } from "../../jest/mtpelerin-fake/server";

/*
 * What the account's Mt Pelerin session tells of a card's top-ups from the bank (card-topups.ts),
 * against the fake Mt Pelerin of the tests: never a login, the card's own account only, a session
 * lost told as signed out, a failure never told as "none". Fictitious data only.
 */

const MERCHANT = "merchant@breez.tips";
const CARD = "card7f3a@breez.tips";
/** A session another device of the account shared: the fake adopts it as the scenario's profile. */
const SHARED_TOKEN = `fake.00000000.${"ab".repeat(24)}`;

/** The account's session, in memory (session-sync.ts's API). */
function memorySessions(refreshToken: string | null): MtpSessionStore {
  let state: MtpSessionState = { refreshToken, sessionAt: 0, paidValidations: [] };
  return {
    load: async () => state,
    keep: async (token) => {
      state = { ...state, refreshToken: token, sessionAt: Date.now() };
    },
    refused: async () => {
      state = { ...state, refreshToken: null };
      return null;
    },
    settled: async () => undefined
  };
}

/**
 * Mt Pelerin with the merchant's profile ("ready"), the card's Lightning account in it unless
 * `cardAccount` is false, `fill` seeding the rest with the card account's id; the session `token`.
 */
function setUp({
  token = SHARED_TOKEN,
  cardAccount = true,
  fill
}: {
  token?: string | null;
  cardAccount?: boolean;
  fill?: (server: FakeMtPelerin, phone: string, accountId: string) => void;
} = {}) {
  const server = scenarioServer("ready", MERCHANT);
  const seed = server.onNewPhone;
  server.onNewPhone = (phone) => {
    seed?.(phone);
    if (!cardAccount) return;
    const account = server.seedAccount(phone, {
      type: "lightning",
      bank_code: "BTC",
      bank_name: "Lightning",
      currency: "BTC",
      crypto_address: CARD,
      verification_code: "4821",
      user_is_owner: true,
      status: "active"
    });
    fill?.(server, phone, account.id as string);
  };
  const access = {
    api: createMtPelerinApi((request) => server.handle(request)),
    sessions: memorySessions(token)
  } satisfies AccountMtpAccess;
  return { server, access };
}

const readCard = async () => CARD;

beforeEach(() => {
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("readCardTopUps", () => {
  it("is signed out without a session, the card's address not even read, Mt Pelerin not asked", async () => {
    const { server, access } = setUp({ token: null });
    const readAddress = jest.fn(readCard);
    await expect(readCardTopUps(access, readAddress)).resolves.toEqual({ kind: "signedOut" });
    expect(readAddress).not.toHaveBeenCalled();
    expect(server.requests).toEqual([]);
  });

  it("reads the top-ups delivering to the card's account only, its awaited transfer first", async () => {
    const now = Date.now();
    const { access } = setUp({
      fill: (server, phone, accountId) => {
        server.seedTopUp(phone, {
          id: "delivered",
          dest_identifier: accountId,
          creation_date: new Date(now - 3 * 3600_000).toISOString()
        });
        server.seedTopUp(phone, {
          id: "paid",
          tags: ["onramp", "card"],
          current_status: "pending",
          out_status: null,
          dest_identifier: accountId,
          creation_date: new Date(now - 2 * 3600_000).toISOString()
        });
        server.seedTopUp(phone, { id: "elsewhere", dest_identifier: "another-account" });
        server.seedBuyOrder(phone, { beneficiaryId: accountId, at: now - 3600_000 });
      }
    });
    const read = await readCardTopUps(access, readCard, now);
    expect(read.kind).toBe("read");
    if (read.kind !== "read") return;
    expect(read.current.map((topUp) => [topUp.state, topUp.means])).toEqual([
      ["awaited", "transfer"],
      ["received", "card"]
    ]);
    expect(read.ended.map((topUp) => [topUp.id, topUp.state, topUp.sats])).toEqual([
      ["delivered", "delivered", 118_600n]
    ]);
  });

  it("finds a top-up behind more than a page of the profile's sales, down to the week tracked", async () => {
    const now = Date.now();
    const { server, access } = setUp({
      fill: (server, phone, accountId) => {
        server.seedTopUp(phone, {
          id: "postponed",
          current_status: "processing",
          out_status: "delayed",
          dest_identifier: accountId,
          creation_date: new Date(now - 2 * 86_400_000).toISOString()
        });
        for (let sale = 0; sale < 25; sale++) {
          server.seedTopUp(phone, {
            id: `sale${sale}`,
            tags: ["offramp"],
            dest_identifier: "a-bank-account",
            creation_date: new Date(now - (sale + 1) * 60_000).toISOString()
          });
        }
      }
    });
    const read = await readCardTopUps(access, readCard, now);
    expect(read.kind === "read" && read.current.map((topUp) => [topUp.id, topUp.state])).toEqual([
      ["postponed", "delayed"]
    ]);
    const skips = server.requests
      .filter((request) => request.path === "/transaction_groups")
      .map((request) => request.query?.["filter[skip]"]);
    expect(skips).toEqual(["0", "20"]);
  });

  it("reads every order of the week, however many, four calls a second at most", async () => {
    jest.useFakeTimers();
    try {
      mtpOrdersPace.reset();
      const now = Date.now();
      const calls: number[] = [];
      const { server, access } = setUp({
        fill: (server, phone, accountId) => {
          for (let order = 0; order < 520; order++) {
            server.seedBuyOrder(phone, { beneficiaryId: accountId, at: now - order * 60_000 });
          }
        }
      });
      const handle = server.handle.bind(server);
      server.handle = (request) => {
        if (request.path === "/orders/status") calls.push(Date.now());
        return handle(request);
      };
      const reading = readCardTopUps(access, readCard, now);
      await jest.advanceTimersByTimeAsync(10_000);
      expect((await reading).kind).toBe("read");
      // 520 orders, 20 a page, and the empty page that ends them.
      expect(calls).toHaveLength(27);
      expect(calls.slice(1).every((at, index) => at - calls[index]! >= 250)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("finds none while the card has no account at Mt Pelerin (its page makes it)", async () => {
    const { server, access } = setUp({ cardAccount: false });
    await expect(readCardTopUps(access, readCard)).resolves.toEqual({
      kind: "read",
      current: [],
      ended: []
    });
    expect(server.requests.map((request) => request.path)).not.toContain("/transaction_groups");
  });

  it("is signed out once the session is lost (logged out elsewhere)", async () => {
    const { server, access } = setUp();
    expect((await readCardTopUps(access, readCard)).kind).toBe("read");
    server.revokeSessions();
    await expect(readCardTopUps(access, readCard)).resolves.toEqual({ kind: "signedOut" });
  });

  it("rejects when Mt Pelerin fails: never told as no top-up", async () => {
    const { server, access } = setUp();
    // Asked again once (orders-pace.ts).
    server.failNext("GET /transaction_groups", 500);
    server.failNext("GET /transaction_groups", 500);
    await expect(readCardTopUps(access, readCard)).rejects.toThrow();
  });
});

describe("topUpPhone", () => {
  it("is the profile's number, with a session", async () => {
    const { access } = setUp();
    await expect(topUpPhone(access)).resolves.toBe(FAKE_ADOPTED_PHONE);
  });

  it("is none without a session: never a login", async () => {
    const signedOut = setUp({ token: null });
    await expect(topUpPhone(signedOut.access)).resolves.toBeNull();
    expect(signedOut.server.requests).toEqual([]);
  });

  it("is none when Mt Pelerin fails, said to the journal", async () => {
    const { server, access } = setUp();
    server.offline = true;
    await expect(topUpPhone(access)).resolves.toBeNull();
    expect(readLog().entries.map((entry) => entry.event)).toContain(
      "Reading the Mt Pelerin phone number for a top-up failed"
    );
  });
});
