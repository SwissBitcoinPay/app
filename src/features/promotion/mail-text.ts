import type { TFunction } from "i18next";

import { PROMOTION_EMAIL, PROMOTION_SUBJECT_TAG } from "@/config/promotion";

import type { Promotion } from "./form";

/*
 * The mail of "Promote my business for free", in the app's language: the merchant's consent, in
 * its own words (the first person), then what it gives, one line each and only what it gave, the
 * logo or photo it may attach itself, and the reminder that the mail goes from the business's
 * address. Its subject starts with PROMOTION_SUBJECT_TAG, in every language: what sorts it once
 * received. Short: a `mailto:` link of it stays under the length some mail apps cut (mail.ts).
 */

export type PromotionMail = { subject: string; body: string };

/** The mail of `promotion`, written in the language of `t`. */
export function promotionMail(promotion: Promotion, t: TFunction): PromotionMail {
  const lines = [
    t("settings.promotion.mail.name", { value: promotion.name }),
    promotion.website === null
      ? null
      : t("settings.promotion.mail.website", { value: promotion.website }),
    promotion.x === null ? null : t("settings.promotion.mail.x", { value: promotion.x }),
    promotion.instagram === null
      ? null
      : t("settings.promotion.mail.instagram", { value: promotion.instagram })
  ].filter((line): line is string => line !== null);
  const body = [
    t("settings.promotion.mail.greeting"),
    "",
    t("settings.promotion.mail.consent"),
    "",
    ...lines,
    "",
    t("settings.promotion.mail.attach"),
    "",
    t("settings.promotion.mail.sender")
  ].join("\n");
  return { subject: `${PROMOTION_SUBJECT_TAG} ${promotion.name}`, body };
}

/**
 * The mail as "Copy the mail's text" gives it, to send without the app's link: where it goes and
 * its subject, then its text.
 */
export function promotionMailText(mail: PromotionMail, t: TFunction): string {
  return [
    t("settings.promotion.mail.to", { email: PROMOTION_EMAIL }),
    t("settings.promotion.mail.subject", { subject: mail.subject }),
    "",
    mail.body
  ].join("\n");
}
