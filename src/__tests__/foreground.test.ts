import { AppState, Platform, type AppStateStatus } from "react-native";

import { onLeaveFront, onReturnToFront } from "@/lib/foreground";
import { SHORT_TRIP_MS, withSystemUi } from "@/lib/system-ui";

const listeners = new Set<(state: AppStateStatus) => void>();
const go = (...states: AppStateStatus[]) => {
  for (const state of states) for (const listener of [...listeners]) listener(state);
};

let calls: string[];
let stop: (() => void)[];

beforeEach(() => {
  jest.useFakeTimers();
  jest.replaceProperty(Platform, "OS", "android");
  jest.spyOn(AppState, "addEventListener").mockImplementation((_, listener) => {
    listeners.add(listener);
    return { remove: () => listeners.delete(listener) } as unknown as ReturnType<
      typeof AppState.addEventListener
    >;
  });
  calls = [];
  // The return's listener first: the departure is told before it all the same.
  stop = [onReturnToFront(() => calls.push("return")), onLeaveFront(() => calls.push("leave"))];
});

afterEach(() => {
  for (const end of stop) end();
  expect(listeners.size).toBe(0);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** Something of the system's open over the app, until the function given is called. */
function systemUi(): () => Promise<void> {
  let end: () => void = () => undefined;
  const shown = withSystemUi(() => new Promise<void>((resolve) => (end = resolve)));
  return async () => {
    end();
    await shown;
  };
}

describe("the app's departures and returns", () => {
  it("are told from the background only, never from a system prompt over the app", () => {
    go("inactive", "active");
    expect(calls).toEqual([]);
    go("inactive", "background");
    expect(calls).toEqual(["leave"]);
    go("active");
    expect(calls).toEqual(["leave", "return"]);
    go("active");
    expect(calls).toEqual(["leave", "return"]);
  });

  it("leave out a short trip of the app's own", async () => {
    const end = systemUi();
    go("background");
    jest.advanceTimersByTime(SHORT_TRIP_MS - 1);
    go("active");
    await end();
    jest.advanceTimersByTime(2 * SHORT_TRIP_MS);
    expect(calls).toEqual([]);
  });

  it("tell a trip of the app's own that lasts, then its return", async () => {
    const end = systemUi();
    go("background");
    jest.advanceTimersByTime(SHORT_TRIP_MS);
    expect(calls).toEqual(["leave"]);
    go("active");
    expect(calls).toEqual(["leave", "return"]);
    await end();
  });

  it("tell it on the way back when the timers stood still meanwhile", async () => {
    const end = systemUi();
    go("background");
    jest.setSystemTime(Date.now() + SHORT_TRIP_MS);
    go("active");
    expect(calls).toEqual(["leave", "return"]);
    await end();
    jest.advanceTimersByTime(2 * SHORT_TRIP_MS);
    expect(calls).toEqual(["leave", "return"]);
  });

  it("take every background of iOS as a departure: its prompts leave the app in front", async () => {
    jest.replaceProperty(Platform, "OS", "ios");
    const end = systemUi();
    go("inactive", "active");
    expect(calls).toEqual([]);
    go("background", "active");
    expect(calls).toEqual(["leave", "return"]);
    await end();
  });

  it("are told no more once unsubscribed", () => {
    stop.pop()!();
    go("background", "active");
    expect(calls).toEqual(["return"]);
  });
});
