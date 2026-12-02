import { CameraView, type BarcodeType } from "expo-camera";
import { StyleSheet } from "react-native";

import { logFailure } from "@/lib/log/log";

/** What a scanner reads. Same kinds in the apps (CodeCamera.tsx). */
export type CodeKind = "qr" | "product";

/** expo-camera's barcode types of each kind. */
const TYPES: Readonly<Record<CodeKind, BarcodeType[]>> = {
  qr: ["qr"],
  product: ["ean13", "ean8", "upc_a"]
};

/**
 * The browser's camera, reading codes: expo-camera's CameraView, which reads them with the
 * browser's BarcodeDetector, else zxing-wasm (barcode-engine.web.ts), the same free decoder as the
 * apps' (zxing-cpp). Same API in the apps (CodeCamera.tsx).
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
  return (
    <CameraView
      style={StyleSheet.absoluteFill}
      facing="back"
      barcodeScannerSettings={{ barcodeTypes: TYPES[kind] }}
      onBarcodeScanned={({ data }) => {
        if (data) onCode(data);
      }}
      onMountError={() => {
        logFailure("Starting the camera failed");
        onUnavailable?.();
      }}
      testID={testID}
    />
  );
}
