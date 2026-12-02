/**
 * Fake of expo-camera for Jest (a native module), the web app's camera: a plain view whose barcode
 * handler tests call through `scan`, and permissions come from `permission` (granted by default).
 * Its state is the apps' camera's too (jest/camera-state.ts, jest/vision-camera.tsx).
 */
import { useEffect, useRef } from "react";
import { View, type ViewProps } from "react-native";

import { device, grant, permission, takeReader } from "./camera-state";

export { device, failRunning, permission, resetCamera, scan } from "./camera-state";

type Scanned = { data: string };

export function CameraView({
  onBarcodeScanned,
  onMountError,
  ...props
}: ViewProps & {
  onBarcodeScanned?: (result: Scanned) => void;
  onMountError?: (error: { message: string }) => void;
}) {
  useEffect(() => {
    if (device.cameraFails) onMountError?.({ message: "Camera unavailable" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The camera stops with its view: an unmounted one reads nothing (unless another took over).
  const handler = useRef(onBarcodeScanned);
  useEffect(() => {
    handler.current = onBarcodeScanned;
  });
  useEffect(() => takeReader((data) => handler.current?.({ data })), []);
  return <View {...props} />;
}

/** expo-camera's web-only `isAvailableAsync`: whether the browser lists a video input. */
CameraView.isAvailableAsync = async (): Promise<boolean> => device.listed;

export function useCameraPermissions() {
  return [
    { ...permission },
    async () => {
      grant();
      return { ...permission };
    },
    async () => ({ ...permission })
  ] as const;
}
