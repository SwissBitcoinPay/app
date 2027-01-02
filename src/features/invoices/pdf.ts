import { File, Paths } from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

import { logFailure } from "@/lib/log/log";
import { expectSystemUi, withSystemUi } from "@/lib/system-ui";

import {
  A4_POINTS,
  marginsInPoints,
  NO_MARGINS,
  withPage,
  type PageMargins,
  type PageSize
} from "./pdf-page";

/*
 * A PDF made by the app, in the apps (expo-print and expo-sharing): an invoice's ("Download the
 * PDF", invoice-html.ts), the wallet's statement ("Export", src/features/wallet/export/) or the
 * poster of "Receive" (src/features/wallet/poster/).
 * expo-print turns its HTML into a PDF file of the app's cache, which the system's share sheet
 * sends, saves to Files or prints. The web prints the page in a frame of its own (pdf.web.ts). The
 * file is named after what it holds (invoiceFileName: "Invoice-2026-0042.pdf"), the name the share
 * sheet and Files show. Its page is A4 with the document's margins (pdf-page.ts): iOS takes them as
 * an option, Android from the HTML.
 */

/**
 * Makes the PDF of `html` on A4 pages with `margins`, a file of the app's cache named `fileName`:
 * its URI. Also attached to an invoice's mail (invoice-mail.ts). `onePage`: a document meant for one
 * sheet, whose further pages are logged.
 */
export async function writePdf(
  html: string,
  fileName: string,
  margins: PageMargins,
  onePage = false
): Promise<string> {
  const { uri, numberOfPages } = await Print.printToFileAsync(
    Platform.OS === "ios"
      ? { html: withPage(html), ...A4_POINTS, margins: marginsInPoints(margins) }
      : { html: withPage(html, margins), ...A4_POINTS }
  );
  if (onePage && numberOfPages > 1) {
    logFailure("A document of one page took more", { name: "PdfPages", code: numberOfPages });
  }
  const file = new File(uri);
  try {
    // The same name for the same document: the copy made last replaces the one before.
    file.moveSync(new File(Paths.cache, fileName), { overwrite: true });
  } catch (error) {
    // With expo-print's name rather than not at all.
    logFailure("Naming the PDF failed", error);
  }
  return file.uri;
}

/** Makes the PDF of `html` and opens the share sheet with it, named `fileName`. */
export async function sharePdf(
  html: string,
  title: string,
  fileName: string,
  margins: PageMargins,
  onePage = false
): Promise<void> {
  const uri = await writePdf(html, fileName, margins, onePage);
  // The system's share sheet over the app: coming back is not leaving it (src/lib/system-ui.ts).
  await withSystemUi(() =>
    Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle: title
    })
  );
}

/** What expo-print rejects with on iOS when its dialog is closed without printing. */
const PRINT_DISMISSED = "ERR_PRINT_INCOMPLETE";

/**
 * Opens the system's print dialog with a PDF. Dismissed: nothing to say. Android resolves as soon as
 * the dialog is asked for, before the app leaves the foreground: the trip is announced
 * (src/lib/system-ui.ts).
 */
async function printFile(uri: string): Promise<void> {
  if (Platform.OS === "android") expectSystemUi();
  try {
    await withSystemUi(() => Print.printAsync({ uri }));
  } catch (error) {
    if ((error as { code?: unknown } | null)?.code !== PRINT_DISMISSED) throw error;
  }
}

/** Makes the PDF of `html`, a document of one page named `fileName`, and prints it (printFile). */
export async function printPdf(
  html: string,
  fileName: string,
  margins: PageMargins
): Promise<void> {
  await printFile(await writePdf(html, fileName, margins, true));
}

/** Prints `html` on a page of the size `page`, without margins: a receipt. */
export async function printPage(html: string, page: PageSize): Promise<void> {
  const { uri } = await Print.printToFileAsync({
    html: withPage(html, NO_MARGINS, page),
    ...page,
    ...(Platform.OS === "ios" ? { margins: NO_MARGINS } : {})
  });
  await printFile(uri);
}
