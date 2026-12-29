import { act, renderHook, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { useRate } from "@/features/terminal/useRate";
import { observeInvoiceDate } from "@/lib/clock";
import { readLog } from "@/lib/log/log";
import {
  RATE_RETRY_INTERVAL_SEC,
  RATE_RETRY_SOON_SEC,
  type RateSnapshot
} from "@/lib/rates/snapshot";
import { HOUR_SECONDS, pointEnd } from "@/lib/rates/sources";

/** 2026-10-03 16:00:00 UTC, and 16:10, in the period of its point (16:05 to 17:05). */
const H = 1_791_043_200;
const T0 = H + 600;
/** The feed's freshness tick (src/lib/rates/feed.ts). */
const TICK_MS = 30_000;

const point = (hour: number, rate: number, currency = "CHF"): RateSnapshot => ({
  hour,
  currency,
  source: "coingecko",
  rate
});

const mockUpdate = jest.fn<Promise<RateSnapshot | null>, []>();
/** The stores made, by currency. */
const mockStoreOf = jest.fn<void, [string]>();
jest.mock("@/lib/rates/snapshot", () => ({
  ...jest.requireActual("@/lib/rates/snapshot"),
  createRateStore: (currency: string) => {
    mockStoreOf(currency);
    return { update: mockUpdate };
  }
}));

/** The failures of a rate in the journal. */
const failures = () => readLog().entries.filter(({ event }) => event.startsWith("Rate of"));

describe("useRate", () => {
  beforeEach(() => {
    jest.useFakeTimers({ now: T0 * 1000 });
    mockUpdate.mockReset();
    mockStoreOf.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("never gives the point of an ended period to fix an amount, even before the screen shows it", async () => {
    mockUpdate.mockResolvedValueOnce(point(H, 50000)).mockResolvedValue(null);
    const { result } = await renderHook(() => useRate("CHF"));
    await waitFor(() => expect(result.current.rate).toBe(50000));
    expect(result.current.hour).toBe(H);
    expect(result.current.current()).toBe(50000);

    // 17:05, before the freshness tick re-renders: the last render still shows the rate.
    jest.setSystemTime(pointEnd(H) * 1000);
    expect(result.current.rate).toBe(50000);
    let fixedWith: number | undefined = 0;
    await act(async () => {
      fixedWith = result.current.current();
    });
    expect(fixedWith).toBeUndefined();
    // And the screen shows it at once.
    expect(result.current.rate).toBeUndefined();
    expect(result.current.hour).toBeUndefined();
  });

  it("reads the next point at HH:05, then every 15 s until it is published", async () => {
    mockUpdate
      .mockResolvedValueOnce(point(H, 50000))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(point(H + HOUR_SECONDS, 51000));
    const { result } = await renderHook(() => useRate("CHF"));
    await waitFor(() => expect(result.current.rate).toBe(50000));
    expect(mockUpdate).toHaveBeenCalledTimes(1);

    // Nothing more during its period, nor at 17:00.
    await act(async () => {
      jest.advanceTimersByTime((pointEnd(H) - T0 - 1) * 1000);
    });
    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(result.current.rate).toBe(50000);

    // At 17:05: the point of 17:00 is late, an outage.
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(result.current.rate).toBeUndefined());

    // 15 s later: there.
    await act(async () => {
      jest.advanceTimersByTime(RATE_RETRY_SOON_SEC * 1000);
    });
    expect(mockUpdate).toHaveBeenCalledTimes(3);
    await waitFor(() => expect(result.current.rate).toBe(51000));
    expect(result.current.hour).toBe(H + HOUR_SECONDS);
  });

  it("asks again every minute while the source fails", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    mockUpdate.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(point(H, 50000));
    const { result } = await renderHook(() => useRate("CHF"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.rate).toBeUndefined();
    await act(async () => {
      jest.advanceTimersByTime(RATE_RETRY_INTERVAL_SEC * 1000);
    });
    await waitFor(() => expect(result.current.rate).toBe(50000));
  });

  it("is loading again for another currency, never priced with the point of the former", async () => {
    let answerEur: (snapshot: RateSnapshot) => void = () => undefined;
    mockUpdate.mockResolvedValueOnce(point(H, 50000)).mockReturnValueOnce(
      new Promise<RateSnapshot>((resolve) => {
        answerEur = resolve;
      })
    );
    const { result, rerender } = await renderHook(
      ({ currency }: { currency: string }) => useRate(currency),
      { initialProps: { currency: "CHF" } }
    );
    await waitFor(() => expect(result.current.rate).toBe(50000));
    expect(result.current.loading).toBe(false);

    // "Settings": the point of sale's currency changes, its provider stays mounted.
    await rerender({ currency: "EUR" });
    // Its first read has not answered: not an outage yet, and no amount can be fixed.
    expect(result.current.loading).toBe(true);
    expect(result.current.rate).toBeUndefined();
    expect(result.current.current()).toBeUndefined();

    await act(async () => answerEur(point(H, 46000, "EUR")));
    await waitFor(() => expect(result.current.rate).toBe(46000));
    expect(result.current.loading).toBe(false);
    expect(result.current.hour).toBe(H);
  });

  it("gives the price of 1 BTC in sats at once, without the network (a sale in sats or BTC)", async () => {
    const { createRateStore } =
      jest.requireActual<typeof import("@/lib/rates/snapshot")>("@/lib/rates/snapshot");
    const store = createRateStore("SAT");
    mockUpdate.mockImplementation(() => store.update());
    const fetchMock = jest.mocked(globalThis.fetch);
    fetchMock.mockClear();
    const { result } = await renderHook(() => useRate("SAT"));
    await waitFor(() => expect(result.current.rate).toBe(100_000_000));
    expect(result.current.hour).toBe(H);
    expect(result.current.loading).toBe(false);
    expect(result.current.current()).toBe(100_000_000);
    // The next period's at HH:05, still without the network.
    await act(async () => {
      jest.advanceTimersByTime((pointEnd(H) - T0) * 1000);
    });
    await waitFor(() => expect(result.current.hour).toBe(H + HOUR_SECONDS));
    expect(result.current.rate).toBe(100_000_000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe("following the app's state", () => {
    const listeners = new Set<(state: AppStateStatus) => void>();
    let addEventListener: jest.SpyInstance;
    const move = async (state: AppStateStatus) => {
      await act(async () => {
        jest.replaceProperty(AppState, "currentState", state);
        for (const listener of [...listeners]) listener(state);
      });
    };
    const comeBack = () => move("active");
    const advance = async (ms: number) => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
      });
    };

    beforeEach(() => {
      listeners.clear();
      jest.replaceProperty(AppState, "currentState", "active");
      jest.spyOn(console, "warn").mockImplementation(() => undefined);
      addEventListener = jest
        .spyOn(AppState, "addEventListener")
        .mockImplementation((type, listener) => {
          if (type !== "change") return { remove: () => undefined };
          const changed = listener as (state: AppStateStatus) => void;
          listeners.add(changed);
          return { remove: () => listeners.delete(changed) };
        });
    });

    afterEach(() => {
      addEventListener.mockRestore();
    });

    // An Android device's timers stop while it sleeps, its clock does not: jest.setSystemTime moves
    // the clock on and leaves the timers as far from firing as they were.
    it("reads the point of the new period at once when the app comes back to the front", async () => {
      mockUpdate
        .mockResolvedValueOnce(point(H, 50000))
        .mockResolvedValueOnce(point(H + HOUR_SECONDS, 51000))
        .mockResolvedValue(null);
      const { result } = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(result.current.rate).toBe(50000));

      // Asleep past 17:05: its read at 17:05 has not run.
      const wokenAt = pointEnd(H) + 60;
      jest.setSystemTime(wokenAt * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      await comeBack();
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.rate).toBe(51000));
      expect(result.current.hour).toBe(H + HOUR_SECONDS);
      expect(result.current.current()).toBe(51000);

      // The read of the former period is gone: the next one at the end of the new period only.
      await advance((pointEnd(H + HOUR_SECONDS) - wokenAt - 1) * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      await advance(1000);
      expect(mockUpdate).toHaveBeenCalledTimes(3);
    });

    it("keeps the rate when the app comes back to the front during its period, read again at its end only", async () => {
      // The store gives the point it holds back, without the network, while its period lasts.
      mockUpdate.mockResolvedValue(point(H, 50000));
      const { result } = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(result.current.rate).toBe(50000));

      await comeBack();
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      expect(result.current.rate).toBe(50000);
      expect(result.current.hour).toBe(H);

      // Its read rescheduled at the end of its period, none before.
      await advance((pointEnd(H) - T0 - 1) * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      await advance(1000);
      expect(mockUpdate).toHaveBeenCalledTimes(3);
    });

    it("reads at the next freshness tick once the clock passed the scheduled read, without coming back to the front", async () => {
      mockUpdate
        .mockResolvedValueOnce(point(H, 50000))
        .mockResolvedValueOnce(point(H + HOUR_SECONDS, 51000))
        .mockResolvedValue(null);
      const { result } = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(result.current.rate).toBe(50000));

      jest.setSystemTime(pointEnd(H) * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      await advance(TICK_MS);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(result.current.rate).toBe(51000));
      expect(result.current.hour).toBe(H + HOUR_SECONDS);
    });

    it("starts no second read while one runs, and schedules a single one after it", async () => {
      let answer: (snapshot: RateSnapshot) => void = () => undefined;
      mockUpdate
        .mockReturnValueOnce(
          new Promise<RateSnapshot>((resolve) => {
            answer = resolve;
          })
        )
        .mockResolvedValue(point(H, 50000));
      const { result } = await renderHook(() => useRate("CHF"));
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      // Neither coming back to the front nor the freshness tick starts another.
      await comeBack();
      await advance(TICK_MS);
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      await act(async () => answer(point(H, 50000)));
      await waitFor(() => expect(result.current.rate).toBe(50000));
      await advance(pointEnd(H) * 1000 - Date.now() - 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      await advance(1000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
    });

    it("stops listening to the app's state with its reads", async () => {
      mockUpdate.mockResolvedValue(point(H, 50000));
      const { result, rerender, unmount } = await renderHook(
        ({ currency }: { currency: string }) => useRate(currency),
        { initialProps: { currency: "CHF" } }
      );
      await waitFor(() => expect(result.current.rate).toBe(50000));
      expect(listeners.size).toBe(1);

      // Another currency: the listener of the former one's reads is removed.
      await rerender({ currency: "EUR" });
      expect(listeners.size).toBe(1);

      await unmount();
      expect(listeners.size).toBe(0);
    });

    it("reads once for all the readers of a currency, and logs its failure once", async () => {
      mockUpdate.mockRejectedValueOnce(new Error("Offline")).mockResolvedValue(point(H, 50000));
      const { result } = await renderHook(() => [useRate("CHF"), useRate("CHF"), useRate("CHF")]);
      await waitFor(() => expect(result.current[0].loading).toBe(false));
      expect(mockStoreOf.mock.calls).toEqual([["CHF"]]);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(listeners.size).toBe(1);
      expect(failures()).toMatchObject([{ event: "Rate of CHF unavailable", level: "warning" }]);

      await advance(RATE_RETRY_INTERVAL_SEC * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      expect(result.current.map(({ rate }) => rate)).toEqual([50000, 50000, 50000]);
    });

    it("reads each currency on its own", async () => {
      mockUpdate
        .mockResolvedValueOnce(point(H, 50000))
        .mockResolvedValueOnce(point(H, 46000, "EUR"));
      const { result } = await renderHook(() => [useRate("CHF"), useRate("EUR")]);
      await waitFor(() => expect(result.current.map(({ rate }) => rate)).toEqual([50000, 46000]));
      expect(mockStoreOf.mock.calls).toEqual([["CHF"], ["EUR"]]);
    });

    it("gives a late reader the rate already read, without another read", async () => {
      mockUpdate.mockResolvedValue(point(H + HOUR_SECONDS, 51000));
      // The payer's page: its currency is known later, its last render older than the point.
      const late = await renderHook(
        ({ currency }: { currency: string | null }) => useRate(currency),
        { initialProps: { currency: null as string | null } }
      );
      expect(late.result.current.loading).toBe(true);
      jest.setSystemTime(pointEnd(H) * 1000);
      const first = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(first.result.current.rate).toBe(51000));

      await late.rerender({ currency: "CHF" });
      expect(late.result.current).toMatchObject({ rate: 51000, loading: false });
      expect(mockUpdate).toHaveBeenCalledTimes(1);

      // The first one gone, the feed goes on for the other.
      await first.unmount();
      expect(listeners.size).toBe(1);
      await advance((pointEnd(H + HOUR_SECONDS) - pointEnd(H)) * 1000);
      expect(mockUpdate).toHaveBeenCalledTimes(2);
    });

    it("reads again at once when the clock is corrected", async () => {
      mockUpdate
        .mockResolvedValueOnce(point(H, 50000))
        .mockResolvedValueOnce(point(H + HOUR_SECONDS, 51000));
      const { result } = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(result.current.rate).toBe(50000));
      await act(async () => {
        observeInvoiceDate(T0 + HOUR_SECONDS, T0 * 1000, T0 * 1000);
      });
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      expect(result.current.rate).toBe(51000);
    });

    it("reads nothing in the background, neither at first nor when due, then at once in front", async () => {
      mockUpdate
        .mockResolvedValueOnce(point(H, 50000))
        .mockResolvedValueOnce(point(H + HOUR_SECONDS, 51000));
      await move("background");
      const { result } = await renderHook(() => useRate("CHF"));
      await advance(2 * TICK_MS);
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(result.current.loading).toBe(true);
      await comeBack();
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(result.current.rate).toBe(50000);

      await move("background");
      await advance(pointEnd(H) * 1000 - Date.now() + 2 * TICK_MS);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      // The point of an ended period prices nothing meanwhile.
      expect(result.current.rate).toBeUndefined();
      await comeBack();
      expect(mockUpdate).toHaveBeenCalledTimes(2);
      expect(result.current.rate).toBe(51000);
      expect(failures()).toEqual([]);
    });

    it("still reads while the app is only inactive (a system prompt)", async () => {
      mockUpdate.mockResolvedValue(point(H, 50000));
      await move("inactive");
      const { result } = await renderHook(() => useRate("CHF"));
      await waitFor(() => expect(result.current.rate).toBe(50000));
    });

    describe("a read the background cuts short", () => {
      let fail: (error: Error) => void = () => undefined;
      let answer: (snapshot: RateSnapshot) => void = () => undefined;
      beforeEach(() => {
        mockUpdate.mockReturnValueOnce(
          new Promise<RateSnapshot>((resolve, reject) => {
            answer = resolve;
            fail = reject;
          })
        );
      });
      const cut = () => act(async () => fail(new Error("Connection lost")));

      it("is no failure: done again once in front, when it fails before", async () => {
        mockUpdate.mockResolvedValueOnce(point(H, 50000));
        const { result } = await renderHook(() => useRate("CHF"));
        await move("background");
        await cut();
        expect(mockUpdate).toHaveBeenCalledTimes(1);
        expect(result.current.loading).toBe(true);
        await comeBack();
        expect(mockUpdate).toHaveBeenCalledTimes(2);
        expect(result.current.rate).toBe(50000);
        expect(failures()).toEqual([]);
      });

      it("is no failure either when it fails after the app came back: done again at once", async () => {
        mockUpdate.mockResolvedValueOnce(point(H, 50000));
        const { result } = await renderHook(() => useRate("CHF"));
        await move("background");
        await comeBack();
        expect(mockUpdate).toHaveBeenCalledTimes(1);
        await cut();
        expect(mockUpdate).toHaveBeenCalledTimes(2);
        expect(result.current.rate).toBe(50000);
        expect(failures()).toEqual([]);
      });

      it("is logged when the read done in front fails too, then asked again a minute later", async () => {
        mockUpdate
          .mockRejectedValueOnce(new Error("Offline"))
          .mockResolvedValueOnce(point(H, 50000));
        const { result } = await renderHook(() => useRate("CHF"));
        await move("background");
        await cut();
        await comeBack();
        expect(mockUpdate).toHaveBeenCalledTimes(2);
        expect(failures()).toMatchObject([{ error: { message: "Offline" } }]);
        expect(result.current).toMatchObject({ loading: false, rate: undefined });
        await advance(RATE_RETRY_INTERVAL_SEC * 1000 - 1);
        expect(mockUpdate).toHaveBeenCalledTimes(2);
        await advance(1);
        expect(mockUpdate).toHaveBeenCalledTimes(3);
        expect(result.current.rate).toBe(50000);
      });

      it("is used when it succeeds all the same", async () => {
        const { result } = await renderHook(() => useRate("CHF"));
        await move("background");
        await act(async () => answer(point(H, 50000)));
        expect(result.current.rate).toBe(50000);
        expect(mockUpdate).toHaveBeenCalledTimes(1);
      });

      it("is ignored, never logged, once nothing shows the rate", async () => {
        const { unmount } = await renderHook(() => useRate("CHF"));
        await unmount();
        await cut();
        await advance(2 * RATE_RETRY_INTERVAL_SEC * 1000);
        expect(mockUpdate).toHaveBeenCalledTimes(1);
        expect(failures()).toEqual([]);
      });
    });
  });
});
