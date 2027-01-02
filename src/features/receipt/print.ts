import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { qrRuns } from "@/components/ui/qr-modules";
import { printPage } from "@/features/invoices/pdf";
import { loadImageView } from "@/features/media/images";
import { useBranding } from "@/features/terminal/branding";
import { usePosProfile } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import type { ImageView } from "@/lib/media/image";
import { escposImage } from "@/lib/receipt/escpos";
import { PAPER_DOTS, receiptRows, type ReceiptCode, type ReceiptRow } from "@/lib/receipt/layout";
import type { Receipt } from "@/lib/receipt/model";
import { printerFailureOf, receiptPrinter, type PrinterFailure } from "@/lib/receipt/native";
import { currentRelays } from "@/lib/relays/current";
import { within } from "@/lib/within";

import { printerInUse, printsDirectly, usePrinterSetting } from "./printer";
import type { ReceiptPrinter } from "./printer-format";
import { receiptHtml, receiptPage } from "./receipt-html";

export type PrintResult =
  | { status: "printed" }
  /** The system's dialog was shown: what came of it is not known. */
  | { status: "shown" }
  | { status: "failed"; failure: PrinterFailure };

/** The longest wait for the business's logo: its name prints in its place past it. */
export const RECEIPT_LOGO_WAIT_MS = 2000;

/** The longest wait for the sale's page to be published: the receipt prints without its code past it. */
export const RECEIPT_PAGE_WAIT_MS = 4000;

/** Asks for the URL of a sale's page, for its receipt's code; null without one. */
export type ReceiptPage = () => Promise<string | null>;

/** One receipt at a time. */
let printing = false;
/** The last sale whose receipt came out by itself (Sale.tappedAt). */
let lastAutoPrinted: number | null = null;

/** Whether the sale's receipt is to come out by itself now: once per sale. */
export function takeAutoPrint(tappedAt: number): boolean {
  if (lastAutoPrinted === tappedAt) return false;
  lastAutoPrinted = tappedAt;
  return true;
}

/** For the tests: no receipt came out yet. */
export function resetAutoPrint(): void {
  lastAutoPrinted = null;
}

async function logoOf(view: ImageView | null): Promise<string | null> {
  if (!view) return null;
  const image = await within(
    loadImageView(view, currentRelays(), "account"),
    RECEIPT_LOGO_WAIT_MS
  ).catch(() => null);
  return image?.uri ?? null;
}

/** The code of the sale's page; null without one, or when it is not known in time. */
async function codeOf(page: ReceiptPage | undefined): Promise<ReceiptCode | null> {
  try {
    const url = page ? await within(page(), RECEIPT_PAGE_WAIT_MS) : null;
    return url === null ? null : qrRuns(url, "L");
  } catch (error) {
    logFailure("Making the code of a receipt failed", error);
    return null;
  }
}

async function sendTo(
  printer: ReceiptPrinter,
  rows: readonly ReceiptRow[],
  logo: string | null
): Promise<PrintResult> {
  if (printer.kind === "system") {
    await printPage(receiptHtml(rows, logo, printer.paper), receiptPage(rows, printer.paper));
    return { status: "shown" };
  }
  const native = receiptPrinter();
  if (!native || printer.kind === "none") return { status: "failed", failure: "unreachable" };
  if (printer.kind === "builtIn") {
    await native.printBuiltIn(rows, logo);
    return { status: "printed" };
  }
  const width = PAPER_DOTS[printer.paper];
  const data = escposImage(await native.render(rows, width, logo), width);
  if (printer.kind === "bluetooth") await native.sendBluetooth(printer.address, data);
  else await native.sendNetwork(printer.host, printer.port, data);
  return { status: "printed" };
}

/**
 * Prints `receipt` on `printer`, with the code of its sale's `page`. Never rejects: why it did not
 * print is its result.
 */
export async function printReceipt(
  receipt: Receipt,
  {
    printer,
    logo,
    page,
    t,
    languageTag
  }: {
    printer: ReceiptPrinter;
    logo: ImageView | null;
    page?: ReceiptPage;
    t: TFunction;
    languageTag: string;
  }
): Promise<PrintResult> {
  if (printing) return { status: "failed", failure: "busy" };
  printing = true;
  try {
    const [image, code] = await Promise.all([logoOf(logo), codeOf(page)]);
    return await sendTo(printer, receiptRows(receipt, t, languageTag, code), image);
  } catch (error) {
    const failure = printerFailureOf(error);
    // Its code alone: a receipt's texts, and the printer's address, never reach the journal.
    logFailure("Printing a receipt failed", { name: "ReceiptPrinter", code: failure });
    return { status: "failed", failure };
  } finally {
    printing = false;
  }
}

/** A print under way, and what came of it: "printed" for a while only. */
export type PrintState =
  | { phase: "idle" }
  | { phase: "printing" }
  | { phase: "printed" }
  | { phase: "failed"; failure: PrinterFailure };

/** What prints on this device, and how to: `auto`, whether a paid sale's receipt comes out alone. */
export function useReceiptPrinter(): {
  printer: ReceiptPrinter;
  auto: boolean;
  print: (receipt: Receipt, page?: ReceiptPage) => Promise<PrintResult>;
} {
  const { t } = useTranslation();
  const { profile, languageTag } = usePosProfile();
  const logo = useBranding(profile)?.fullLogo ?? null;
  const setting = usePrinterSetting();
  const printer = printerInUse(setting);
  return {
    printer,
    auto: setting?.auto === true && printsDirectly(printer),
    print: (receipt, page) => printReceipt(receipt, { printer, logo, page, t, languageTag })
  };
}
