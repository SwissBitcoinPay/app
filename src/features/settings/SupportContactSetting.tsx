import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { normalizeSupportEmail, normalizeSupportWebsite } from "@/lib/contact/support-contact";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { space } from "@/theme";

import { changeSupportContact } from "./account-settings";
import { LineField, SettingBlock } from "./fields";
import { useSettingsFailure, useSettingsSaved } from "./parts";

const KEY = "settings-contact";

/** A website as its field shows it: without the `https://` every one saved has. */
function websiteText(url: string): string {
  return url.replace(/^https:\/\//, "");
}

/** What is typed of a website, as its field shows it once saved; null when it is not one. */
function normalizeWebsiteText(typed: string): string | null {
  const url = normalizeSupportWebsite(typed);
  return url === null ? null : websiteText(url);
}

/**
 * "Contact for your customers": an email address and a website, each without the other, which the
 * payers see on every payment page, and on the page of the payment links and invoices made from
 * then on (src/features/payment-link/ContactLinks.tsx).
 */
export function SupportContactSetting({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const field = (which: "supportEmail" | "supportWebsite") => ({
    onSave: async (value: string) => {
      await changeSupportContact(which, value);
      if (value === "") saved(KEY, t("settings.contact.removedTitle"));
      else saved(KEY, t("settings.contact.savedTitle"), t("settings.contact.savedBody"));
    },
    onFail: (error: unknown) => fail(error, KEY),
    autoCapitalize: "none" as const,
    autoCorrect: false
  });
  return (
    <SettingBlock
      title={t("settings.contact.title")}
      description={t("settings.contact.description")}
      anchor="customer-contact"
      testID="customer-contact"
    >
      <View style={styles.fields}>
        <LineField
          text={settings.supportEmail}
          label={t("settings.contact.email")}
          placeholder={t("settings.contact.emailPlaceholder")}
          normalize={normalizeSupportEmail}
          invalid={t("settings.contact.emailInvalid")}
          autoComplete="email"
          inputMode="email"
          keyboardType="email-address"
          testID="customer-contact-email"
          {...field("supportEmail")}
        />
        <LineField
          text={websiteText(settings.supportWebsite)}
          label={t("settings.contact.website")}
          placeholder={t("settings.domain.placeholder")}
          normalize={normalizeWebsiteText}
          invalid={t("settings.contact.websiteInvalid")}
          autoComplete="url"
          inputMode="url"
          keyboardType="url"
          testID="customer-contact-website"
          {...field("supportWebsite")}
        />
      </View>
    </SettingBlock>
  );
}

const styles = StyleSheet.create({
  fields: { maxWidth: 420, gap: space[5] }
});
