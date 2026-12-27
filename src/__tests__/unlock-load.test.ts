import { AppState, type AppStateStatus } from "react-native";

import * as session from "@/features/account/session";
import { UNLOCK_LOAD_MS, noteUnlockLoad } from "@/features/navigation/unlock-load";
import { safeText } from "@/lib/log/entry";
import * as log from "@/lib/log/log";
import { countWork } from "@/lib/nostr/work";
import * as stalls from "@/lib/stalls";

const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";

let account: string | null;
const accountListeners = new Set<() => void>();
const appStateListeners = new Set<(state: AppStateStatus) => void>();
let logged: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  account = WALLET;
  accountListeners.clear();
  appStateListeners.clear();
  jest.spyOn(session, "getAccountWalletId").mockImplementation(() => account);
  jest.spyOn(session, "subscribeAccount").mockImplementation((listener) => {
    accountListeners.add(listener);
    return () => accountListeners.delete(listener);
  });
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    appStateListeners.add(listener);
    return { remove: () => appStateListeners.delete(listener) } as unknown as ReturnType<
      typeof AppState.addEventListener
    >;
  });
  logged = jest.spyOn(log, "logEvent").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const texts = () => logged.mock.calls.map(([text]) => text as string);

describe("the load of an unlock", () => {
  it("goes to the journal once, with the signatures since the unlock", () => {
    countWork("checked");
    noteUnlockLoad();
    countWork("checked");
    countWork("checked");
    countWork("known");
    countWork("signed");
    jest.advanceTimersByTime(UNLOCK_LOAD_MS - 100);
    expect(texts()).toEqual([]);
    jest.advanceTimersByTime(5 * UNLOCK_LOAD_MS);
    expect(texts()).toEqual([
      "Unlock load: longest stall 0 s 0 ms, stalled 0 tenths of a second, 2 signatures checked, 1 known, 1 signed"
    ]);
    // Nothing left listening nor counting.
    expect([accountListeners.size, appStateListeners.size, jest.getTimerCount()]).toEqual([
      0, 0, 0
    ]);
  });

  it("is a text the journal takes, however long the stalls and many the signatures", () => {
    jest.spyOn(stalls, "measureStalls").mockImplementation((_, done) => {
      setTimeout(() => done({ longestMs: 1_000_000, totalMs: 1_000_000 }), UNLOCK_LOAD_MS);
      return () => undefined;
    });
    noteUnlockLoad();
    for (let count = 0; count < 1_500; count += 1) {
      countWork("checked");
      countWork("known");
      countWork("signed");
    }
    jest.advanceTimersByTime(UNLOCK_LOAD_MS);
    const [text] = texts();
    expect(text).toBe(
      "Unlock load: longest stall 999 s 999 ms, stalled 999 tenths of a second, 999 signatures checked, 999 known, 999 signed"
    );
    expect(safeText(text, "code")).toBe(text);
  });

  it("tells a longest stall of more than a minute to the millisecond", () => {
    jest.spyOn(stalls, "measureStalls").mockImplementation((_, done) => {
      setTimeout(() => done({ longestMs: 72_345.6, totalMs: 80_000 }), UNLOCK_LOAD_MS);
      return () => undefined;
    });
    noteUnlockLoad();
    jest.advanceTimersByTime(UNLOCK_LOAD_MS);
    const [text] = texts();
    expect(text).toContain("longest stall 72 s 346 ms, stalled 800 tenths of a second");
    expect(safeText(text, "code")).toBe(text);
  });

  it("is told of the last unlock only", () => {
    noteUnlockLoad();
    jest.advanceTimersByTime(UNLOCK_LOAD_MS / 2);
    noteUnlockLoad();
    jest.advanceTimersByTime(UNLOCK_LOAD_MS / 2 + 1000);
    expect(texts()).toEqual([]);
    jest.advanceTimersByTime(UNLOCK_LOAD_MS);
    expect(texts()).toHaveLength(1);
  });

  it("is dropped once the account closes, kept when it only changes", () => {
    noteUnlockLoad();
    for (const listener of [...accountListeners]) listener();
    jest.advanceTimersByTime(UNLOCK_LOAD_MS);
    expect(texts()).toHaveLength(1);

    noteUnlockLoad();
    account = null;
    for (const listener of [...accountListeners]) listener();
    jest.advanceTimersByTime(2 * UNLOCK_LOAD_MS);
    expect(texts()).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("is dropped once the app goes to the background, not under a system prompt", () => {
    noteUnlockLoad();
    for (const listener of [...appStateListeners]) listener("inactive");
    jest.advanceTimersByTime(UNLOCK_LOAD_MS);
    expect(texts()).toHaveLength(1);

    noteUnlockLoad();
    for (const listener of [...appStateListeners]) listener("background");
    jest.advanceTimersByTime(2 * UNLOCK_LOAD_MS);
    expect(texts()).toHaveLength(1);
  });
});
