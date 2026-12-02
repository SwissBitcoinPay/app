import { act, render } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

import { CodeCamera } from "@/features/media/CodeCamera";
import { readLog } from "@/lib/log/log";

import type * as CameraFake from "../../jest/expo-camera";
import type * as ZxingFake from "../../jest/nitro-zxing";

// The apps' camera (src/features/media/CodeCamera.tsx): VisionCamera's frames read by zxing-cpp,
// both faked (jest/vision-camera.tsx, jest/nitro-zxing.ts) over the camera the tests drive through
// expo-camera's fake (jest/camera-state.ts).
const state = jest.requireMock<typeof CameraFake>("expo-camera");
const zxing = jest.requireMock<typeof ZxingFake>("react-native-nitro-zxing");

/** The app's AppState listeners: the tests say when it goes to the background and comes back. */
const appStateListeners = new Set<(state: AppStateStatus) => void>();
async function appState(next: AppStateStatus) {
  await act(async () => {
    for (const listener of [...appStateListeners]) listener(next);
  });
}

/** A frame of `codes` read by the camera on screen. */
async function frame(...codes: string[]) {
  await act(async () => {
    for (const code of codes) state.scan(code);
  });
}

beforeEach(() => {
  appStateListeners.clear();
  jest.spyOn(AppState, "addEventListener").mockImplementation((type, listener) => {
    if (type !== "change") return { remove: () => undefined };
    const changed = listener as (next: AppStateStatus) => void;
    appStateListeners.add(changed);
    return { remove: () => appStateListeners.delete(changed) };
  });
});

describe("the apps' code camera", () => {
  it("hands over the text of each code read, a frame after another", async () => {
    const onCode = jest.fn();
    await render(<CodeCamera kind="qr" onCode={onCode} />);
    await frame("lnbc1", "lnbc2");
    expect(onCode.mock.calls).toEqual([["lnbc1"], ["lnbc2"]]);
  });

  it("hands over only the first code of a frame that holds several", async () => {
    const onCode = jest.fn();
    const scanner = jest.spyOn(zxing, "useBarcodeScanner").mockImplementation(() => ({
      scanCodes: () => [{ rawValue: undefined }, { rawValue: "first" }, { rawValue: "second" }]
    }));
    try {
      await render(<CodeCamera kind="qr" onCode={onCode} />);
      await frame("any");
      expect(onCode.mock.calls).toEqual([["first"]]);
    } finally {
      scanner.mockRestore();
    }
  });

  it("reads nothing while the app is in the background, and reads again once it is back", async () => {
    const onCode = jest.fn();
    await render(<CodeCamera kind="product" onCode={onCode} />);
    await appState("background");
    await frame("7610097111072");
    expect(onCode).not.toHaveBeenCalled();
    await appState("active");
    await frame("7610097111072");
    expect(onCode.mock.calls).toEqual([["7610097111072"]]);
  });

  it("logs a frame it could not read once, and goes on reading", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const onCode = jest.fn();
    let fails = true;
    const scanner = jest.spyOn(zxing, "useBarcodeScanner").mockImplementation(() => ({
      scanCodes: (read) => {
        if (fails) throw new Error("Unsupported frame");
        return read.codes.map((rawValue) => ({ rawValue }));
      }
    }));
    try {
      await render(<CodeCamera kind="qr" onCode={onCode} />);
      await frame("a", "b");
      const told = readLog().entries.filter(
        (entry) => entry.event === "Reading a code in a camera frame failed"
      );
      expect(told).toHaveLength(1);
      fails = false;
      await frame("c");
      expect(onCode.mock.calls).toEqual([["c"]]);
    } finally {
      scanner.mockRestore();
      warn.mockRestore();
    }
  });

  // VisionCamera's onError tells its running session's errors too: a camera that started exists.
  it("logs an error of the running camera without saying it is unavailable, and reads on", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const onCode = jest.fn();
    const onUnavailable = jest.fn();
    try {
      await render(<CodeCamera kind="qr" onCode={onCode} onUnavailable={onUnavailable} />);
      await act(async () => state.failRunning());
      expect(onUnavailable).not.toHaveBeenCalled();
      const events = readLog().entries.map((entry) => entry.event);
      expect(events).toContain("The running camera failed");
      expect(events).not.toContain("Starting the camera failed");
      await frame("lnbc1");
      expect(onCode).toHaveBeenCalledWith("lnbc1");
    } finally {
      warn.mockRestore();
    }
  });

  it("says once that the camera cannot start", async () => {
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    state.device.cameraFails = true;
    const onUnavailable = jest.fn();
    try {
      await render(<CodeCamera kind="qr" onCode={jest.fn()} onUnavailable={onUnavailable} />);
      expect(onUnavailable).toHaveBeenCalledTimes(1);
      expect(readLog().entries.map((entry) => entry.event)).toContain("Starting the camera failed");
    } finally {
      warn.mockRestore();
    }
  });
});
