import { requireOptionalNativeModule } from "expo";

import type { ReceiptRow } from "./layout";

/*
 * The app's own native module of the receipt printers (modules/receipt-printer), Android only:
 * absent from iOS, from the web and from a binary built before it, where only the system's print
 * dialog prints a receipt.
 */

/** A payment terminal with a printer of its own: Sunmi's, or Bitcoinize's (the Nyx service). */
export type BuiltInModel = "sunmi" | "nyx";

/** A device paired with this one over Bluetooth. */
export type BondedDevice = { address: string; name: string };

type ReceiptPrinterModule = {
  builtIn(): BuiltInModel | null;
  builtInDots(): Promise<number>;
  printBuiltIn(rows: readonly ReceiptRow[], logo: string | null): Promise<void>;
  render(rows: readonly ReceiptRow[], width: number, logo: string | null): Promise<Uint8Array>;
  bondedDevices(): Promise<BondedDevice[]>;
  sendBluetooth(address: string, data: Uint8Array): Promise<void>;
  sendNetwork(host: string, port: number, data: Uint8Array): Promise<void>;
};

/** Why a receipt did not print: the codes the module rejects with (PrinterFailure.kt). */
export const PRINTER_FAILURES = [
  "paper",
  "cover",
  "overheated",
  "unreachable",
  "busy",
  "bluetoothOff",
  "bluetoothDenied",
  "unknown"
] as const;
export type PrinterFailure = (typeof PRINTER_FAILURES)[number];

/** The module; null where there is none. */
export function receiptPrinter(): ReceiptPrinterModule | null {
  return requireOptionalNativeModule<ReceiptPrinterModule>("ReceiptPrinter");
}

/** The failure an error of the module tells; "unknown" for any other. */
export function printerFailureOf(error: unknown): PrinterFailure {
  const code = (error as { code?: unknown } | null)?.code;
  return PRINTER_FAILURES.find((failure) => failure === code) ?? "unknown";
}
