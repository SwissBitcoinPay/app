import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { useBarcodeScanner, type TargetBarcodeFormat } from "react-native-nitro-zxing";
import { Camera, useFrameOutput, type Frame } from "react-native-vision-camera";
import { scheduleOnRN } from "react-native-worklets";

import { logFailure } from "@/lib/log/log";

/**
 * What a scanner reads: QR codes (payment requests, addresses, invitations), or the barcodes of
 * packaged products (EAN-13, EAN-8, UPC-A). Same kinds on the web (CodeCamera.web.tsx).
 */
export type CodeKind = "qr" | "product";

/** zxing-cpp's formats of each kind; constant arrays, as useBarcodeScanner keeps its scanner by them. */
const FORMATS: Readonly<Record<CodeKind, TargetBarcodeFormat[]>> = {
  qr: ["qr-code"],
  product: ["ean-13", "ean-8", "upc-a"]
};

/**
 * The apps' camera, reading codes: VisionCamera's back camera over its whole box, each frame read
 * by zxing-cpp (react-native-nitro-zxing), the free decoder the web app falls back on too
 * (zxing-wasm), with no Google code (ML Kit) in any build. `onCode` gets the text of the first code of each frame where
 * one is read: a few times a second while a code stays in view. `onUnavailable`: the camera cannot
 * start (a device without one, or the system refused it), told once. Once it has started, an error
 * of the running camera (VisionCamera's session) is logged only: the camera exists, and may run
 * again. Same API on the web.
 *
 * The camera runs while the app is in the foreground only: the system stops it in the background,
 * and it starts again as the app comes back.
 */
export function CodeCamera({
  kind,
  onCode,
  onUnavailable,
  testID
}: {
  kind: CodeKind;
  onCode: (text: string) => void;
  onUnavailable?: () => void;
  testID?: string;
}) {
  const active = useAppActive();
  const scanner = useBarcodeScanner({ barcodeFormats: FORMATS[kind] });

  // The worklet keeps the functions it was made with: they reach the latest props through refs.
  const onCodeRef = useRef(onCode);
  const onUnavailableRef = useRef(onUnavailable);
  useEffect(() => {
    onCodeRef.current = onCode;
    onUnavailableRef.current = onUnavailable;
  });
  const read = useCallback((text: string) => onCodeRef.current(text), []);
  // A frame zxing-cpp could not read, told once per camera: one would follow at every frame.
  const failureTold = useRef(false);
  const failed = useCallback(() => {
    if (failureTold.current) return;
    failureTold.current = true;
    logFailure("Reading a code in a camera frame failed");
  }, []);

  const onFrame = useCallback(
    (frame: Frame) => {
      "worklet";
      try {
        for (const barcode of scanner.scanCodes(frame)) {
          const text = barcode.rawValue;
          if (text) {
            scheduleOnRN(read, text);
            break;
          }
        }
      } catch {
        scheduleOnRN(failed);
      } finally {
        frame.dispose();
      }
    },
    [scanner, read, failed]
  );
  // Luminance only (YUV): zxing-cpp reads the Y plane as it is, without a copy.
  const frameOutput = useFrameOutput({ pixelFormat: "yuv", onFrame });
  // The same array while the output is the same: a new one configures the camera again.
  const outputs = useMemo(() => [frameOutput], [frameOutput]);

  // Whether the camera has started in this view: VisionCamera's onError tells the errors of the
  // running session too, which do not make the camera unavailable.
  const started = useRef(false);
  const onStarted = useCallback(() => {
    started.current = true;
  }, []);
  const unavailableTold = useRef(false);
  const onError = useCallback((error: Error) => {
    if (started.current) {
      logFailure("The running camera failed", error);
      return;
    }
    logFailure("Starting the camera failed", error);
    if (unavailableTold.current) return;
    unavailableTold.current = true;
    onUnavailableRef.current?.();
  }, []);

  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <Camera
        style={StyleSheet.absoluteFill}
        device="back"
        isActive={active}
        outputs={outputs}
        onStarted={onStarted}
        onError={onError}
      />
    </View>
  );
}

/** Whether the app is in the foreground. */
function useAppActive(): boolean {
  const [active, setActive] = useState(() => AppState.currentState === "active");
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) =>
      setActive(state === "active")
    );
    return () => subscription.remove();
  }, []);
  return active;
}
