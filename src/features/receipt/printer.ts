import { useSyncExternalStore } from "react";

import { receiptPrinter } from "@/lib/receipt/native";

import {
  DEFAULT_PRINTER_SETTING,
  type PrinterSetting,
  type ReceiptPrinter
} from "./printer-format";
import { readPrinterSetting, writePrinterSetting } from "./printer-store";

/*
 * "Printing" in "Settings": what prints this device's receipts, and whether they come out by
 * themselves. This device's choice: each till of the business has its own printer, nothing goes to
 * the account. Read as the first screen that follows it shows.
 */

/** This device's choice; null until read. */
let setting: PrinterSetting | null = null;
/** Each read, and each reset, counts: a read started before a reset never applies after it. */
let generation = 0;
let reading = false;
const listeners = new Set<() => void>();

function tell(): void {
  for (const listener of listeners) listener();
}

function startRead(): void {
  if (reading) return;
  reading = true;
  const started = generation;
  void readPrinterSetting().then((saved) => {
    if (started !== generation) return;
    reading = false;
    // A choice saved meanwhile stands over the one read before it.
    if (setting === null) {
      setting = saved ?? DEFAULT_PRINTER_SETTING;
      tell();
    }
  });
}

function follow(listener: () => void): () => void {
  listeners.add(listener);
  if (setting === null) startRead();
  return () => {
    listeners.delete(listener);
  };
}

/** Saves this device's choice, then tells the screens. Rejects when it was not saved: nothing changes. */
export async function savePrinterSetting(next: PrinterSetting): Promise<void> {
  await writePrinterSetting(next);
  setting = next;
  tell();
}

/**
 * Forgets the choice read ("Log out", device-wipe.ts, once its key is removed): read again by
 * the screens that follow it, the default then.
 */
export function resetPrinterSetting(): void {
  generation += 1;
  reading = false;
  setting = null;
  if (listeners.size > 0) startRead();
  tell();
}

/** This device's choice, followed: null until read. */
export function usePrinterSetting(): PrinterSetting | null {
  return useSyncExternalStore(follow, () => setting);
}

/**
 * What prints now: the printer chosen, the terminal's own without a choice. "none" when this binary
 * cannot drive it (built before the module), and until the choice is read.
 */
export function printerInUse(chosen: PrinterSetting | null): ReceiptPrinter {
  if (chosen === null) return { kind: "none" };
  const printer: ReceiptPrinter = chosen.printer ?? { kind: "builtIn" };
  switch (printer.kind) {
    case "builtIn":
      return receiptPrinter()?.builtIn() ? printer : { kind: "none" };
    case "bluetooth":
    case "network":
      return receiptPrinter() ? printer : { kind: "none" };
    case "system":
    case "none":
      return printer;
  }
}

/** Whether a receipt comes out without the system's dialog: it may come out by itself. */
export function printsDirectly(printer: ReceiptPrinter): boolean {
  return printer.kind !== "system" && printer.kind !== "none";
}
