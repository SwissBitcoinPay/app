import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { getAccountWalletId } from "@/features/account/session";
import { getDeviceLocale } from "@/lib/locale/device";

import { forgetBankRelease, releaseDateText, releaseDue, useBankReleaseDate } from "./bank-release";

/**
 * In "Wallet" (its notice, under the balance, after the v2 wallet's): the bank account to
 * configure once the v2 IBAN is free, when the bank step started in bitcoin while the v2
 * account's balance was wired to it (bank-release.ts). Before that day, the date; from that day,
 * "Configure", to "Settings › Split". "Hide" forgets it on this device, as a bank account saved for
 * the account does. Only on the device that migrated (the note is its own). A Callout and its
 * buttons under it, as the wallet's other notices.
 */
export function useBankReleaseNotice({
  enabled,
  now = Date.now
}: {
  /** Once the wallet's data shows, as its other notices. */
  enabled: boolean;
  now?: () => number;
}): ReactNode | null {
  const { t } = useTranslation();
  const [walletId] = useState(getAccountWalletId);
  const from = useBankReleaseDate(walletId);
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  if (!enabled || typeof from !== "number" || walletId === null) return null;
  const due = releaseDue(from, now());
  const hide = (
    <Button
      variant="text"
      size="md"
      fullWidth={false}
      onPress={() => void forgetBankRelease(walletId)}
      testID="bank-release-notice-hide"
    >
      {t("migration.bankRelease.hide")}
    </Button>
  );
  return (
    <View style={styles.block} testID="bank-release-notice">
      {due ? (
        <Callout tone="warning" icon="landmark" testID="bank-release-notice-due">
          {t("migration.bankRelease.reminderDue")}
        </Callout>
      ) : (
        <Callout tone="warning" icon="calendar-day" testID="bank-release-notice-waiting">
          {t("migration.bankRelease.reminder", { date: releaseDateText(from, languageTag) })}
        </Callout>
      )}
      {due ? (
        <View style={styles.actions}>
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            icon="arrow-right"
            onPress={() => router.push("/settings/split")}
            testID="bank-release-notice-configure"
          >
            {t("migration.bankRelease.configure")}
          </Button>
          {hide}
        </View>
      ) : (
        hide
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10, alignItems: "flex-start" },
  actions: { flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }
});
