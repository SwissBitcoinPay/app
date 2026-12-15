import { PROMOTION_EMAIL } from "@/config/promotion";
import { logFailure } from "@/lib/log/log";
import { mailtoLink } from "@/lib/mailto";
import { openUri } from "@/lib/payment-link/device";

import type { PromotionMail } from "./mail-text";

/*
 * The mail of "Promote my business for free", opened in the merchant's own mail app: a `mailto:`
 * link everywhere, never the system's mail form (expo-mail-composer). There is nothing to attach,
 * and on iOS that form is Mail's only (src/features/invoices/invoice-mail.ts), where a link opens
 * the default mail app (Gmail, Outlook…), the one that most likely holds the business's address.
 * The app sends nothing itself.
 */

/** The `mailto:` of `subject` and `body` to PROMOTION_EMAIL, line breaks as CRLF. */
export function promotionMailto(subject: string, body: string): string {
  return mailtoLink(PROMOTION_EMAIL, subject, body);
}

/**
 * "opened": handed to the mail app (a browser does not tell whether one opened). "noMailApp": the
 * device refused it (no mail app), the failure noted.
 */
export type PromotionMailOutcome = "opened" | "noMailApp";

/**
 * Opens the merchant's mail app with `mail` written. On the web, from the tap's handler with
 * nothing awaited before: a browser opens a mail app only right after a user gesture.
 */
export async function openPromotionMail(mail: PromotionMail): Promise<PromotionMailOutcome> {
  try {
    await openUri(promotionMailto(mail.subject, mail.body));
    return "opened";
  } catch (error) {
    logFailure("Opening the promotion mail failed", error);
    return "noMailApp";
  }
}
