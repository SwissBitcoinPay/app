import { readLog, resetLog } from "@/lib/log/log";
import { ChainError, HttpStatusError } from "@/lib/onchain/esplora";
import { Pace, type PacePause, type PaceSettings } from "@/lib/onchain/pace";

/*
 * The pace of the reads of an explorer (src/lib/onchain/pace.ts): a burst, then spaced reads;
 * refused, every read waits a pause and the one refused is made again, however many times; left
 * without an answer shortly after one, the same; any other failure is tried again once. On Jest's
 * fake clock.
 */

const SETTINGS: PaceSettings = {
  burst: 3,
  spacingMs: 100,
  maxSpacingMs: 350,
  cooldownsMs: [1_000, 2_000, 4_000],
  maxRetryAfterMs: 10_000,
  silenceMs: 20_000,
  retryMs: 500
};

/** The explorer refusing a read: HTTP 429, asking to wait `retryAfterMs` (null: nothing said). */
function refusal(retryAfterMs: number | null = null, status = 429) {
  return new ChainError("network", "GET https://mempool.space/api/address/bc1q failed", {
    cause: new HttpStatusError(status, retryAfterMs)
  });
}

const offline = () =>
  new ChainError("network", "GET https://mempool.space/api/address/bc1q failed", {
    cause: new TypeError("Network request failed")
  });

/** A read answering `value`, after throwing each of `failures` in turn; when each call started. */
function reading<T>(value: T, failures: Error[] = []) {
  const starts: number[] = [];
  const read = jest.fn(async () => {
    starts.push(Date.now());
    const failure = failures.shift();
    if (failure) throw failure;
    return value;
  });
  return { read, starts };
}

let start: number;

beforeEach(() => {
  jest.useFakeTimers({ now: 1_790_000_000_000 });
  start = Date.now();
  resetLog();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** When each of `count` reads made at once went, in ms from the start. */
async function timesOf(pace: Pace, count: number): Promise<number[]> {
  const went: number[] = [];
  const all = Promise.all(
    Array.from({ length: count }, () =>
      pace.run(async () => {
        went.push(Date.now() - start);
      })
    )
  );
  await jest.advanceTimersByTimeAsync(60_000);
  await all;
  return went;
}

describe("Pace", () => {
  it("reads a burst at once, then one every spacing, and refills its reserve when quiet", async () => {
    const pace = new Pace(SETTINGS);
    expect(await timesOf(pace, 6)).toEqual([0, 0, 0, 100, 200, 300]);
    // Quiet for a while: a burst again.
    await jest.advanceTimersByTimeAsync(10_000);
    start = Date.now();
    expect(await timesOf(pace, 4)).toEqual([0, 0, 0, 100]);
  });

  it("pauses every read at a refusal, reads the refused one again after it, and spaces more", async () => {
    const pace = new Pace(SETTINGS);
    const pauses: (PacePause | null)[] = [];
    pace.subscribe((pause) => pauses.push(pause));
    const refused = reading("coins", [refusal()]);
    const result = pace.run(refused.read);
    await jest.advanceTimersByTimeAsync(0);
    // The first cooldown: 1 s, told with its start and its end.
    expect(pace.paused()).toEqual({ since: start, until: start + 1_000, reason: "refused" });
    const other = timesOf(pace, 2);
    await jest.advanceTimersByTimeAsync(5_000);
    await expect(result).resolves.toBe("coins");
    expect(refused.starts.map((at) => at - start)).toEqual([0, 1_000]);
    // The reserve emptied, the spacing doubled (200 ms): one read at the pause's end, then spaced.
    expect((await other).sort((a, b) => a - b)).toEqual([1_200, 1_400]);
    expect(pauses).toEqual([{ since: start, until: start + 1_000, reason: "refused" }, null]);
    expect(pace.paused()).toBeNull();
    // Noted in the journal, with the refusal's status.
    expect(readLog().entries).toEqual([
      expect.objectContaining({
        event: "The explorer asked to slow down",
        error: expect.objectContaining({
          kind: "ChainError",
          code: "network",
          message: null,
          cause: { kind: "HttpStatusError", code: "429", message: null, cause: null }
        })
      })
    ]);
  });

  it("waits what the explorer asked for, within bounds, and takes a 503 as a refusal too", async () => {
    // As asked; 1 s at least; maxRetryAfterMs at most.
    for (const [asked, waited] of [
      [3_000, 3_000],
      [0, 1_000],
      [60_000, 10_000]
    ] as const) {
      const pace = new Pace(SETTINGS);
      start = Date.now();
      const refused = reading("ok", [refusal(asked)]);
      const result = pace.run(refused.read);
      await jest.advanceTimersByTimeAsync(20_000);
      await expect(result).resolves.toBe("ok");
      expect(refused.starts.map((at) => at - start)).toEqual([0, waited]);
    }
    const pace = new Pace(SETTINGS);
    start = Date.now();
    const overloaded = reading("ok", [refusal(null, 503)]);
    const result = pace.run(overloaded.read);
    await jest.advanceTimersByTimeAsync(20_000);
    await expect(result).resolves.toBe("ok");
    expect(overloaded.starts.map((at) => at - start)).toEqual([0, 1_000]);
  });

  it("never fails a read for refusals: longer pauses, back to the first after an answer", async () => {
    const pace = new Pace(SETTINGS);
    const refused = reading("ok", [refusal(), refusal(), refusal(), refusal(), refusal()]);
    const result = pace.run(refused.read);
    await jest.advanceTimersByTimeAsync(60_000);
    await expect(result).resolves.toBe("ok");
    // 1 s, 2 s, 4 s, then the last one again; each time the spacing doubled (350 ms at most).
    const gaps = refused.starts.slice(1).map((at, index) => at - refused.starts[index]!);
    expect(gaps).toEqual([1_000, 2_000, 4_000, 4_000, 4_000]);

    // An answer since: the first cooldown again.
    start = Date.now();
    const again = reading("ok", [refusal()]);
    const second = pace.run(again.read);
    await jest.advanceTimersByTimeAsync(10_000);
    await expect(second).resolves.toBe("ok");
    expect(again.starts.map((at) => at - start)).toEqual([0, 1_000]);
    // The spacing stays where it went: 350 ms past the burst.
    start = Date.now();
    expect(await timesOf(pace, 5)).toEqual([0, 0, 0, 350, 700]);
  });

  it("counts the refusals of reads sent together as one pause", async () => {
    const pace = new Pace(SETTINGS);
    const reads = Array.from({ length: 3 }, () => reading("ok", [refusal()]));
    const results = Promise.all(reads.map(({ read }) => pace.run(read)));
    await jest.advanceTimersByTimeAsync(0);
    expect(pace.paused()).toEqual({ since: start, until: start + 1_000, reason: "refused" });
    await jest.advanceTimersByTimeAsync(10_000);
    await expect(results).resolves.toEqual(["ok", "ok", "ok"]);
    // One pause of the first cooldown, not three; spaced by 200 ms after it.
    expect(reads.map(({ starts }) => starts[1]! - start).sort((a, b) => a - b)).toEqual([
      1_000, 1_200, 1_400
    ]);
    expect(readLog().entries).toHaveLength(1);
  });

  it("tries a read again once after another failure, then rejects with it, without pausing", async () => {
    let pace = new Pace(SETTINGS);
    const once = reading("ok", [offline()]);
    const result = pace.run(once.read);
    await jest.advanceTimersByTimeAsync(1_000);
    await expect(result).resolves.toBe("ok");
    expect(once.starts.map((at) => at - start)).toEqual([0, 500]);

    // An explorer that never answered: no silence to wait out.
    pace = new Pace(SETTINGS);
    start = Date.now();
    const failure = offline();
    const twice = reading("ok", [failure, offline()]);
    const rejected = pace.run(twice.read).catch((error: unknown) => error);
    await jest.advanceTimersByTimeAsync(1_000);
    expect(await rejected).not.toBe(failure);
    expect(await rejected).toMatchObject({ cause: { name: "TypeError" } });
    expect(twice.read).toHaveBeenCalledTimes(2);
    expect(pace.paused()).toBeNull();
    expect(readLog().entries).toEqual([]);
  });

  describe("when the explorer stops answering", () => {
    const events = () => readLog().entries.map(({ event }) => event);
    const SILENT = "The explorer did not answer: waiting before asking again";

    /** A pace whose explorer just answered a read. */
    async function answered(): Promise<Pace> {
      const pace = new Pace(SETTINGS);
      await pace.run(async () => "ok");
      return pace;
    }

    it("waits as for a refusal after an answer, and reads again until it answers", async () => {
      const pace = await answered();
      const silent = reading("coins", [offline(), offline(), offline()]);
      const result = pace.run(silent.read);
      await jest.advanceTimersByTimeAsync(0);
      expect(pace.paused()).toEqual({ since: start, until: start + 1_000, reason: "silent" });
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toBe("coins");
      // The refusals' pauses: 1 s, 2 s, 4 s.
      expect(silent.starts.map((at) => at - start)).toEqual([0, 1_000, 3_000, 7_000]);
      expect(events()).toEqual([SILENT, SILENT, SILENT]);
      expect(readLog().entries[0]?.error).toMatchObject({ cause: { kind: "TypeError" } });
    });

    it("counts a refusal as an answer", async () => {
      const pace = new Pace(SETTINGS);
      const refused = reading("coins", [refusal(), offline(), offline()]);
      const result = pace.run(refused.read);
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(result).resolves.toBe("coins");
      expect(events()).toEqual(["The explorer asked to slow down", SILENT, SILENT]);
    });

    it("gives up once the silence lasted, the read tried again once", async () => {
      const pace = await answered();
      const read = jest.fn(async () => {
        throw offline();
      });
      const pauses: (PacePause | null)[] = [];
      pace.subscribe((pause) => pauses.push(pause));
      let rejectedAt: number | null = null;
      const rejected = pace.run(read).catch((error: unknown) => {
        rejectedAt = Date.now() - start;
        return error;
      });
      await jest.advanceTimersByTimeAsync(60_000);
      expect(await rejected).toMatchObject({ name: "ChainError", code: "network" });
      // 1, 2, 4, 4, 4, 4 s, then what is left of the 20 s; then the retry.
      const waits = pauses.flatMap((pause) => (pause ? [pause.until - pause.since] : []));
      expect(waits).toEqual([1_000, 2_000, 4_000, 4_000, 4_000, 4_000, 1_000]);
      expect(rejectedAt).toBe(SETTINGS.silenceMs + SETTINGS.retryMs);
    });

    it("counts the silences of reads sent together as one pause", async () => {
      const pace = await answered();
      await jest.advanceTimersByTimeAsync(100);
      const reads = Array.from({ length: 3 }, () => reading("ok", [offline()]));
      const results = Promise.all(reads.map(({ read }) => pace.run(read)));
      await jest.advanceTimersByTimeAsync(10_000);
      await expect(results).resolves.toEqual(["ok", "ok", "ok"]);
      expect(events()).toEqual([SILENT]);
    });

    it("waits for no silence without an answer since the time asked, nor for another failure", async () => {
      const pace = await answered();
      await jest.advanceTimersByTimeAsync(1_000);
      const since = Date.now();
      expect(pace.answeredSince(start)).toBe(true);
      expect(pace.answeredSince(since)).toBe(false);
      for (const [failure, from] of [
        [offline, since],
        [() => new ChainError("invalidResponse", "Out of shape"), 0],
        [() => refusal(null, 500), 0]
      ] as const) {
        const failing = jest.fn(async () => {
          throw failure();
        });
        const rejected = pace.run(failing, from).catch((error: unknown) => error);
        await jest.advanceTimersByTimeAsync(SETTINGS.retryMs);
        expect(await rejected).toBeInstanceOf(ChainError);
        expect(failing).toHaveBeenCalledTimes(2);
      }
      expect(pace.paused()).toBeNull();
      expect(events()).toEqual([]);
    });

    it("forgets the last answer once reset", async () => {
      const pace = await answered();
      pace.reset();
      expect(pace.answeredSince(0)).toBe(false);
      const rejected = pace.run(reading("ok", [offline(), offline()]).read).catch(() => "failed");
      await jest.advanceTimersByTimeAsync(SETTINGS.retryMs);
      await expect(rejected).resolves.toBe("failed");
      expect(events()).toEqual([]);
    });
  });

  it("starts again from the start once reset", async () => {
    const pace = new Pace(SETTINGS);
    const refused = reading("ok", [refusal(5_000)]);
    void pace.run(refused.read);
    await jest.advanceTimersByTimeAsync(0);
    expect(pace.paused()).not.toBeNull();
    pace.reset();
    expect(pace.paused()).toBeNull();
    await jest.advanceTimersByTimeAsync(10_000);
    start = Date.now();
    expect(await timesOf(pace, 4)).toEqual([0, 0, 0, 100]);
  });
});
