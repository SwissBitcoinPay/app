import { useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Lead, ScreenTitle } from "@/components/ui/Heading";
import { Text } from "@/components/ui/Text";
import { SUPPORT_EMAIL } from "@/config/support";
import { openSupportMail } from "@/features/support/mail";
import { supportSignature } from "@/features/support/report";
import { getDeviceLocale } from "@/lib/locale/device";
import { logEvent, logFailure } from "@/lib/log/log";
import { makeStyles, sans, type } from "@/theme";

import { releaseDateText, transferAmountText, type BankTransfer } from "./bank-release";

/*
 * What the bank step shows in place of its form when the v2 IBAN cannot be registered now
 * (useBankStepRelease.ts): its balance wired to it, free later (BankReleaseTransfer), or only
 * support can go on (BankReleaseSupport). Both under the step's header, "Start in bitcoin" in the
 * step's footer (src/app/onboarding/bank.tsx).
 */

/**
 * The v2 account's balance on its way to the IBAN: what is done (the old account frozen), what is
 * not yet (the transfer, the bank account from the date), then the message, in one Callout.
 */
export function BankReleaseTransfer({ transfer }: { transfer: BankTransfer }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const amount = transferAmountText(transfer, languageTag);
  const date = releaseDateText(transfer.retryAfter, languageTag);
  const last4 = transfer.ibanLast4;
  return (
    <>
      <ScreenTitle size={desktop ? undefined : 24}>
        {t("migration.bankRelease.transferTitle")}
      </ScreenTitle>
      <Lead style={styles.lead}>{t("migration.bankRelease.lead")}</Lead>
      <View style={styles.block}>
        <Callout
          tone="warning"
          steps={[
            {
              label: t("migration.done.steps.frozen"),
              detail: t("migration.bankRelease.frozenDetail"),
              done: true
            },
            {
              label: amount
                ? t("migration.bankRelease.transfer", { amount })
                : t("migration.bankRelease.transferUnknown"),
              detail: t("migration.bankRelease.transferDetail"),
              done: false
            },
            {
              label: t("migration.bankRelease.bank"),
              detail: t("migration.bankRelease.bankFrom", { date }),
              done: false
            }
          ]}
          testID="bank-release-transfer"
        >
          {amount
            ? t("migration.bankRelease.message", { amount, last4, date })
            : t("migration.bankRelease.messageNoAmount", { last4, date })}
        </Callout>
      </View>
    </>
  );
}

/**
 * Only support can go on with the v2 account: said, with "Contact support" (a mail to support,
 * the address said when no mail opens). Nothing was cut on the v2 account.
 */
export function BankReleaseSupport() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const local = useLocalStyles();
  const [unsent, setUnsent] = useState(false);
  const [opening, setOpening] = useState(false);

  const contact = async () => {
    if (opening) return;
    setOpening(true);
    try {
      const outcome = await openSupportMail({
        subject: t("settings.support.subject"),
        body: [t("settings.support.body"), "--", supportSignature()].join("\n"),
        report: null
      });
      if (outcome === "noMailApp") setUnsent(true);
      else logEvent("Mail to support opened");
    } catch (error) {
      logFailure("Opening the mail to support failed", error);
      setUnsent(true);
    } finally {
      setOpening(false);
    }
  };

  return (
    <>
      <ScreenTitle size={desktop ? undefined : 24}>
        {t("migration.bankRelease.supportTitle")}
      </ScreenTitle>
      <Lead style={styles.lead}>{t("migration.bankRelease.lead")}</Lead>
      <View style={styles.block}>
        <Callout
          tone="warning"
          title={t("migration.bankRelease.supportCallout")}
          action={
            <Button
              variant="secondary"
              size="sm"
              icon="envelope"
              fullWidth={false}
              loading={opening}
              onPress={() => void contact()}
              testID="bank-release-contact"
            >
              {t("settings.support.contact")}
            </Button>
          }
          testID="bank-release-support"
        >
          {t("migration.bankRelease.supportBody")}
        </Callout>
        {unsent ? (
          <Text style={local.note} testID="bank-release-write-to">
            {t("settings.support.writeTo", { email: SUPPORT_EMAIL })}
          </Text>
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  lead: { marginTop: 8 },
  block: { marginTop: 24, gap: 12 }
});

const useLocalStyles = makeStyles(({ colors }) => ({
  note: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.5,
    color: colors.text.secondary
  }
}));
