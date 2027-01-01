import { getAccountSettings } from "@/features/account/session";
import { invoiceLogo } from "@/features/invoices/actions";
import { printPdf, sharePdf } from "@/features/invoices/pdf";

import { reportFontFaces } from "../export/report-fonts";
import { POSTER_MARGINS, posterFileName, posterHtml, type PosterOptions } from "./poster-html";

/** What the poster is drawn with besides the merchant's choices: read from the device. */
export type PosterAssets = Pick<PosterOptions, "fontFaces" | "logo">;

/** The choices, and what they are printed with. */
export type PosterRequest = Omit<PosterOptions, keyof PosterAssets | "preview">;

/** The poster's fonts, and the business's full logo as an invoice takes it. Never rejects. */
export async function posterAssets(): Promise<PosterAssets> {
  const [fontFaces, logo] = await Promise.all([
    reportFontFaces(),
    invoiceLogo(getAccountSettings()?.fullLogo ?? null)
  ]);
  return { fontFaces, logo };
}

/**
 * Makes the poster of `request` and opens the system's print dialog with it ("print") or its share
 * sheet ("share"), unless `wanted()` turned false meanwhile (the panel closed). Rejects as the PDF
 * does.
 */
export async function runPoster(
  way: "print" | "share",
  request: PosterRequest,
  wanted: () => boolean
): Promise<void> {
  const html = posterHtml({ ...request, ...(await posterAssets()) });
  if (!wanted()) return;
  const { businessName, t } = request;
  const fileName = posterFileName(businessName, t);
  if (way === "print") await printPdf(html, fileName, POSTER_MARGINS);
  else await sharePdf(html, t("wallet.poster.title"), fileName, POSTER_MARGINS, true);
}
