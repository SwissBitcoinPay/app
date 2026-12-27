import { measureStalls, type Stalls } from "@/lib/stalls";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("measureStalls", () => {
  it("tells nothing blocked when every tick is on time, once, at the end", () => {
    const done = jest.fn();
    measureStalls(1000, done);
    jest.advanceTimersByTime(900);
    expect(done).not.toHaveBeenCalled();
    jest.advanceTimersByTime(5000);
    expect(done.mock.calls).toEqual([[{ longestMs: 0, totalMs: 0 }]]);
  });

  it("tells the longest time blocked and all of them together, a small delay left out", () => {
    let late = 0;
    const real = performance.now.bind(performance);
    jest.spyOn(performance, "now").mockImplementation(() => real() + late);
    const done = jest.fn<void, [Stalls]>();
    measureStalls(2000, done);
    jest.advanceTimersByTime(100);
    late += 300;
    jest.advanceTimersByTime(100);
    late += 700;
    jest.advanceTimersByTime(100);
    // The timer's own jitter.
    late += 49;
    jest.advanceTimersByTime(2000);
    expect(done.mock.calls).toEqual([[{ longestMs: 700, totalMs: 1000 }]]);
  });

  it("stops before its end, telling nothing", () => {
    const done = jest.fn();
    const stop = measureStalls(1000, done);
    jest.advanceTimersByTime(500);
    stop();
    expect(jest.getTimerCount()).toBe(0);
    jest.advanceTimersByTime(5000);
    expect(done).not.toHaveBeenCalled();
  });
});
