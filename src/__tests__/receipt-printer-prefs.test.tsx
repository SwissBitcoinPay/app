import { act, renderHook, waitFor } from "@testing-library/react-native";

import {
  printerInUse,
  printsDirectly,
  savePrinterSetting,
  usePrinterSetting
} from "@/features/receipt/printer";
import {
  PRINTER_KEY,
  parsePrinterSetting,
  printerHost,
  printerPort,
  serializePrinterSetting,
  type PrinterSetting,
  type ReceiptPrinter
} from "@/features/receipt/printer-format";
import { wipeDevice } from "@/features/settings/device-wipe";
import { readLog } from "@/lib/log/log";
import { NewerRecordError } from "@/lib/nostr/record";

import type * as SecureStoreFake from "../../jest/expo-secure-store";
import { installReceiptPrinter, printerState } from "../../jest/receipt-printer";

/*
 * This device's receipt printer (src/features/receipt/printer.ts): what "Printing" in "Settings"
 * keeps, and what prints from it.
 */

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

const BLUETOOTH: ReceiptPrinter = {
  kind: "bluetooth",
  address: "00:11:22:AA:BB:CC",
  name: "MTP-II",
  paper: 58
};
const NETWORK: ReceiptPrinter = { kind: "network", host: "192.168.1.50", port: 9100, paper: 80 };
const DEFAULT: PrinterSetting = { printer: null, auto: false };

describe("the stored record", () => {
  it("is kept under a key installed apps keep, versioned", () => {
    // IRREVERSIBLE: installed apps keep the choice there.
    expect(PRINTER_KEY).toBe("receipt-printer");
    expect(serializePrinterSetting({ printer: NETWORK, auto: true })).toBe(
      '{"version":1,"printer":{"kind":"network","host":"192.168.1.50","port":9100,"paper":80},"auto":true}'
    );
  });

  it.each<PrinterSetting>([
    DEFAULT,
    { printer: { kind: "builtIn" }, auto: true },
    { printer: { kind: "none" }, auto: false },
    { printer: { kind: "system", paper: 58 }, auto: false },
    { printer: BLUETOOTH, auto: true },
    { printer: NETWORK, auto: false }
  ])("reads what it wrote: %j", (setting) => {
    expect(parsePrinterSetting(serializePrinterSetting(setting))).toEqual(setting);
  });

  it.each([
    null,
    "{",
    "null",
    '{"version":1,"printer":null}',
    '{"version":2,"printer":null,"auto":true}',
    '{"version":1,"printer":{"kind":"usb"},"auto":true}',
    '{"version":1,"printer":{"kind":"system","paper":70},"auto":true}',
    '{"version":1,"printer":{"kind":"bluetooth","address":"x","name":"P","paper":58},"auto":true}',
    '{"version":1,"printer":{"kind":"network","host":"a b","port":9100,"paper":58},"auto":true}',
    '{"version":1,"printer":{"kind":"network","host":"a","port":0,"paper":58},"auto":true}'
  ])("reads nothing it does not know: %s", (stored) => {
    expect(parsePrinterSetting(stored)).toBeNull();
  });
});

describe("a network printer's address", () => {
  it.each([
    [" 192.168.1.50 ", "192.168.1.50"],
    ["Printer.local", "printer.local"],
    ["tm-t20", "tm-t20"]
  ])("is %j", (typed, host) => expect(printerHost(typed)).toBe(host));

  it.each([
    "",
    "192.168.1",
    "192.168.1.256",
    "192.168.01.5",
    "http://a",
    "a:9100",
    "-a",
    "a..b",
    "a/b"
  ])("is not %j", (typed) => expect(printerHost(typed)).toBeNull());

  it("has a port from 1 to 65535", () => {
    expect(printerPort(" 9100 ")).toBe(9100);
    expect(printerPort("65535")).toBe(65_535);
    for (const typed of ["", "0", "65536", "91a", "-1", "9.1"])
      expect(printerPort(typed)).toBeNull();
  });
});

describe("this device's choice", () => {
  it("is the default while nothing is stored, or nothing it can read", async () => {
    const { result } = await renderHook(() => usePrinterSetting());
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
  });

  it("is the default when the store fails, and the journal says so", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    secureStore.getItemAsync.mockRejectedValueOnce(new Error("Keychain unavailable"));
    const { result } = await renderHook(() => usePrinterSetting());
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
    expect(readLog().entries.map((entry) => entry.event)).toContain(
      "Reading the receipt printer failed"
    );
  });

  it("is saved, then told to the screens that follow it", async () => {
    const { result } = await renderHook(() => usePrinterSetting());
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
    const next: PrinterSetting = { printer: NETWORK, auto: true };
    await act(async () => savePrinterSetting(next));
    expect(result.current).toEqual(next);
    expect(parsePrinterSetting(secureStore.items.get(PRINTER_KEY) ?? null)).toEqual(next);
  });

  it("never writes over a newer app's record", async () => {
    const newer = '{"version":2,"printers":[]}';
    secureStore.items.set(PRINTER_KEY, newer);
    const { result } = await renderHook(() => usePrinterSetting());
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
    await expect(savePrinterSetting({ printer: NETWORK, auto: true })).rejects.toThrow(
      NewerRecordError
    );
    expect(secureStore.items.get(PRINTER_KEY)).toBe(newer);
    expect(result.current).toEqual(DEFAULT);
  });

  it('goes with "Log out"', async () => {
    const { result } = await renderHook(() => usePrinterSetting());
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
    await act(async () => savePrinterSetting({ printer: NETWORK, auto: true }));
    await act(async () => wipeDevice());
    expect(secureStore.items.has(PRINTER_KEY)).toBe(false);
    await waitFor(() => expect(result.current).toEqual(DEFAULT));
  });
});

describe("what prints", () => {
  it("is nothing until the choice is read, nor without a printer", () => {
    expect(printerInUse(null)).toEqual({ kind: "none" });
    expect(printerInUse(DEFAULT)).toEqual({ kind: "none" });
    installReceiptPrinter();
    expect(printerInUse(DEFAULT)).toEqual({ kind: "none" });
  });

  it("is a terminal's own printer without any choice", () => {
    installReceiptPrinter({ builtIn: "sunmi" });
    expect(printerInUse(DEFAULT)).toEqual({ kind: "builtIn" });
    expect(printerInUse({ printer: { kind: "none" }, auto: false })).toEqual({ kind: "none" });
    printerState.builtIn = null;
    expect(printerInUse({ printer: { kind: "builtIn" }, auto: false })).toEqual({ kind: "none" });
  });

  it("is a chosen Bluetooth or network printer only where the module is", () => {
    for (const printer of [BLUETOOTH, NETWORK]) {
      expect(printerInUse({ printer, auto: false })).toEqual({ kind: "none" });
    }
    installReceiptPrinter();
    for (const printer of [BLUETOOTH, NETWORK]) {
      expect(printerInUse({ printer, auto: false })).toEqual(printer);
    }
  });

  it("is the system's dialog anywhere, never by itself", () => {
    const system: ReceiptPrinter = { kind: "system", paper: 80 };
    expect(printerInUse({ printer: system, auto: false })).toEqual(system);
    expect([{ kind: "builtIn" } as const, BLUETOOTH, NETWORK].every(printsDirectly)).toBe(true);
    expect(printsDirectly(system)).toBe(false);
    expect(printsDirectly({ kind: "none" })).toBe(false);
  });
});
