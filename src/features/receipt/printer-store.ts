import * as SecureStore from "expo-secure-store";

import { logFailure } from "@/lib/log/log";
import { NewerRecordError } from "@/lib/nostr/record";

import {
  PRINTER_KEY,
  isNewerPrinterSetting,
  parsePrinterSetting,
  serializePrinterSetting,
  type PrinterSetting
} from "./printer-format";

/** This device's receipt printer (printer.ts). Same API on the web: printer-store.web.ts. */

const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
};

/** The stored choice, null when none (or unreadable: the default then). Never rejects. */
export async function readPrinterSetting(): Promise<PrinterSetting | null> {
  try {
    return parsePrinterSetting(await SecureStore.getItemAsync(PRINTER_KEY, OPTIONS));
  } catch (error) {
    logFailure("Reading the receipt printer failed", error);
    return null;
  }
}

/** Rejects with NewerRecordError over a newer app's record. */
export async function writePrinterSetting(setting: PrinterSetting): Promise<void> {
  if (isNewerPrinterSetting(await SecureStore.getItemAsync(PRINTER_KEY, OPTIONS))) {
    throw new NewerRecordError();
  }
  await SecureStore.setItemAsync(PRINTER_KEY, serializePrinterSetting(setting), OPTIONS);
}
