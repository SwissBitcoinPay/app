import { PRINTER_FAILURES } from "@/lib/receipt/native";

// The native module of the receipt printers (modules/receipt-printer), read as text: the native
// build itself is not run by the tests.
declare const __dirname: string;
const { join } = jest.requireActual<{ join(...segments: string[]): string }>("path");
const { readFileSync } = jest.requireActual<{
  readFileSync(file: string, encoding: "utf8"): string;
}>("fs");

const MODULE = join(__dirname, "..", "..", "modules", "receipt-printer");
const read = (...path: string[]) => readFileSync(join(MODULE, ...path), "utf8");
const source = (file: string) =>
  read("android", "src", "main", "java", "me", "sattle", "receiptprinter", file);

describe("the receipt printers' module", () => {
  const manifest = read("android", "src", "main", "AndroidManifest.xml");

  it("is Android's only", () => {
    expect(JSON.parse(read("expo-module.config.json"))).toEqual({
      platforms: ["android"],
      android: { modules: ["me.sattle.receiptprinter.ReceiptPrinterModule"] }
    });
    expect(source("ReceiptPrinterModule.kt")).toContain('Name("ReceiptPrinter")');
  });

  it("reaches the paired devices only: no scan, no location", () => {
    const permissions = [...manifest.matchAll(/<uses-permission android:name="([^"]+)"/g)];
    expect(permissions.map(([, name]) => name)).toEqual([
      "android.permission.BLUETOOTH",
      "android.permission.BLUETOOTH_CONNECT"
    ]);
  });

  it("keeps the app on the stores of the devices without Bluetooth", () => {
    expect(manifest).toContain(
      '<uses-feature android:name="android.hardware.bluetooth" android:required="false" />'
    );
  });

  it("rejects with the codes the app knows", () => {
    const codes = source("PrinterFailure.kt");
    for (const failure of PRINTER_FAILURES) expect(codes).toContain(`"${failure}"`);
  });
});
