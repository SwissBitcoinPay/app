/**
 * Fake of react-native-vision-camera for Jest (a native module), the apps' camera: a plain view that
 * hands each code `scan` shows it to its frame outputs as a frame (read by jest/nitro-zxing.ts), and
 * whose permission comes from `permission`. Its state is the web app's camera's too
 * (jest/camera-state.ts, jest/expo-camera.tsx).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { View, type ViewProps } from "react-native";

import { device, grant, permission, takeReader, takeRunningError } from "./camera-state";

/** A camera frame: here, the codes in view. */
export type Frame = { codes: string[]; dispose(): void };

type FrameOutput = { onFrame?: (frame: Frame) => void };

export function useFrameOutput({ onFrame }: { onFrame?: (frame: Frame) => void }): FrameOutput {
  return { onFrame };
}

export function Camera({
  outputs = [],
  isActive,
  onStarted,
  onError,
  style
}: Pick<ViewProps, "style"> & {
  device: string;
  isActive: boolean;
  outputs?: FrameOutput[];
  onStarted?: () => void;
  onError?: (error: Error) => void;
}) {
  // It fails to start, or starts; once started, its session's errors come through onError too.
  useEffect(() => {
    if (device.cameraFails) {
      onError?.(new Error("Camera unavailable"));
      return;
    }
    onStarted?.();
    return takeRunningError((error) => onError?.(error));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The camera stops with its view: an unmounted one reads nothing (unless another took over).
  const latest = useRef({ outputs, isActive });
  useEffect(() => {
    latest.current = { outputs, isActive };
  });
  useEffect(
    () =>
      takeReader((data) => {
        const { outputs: current, isActive: running } = latest.current;
        if (!running) return;
        for (const output of current) output.onFrame?.({ codes: [data], dispose() {} });
        // The frame worklet hands its code over with scheduleOnRN, which the worklets mock runs
        // with queueMicrotask: Jest's fake clock (expo-router's renderRouter turns it on) holds that
        // job until its ticks run, as a real one runs right after the frame.
        if (fakeClock()) jest.runAllTicks();
      }),
    []
  );
  return <View style={style} />;
}

/** Whether Jest's fake clock runs the timers, queueMicrotask among them (it marks those it fakes). */
function fakeClock(): boolean {
  return (setTimeout as unknown as { clock?: unknown }).clock !== undefined;
}

type PermissionStatus = "not-determined" | "authorized" | "denied" | "restricted";

function statusOf(): PermissionStatus {
  if (permission.granted) return "authorized";
  return permission.canAskAgain ? "not-determined" : "denied";
}

export function useCameraPermission() {
  const [status, setStatus] = useState<PermissionStatus>(statusOf);
  const requestPermission = useCallback(async () => {
    grant();
    setStatus(statusOf());
    return true;
  }, []);
  return {
    status,
    requestPermission,
    hasPermission: status === "authorized",
    canRequestPermission: status === "not-determined"
  };
}
