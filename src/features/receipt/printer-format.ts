import type { Paper } from "@/lib/receipt/layout";

/**
 * Storage key of this device's receipt printer (Settings › Printing), on the device only
 * (printer.ts). Never rename it: installed apps keep the choice there.
 */
export const PRINTER_KEY = "receipt-printer";

/** Format of the stored record. A change of format needs a new version. */
const PRINTER_VERSION = 1;

/** The port of almost every network receipt printer (raw printing). */
export const DEFAULT_PRINTER_PORT = 9100;

/** The paper of a printer just chosen, until its width is. */
export const DEFAULT_PAPER: Paper = 80;

export type ReceiptPrinter =
  /** The terminal's own (BuiltInModel). */
  | { kind: "builtIn" }
  | { kind: "bluetooth"; address: string; name: string; paper: Paper }
  | { kind: "network"; host: string; port: number; paper: Paper }
  /** The system's print dialog. */
  | { kind: "system"; paper: Paper }
  | { kind: "none" };

export type PrinterSetting = {
  /** Null: never chosen. */
  printer: ReceiptPrinter | null;
  /** The receipt comes out by itself as soon as a sale is paid. */
  auto: boolean;
};

/** Without a choice: the terminal's own printer when it has one, printing when asked only. */
export const DEFAULT_PRINTER_SETTING: PrinterSetting = { printer: null, auto: false };

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const OCTET = /^(?:0|[1-9]\d{0,2})$/;

/** A printer's address as typed, an IPv4 address or a host name, in its one spelling; else null. */
export function printerHost(text: string): string | null {
  const host = text.trim().toLowerCase();
  const labels = host.split(".");
  if (host.length > 253 || !labels.every((label) => LABEL.test(label))) return null;
  // Digits at its end: an IPv4 address, or a mistyped one.
  if (!/^\d+$/.test(labels[labels.length - 1])) return host;
  const ipv4 = labels.length === 4 && labels.every((part) => OCTET.test(part) && +part <= 255);
  return ipv4 ? host : null;
}

/** A port as typed, 1 to 65535; else null. */
export function printerPort(text: string): number | null {
  const port = /^\d{1,5}$/.test(text.trim()) ? Number(text.trim()) : 0;
  return port >= 1 && port <= 65_535 ? port : null;
}

function parsePrinter(value: unknown): ReceiptPrinter | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.kind === "builtIn" || v.kind === "none") return { kind: v.kind };
  const { paper } = v;
  if (paper !== 58 && paper !== 80) return null;
  switch (v.kind) {
    case "system":
      return { kind: "system", paper };
    case "bluetooth":
      return typeof v.address === "string" &&
        /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(v.address) &&
        typeof v.name === "string"
        ? { kind: "bluetooth", address: v.address, name: v.name, paper }
        : null;
    case "network":
      return typeof v.host === "string" &&
        printerHost(v.host) === v.host &&
        typeof v.port === "number" &&
        printerPort(String(v.port)) === v.port
        ? { kind: "network", host: v.host, port: v.port, paper }
        : null;
    default:
      return null;
  }
}

export function serializePrinterSetting({ printer, auto }: PrinterSetting): string {
  return JSON.stringify({ version: PRINTER_VERSION, printer, auto });
}

/** A stored record; null when absent, damaged, or of another format. */
export function parsePrinterSetting(stored: string | null): PrinterSetting | null {
  if (stored === null) return null;
  try {
    const value = JSON.parse(stored) as Record<string, unknown> | null;
    if (value?.version !== PRINTER_VERSION || typeof value.auto !== "boolean") return null;
    if (value.printer === null) return { printer: null, auto: value.auto };
    const printer = parsePrinter(value.printer);
    return printer && { printer, auto: value.auto };
  } catch {
    return null;
  }
}

/** Whether a stored record is a newer app's: never written over. */
export function isNewerPrinterSetting(stored: string | null): boolean {
  if (stored === null) return false;
  try {
    const version = (JSON.parse(stored) as { version?: unknown } | null)?.version;
    return typeof version === "number" && version > PRINTER_VERSION;
  } catch {
    return false;
  }
}
