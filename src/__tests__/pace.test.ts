import { reportActivity } from "@/lib/activity";
import {
  MAX_HOLD_MS,
  PacedLoopStopped,
  SLICE_MS,
  TOUCH_HOLD_MS,
  eachAnswer,
  pacedEach,
  readAll,
  readPaced,
  resetPace,
  unlessStopped,
  type Reader
} from "@/lib/pace";

/** Half a slice of work, on the fake clock. */
const HALF = SLICE_MS / 2;
let clock: number;

beforeEach(() => {
  jest.useFakeTimers();
  clock = 0;
  const now = performance.now.bind(performance);
  jest.spyOn(performance, "now").mockImplementation(() => now() + clock);
  resetPace();
});

afterEach(() => {
  resetPace();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const work = (ms: number) => {
  clock += ms;
};
/** Lets the promises settle, no timer fired. */
const settle = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};
/** The next macrotask. */
const macrotask = async () => {
  jest.advanceTimersToNextTimer();
  await settle();
};

describe("pacedEach", () => {
  it("takes a short list at once, setting no timer", async () => {
    const taken: number[] = [];
    await pacedEach([1, 2, 3], (item) => taken.push(item));
    expect(taken).toEqual([1, 2, 3]);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("cuts a long list in slices, in its order", async () => {
    const taken: number[] = [];
    const loop = pacedEach([1, 2, 3, 4, 5], (item) => {
      work(HALF);
      taken.push(item);
    });
    await settle();
    expect(taken).toEqual([1, 2]);
    while (taken.length < 5) {
      const before = taken.length;
      await macrotask();
      expect(taken.length - before).toBeLessThanOrEqual(2);
    }
    await loop;
    expect(taken).toEqual([1, 2, 3, 4, 5]);
  });

  it("resumes one loop per macrotask, each in its turn, a slice shared by all of them", async () => {
    const taken: string[] = [];
    const run = (name: string) =>
      pacedEach([1, 2, 3], (item) => {
        work(SLICE_MS);
        taken.push(`${name}${item}`);
      });
    const loops = Promise.all([run("a"), run("b"), run("c")]);
    await settle();
    // The first loop used the slice up, and waits already when the others arrive.
    expect(taken).toEqual(["a1"]);
    while (taken.length < 9) {
      const before = taken.length;
      await macrotask();
      expect(taken.length - before).toBeLessThanOrEqual(1);
    }
    await loops;
    expect(taken).toEqual(["a1", "a2", "b1", "c1", "a3", "b2", "c2", "b3", "c3"]);
  });

  it("starts a new slice with the next macrotask", async () => {
    await pacedEach([1], () => work(SLICE_MS));
    jest.advanceTimersByTime(1);
    const taken: number[] = [];
    await pacedEach([1], (item) => taken.push(item));
    expect(taken).toEqual([1]);
  });

  it("waits after a touch, then goes on", async () => {
    const taken: number[] = [];
    const loop = pacedEach([1, 2], (item) => {
      work(SLICE_MS);
      taken.push(item);
    });
    reportActivity();
    await jest.advanceTimersByTimeAsync(TOUCH_HOLD_MS - 50);
    expect(taken).toEqual([1]);
    await jest.advanceTimersByTimeAsync(100);
    await loop;
    expect(taken).toEqual([1, 2]);
  });

  it("goes on all the same while the user keeps touching", async () => {
    const taken: number[] = [];
    const loop = pacedEach([1, 2], (item) => {
      work(SLICE_MS);
      taken.push(item);
    });
    for (let ms = 0; ms < MAX_HOLD_MS - 100; ms += 50) {
      reportActivity();
      await jest.advanceTimersByTimeAsync(50);
    }
    expect(taken).toEqual([1]);
    for (let ms = 0; ms < 200; ms += 50) {
      reportActivity();
      await jest.advanceTimersByTimeAsync(50);
    }
    await loop;
    expect(taken).toEqual([1, 2]);
  });

  it("stops once what it reads is no longer valid, and before its first item", async () => {
    let alive = true;
    const taken: number[] = [];
    const visit = (item: number) => {
      work(SLICE_MS);
      taken.push(item);
    };
    const loop = pacedEach([1, 2, 3], visit, () => alive);
    const stopped = expect(loop).rejects.toBeInstanceOf(PacedLoopStopped);
    alive = false;
    await macrotask();
    await macrotask();
    await stopped;
    await expect(pacedEach([1], visit, () => alive)).rejects.toBeInstanceOf(PacedLoopStopped);
    expect(taken).toEqual([1]);
  });

  it("lets the other loops go on when one fails", async () => {
    const failing = pacedEach([1, 2], (item) => {
      work(SLICE_MS);
      if (item === 2) throw new Error("unreadable");
    });
    const failed = expect(failing).rejects.toThrow("unreadable");
    const taken: number[] = [];
    const other = pacedEach([1, 2], (item) => taken.push(item));
    await jest.advanceTimersByTimeAsync(10);
    await failed;
    await other;
    expect(taken).toEqual([1, 2]);
  });
});

describe("a Reader", () => {
  const sum = (items: Iterable<number>): Reader<number, number> => {
    let total = 0;
    return {
      items,
      take: (item) => {
        work(SLICE_MS);
        total += item;
      },
      result: () => total
    };
  };

  it("gives the same result at once and in slices", async () => {
    expect(readAll(sum([1, 2, 3]))).toBe(6);
    const paced = readPaced(sum([1, 2, 3]));
    await jest.advanceTimersByTimeAsync(10);
    await expect(paced).resolves.toBe(6);
  });

  it("gives `unread` when stopped, never part of a result, and lets another error through", async () => {
    let alive = true;
    const read = unlessStopped(() => readPaced(sum([1, 2, 3]), () => alive), null);
    alive = false;
    await jest.advanceTimersByTimeAsync(10);
    await expect(read).resolves.toBeNull();
    await expect(unlessStopped(() => Promise.reject(new Error("another")), null)).rejects.toThrow(
      "another"
    );
  });

  it("takes each relay's answers with their relay", () => {
    const answers = new Map([
      ["wss://a", [1, 2]],
      ["wss://b", []],
      ["wss://c", [3]]
    ]);
    expect([...eachAnswer(answers)]).toEqual([
      ["wss://a", 1],
      ["wss://a", 2],
      ["wss://c", 3]
    ]);
  });
});
