import { logFailure } from "@/lib/log/log";
import { NewerRecordError } from "@/lib/nostr/record";

import {
  PRINTER_KEY,
  isNewerPrinterSetting,
  parsePrinterSetting,
  serializePrinterSetting,
  type PrinterSetting
} from "./printer-format";

/** Same API as printer-store.ts, in this browser's `localStorage`. */

export async function readPrinterSetting(): Promise<PrinterSetting | null> {
  try {
    return parsePrinterSetting(localStorage.getItem(PRINTER_KEY));
  } catch (error) {
    logFailure("Reading the receipt printer failed", error);
    return null;
  }
}

export async function writePrinterSetting(setting: PrinterSetting): Promise<void> {
  if (isNewerPrinterSetting(localStorage.getItem(PRINTER_KEY))) throw new NewerRecordError();
  localStorage.setItem(PRINTER_KEY, serializePrinterSetting(setting));
}
