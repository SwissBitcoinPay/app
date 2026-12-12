import { Redirect, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Lead, ScreenTitle } from "@/components/ui/Heading";
import { isHandheld } from "@/lib/handheld";
import { endMigration } from "@/features/migration/flow";
import { forgetLegacy, useLegacyState } from "@/features/migration/legacy-state";
import { MigrationFrame } from "@/features/migration/MigrationFrame";
import { useTerminalProfile } from "@/features/terminal/profile-cache";
import { makeStyles } from "@/theme";

/**
 * "Swiss Bitcoin Pay becomes sattle.me" for a till of the v2 app (employees are invited again):
 * it has no account nor money of its own, only the team it joins (src/app/join.tsx), once its
 * owner moved to sattle.me and invited it. Three actions:
 * - "Scan the invitation": the team's invitation;
 * - "I am the manager of this business": the owner's migration (an owner who had logged in as a
 *   till), which reads the v2 account and opens an account migrated before;
 * - "Other options": the v2 app's session and role are forgotten (forgetLegacy), and the welcome
 *   screen replaces this one, as on a device the v2 app never used: its "Log in" (an owner whose
 *   device the v2 app took for a till, who migrated elsewhere), "Join by invitation", "Manage my
 *   BoltCard", "Create my account", "Migrate from Swiss Bitcoin Pay". The launch never opens this
 *   screen again. The v2 wallet's words stay on the device, but no account opened from the welcome
 *   screen takes them (wallet-owner.ts): only typing them moves their money then, which a dialog
 *   says first when they are here.
 *
 * Only for a till's device: opened otherwise (an owner's included, which "Other options" must never
 * make forget its session), it leads to the launch screen.
 */
export default function MigrationEmployeeScreen() {
  const { t } = useTranslation();
  const styles = useStyles();
  const router = useRouter();
  const profile = useTerminalProfile({ follow: false });
  const legacy = useLegacyState(profile === null);
  const [asking, setAsking] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // Set at once, before any render: a second tap while the v2 app's values are forgotten does
  // nothing.
  const left = useRef(false);
  if (profile === undefined || (profile === null && legacy === undefined)) {
    return <View style={styles.blank} />;
  }
  if (profile || !legacy || legacy.role === "owner") return <Redirect href="/" />;
  const business = legacy.account?.name ?? null;

  const leave = async () => {
    if (left.current) return;
    left.current = true;
    setLeaving(true);
    // An owner's migration started from here ("I am the manager", then back), and the v2 session
    // it may hold in memory.
    endMigration();
    await forgetLegacy();
    // The welcome screen replaces the migration's screens: "back" leads to none of them.
    router.dismissTo("/");
  };

  return (
    <MigrationFrame testID="migration-employee">
      <ScreenTitle>{t("migration.employee.title")}</ScreenTitle>
      <Lead>
        {business
          ? t("migration.employee.leadBusiness", { business })
          : t("migration.employee.lead")}
      </Lead>
      <Button
        icon={isHandheld() ? "qrcode" : "link"}
        onPress={() => router.push("/join")}
        disabled={leaving}
        testID="migration-employee-join"
      >
        {t("migration.employee.join")}
      </Button>
      <Button
        variant="secondary"
        onPress={() => router.push({ pathname: "/migration", params: { owner: "1" } })}
        disabled={leaving}
        testID="migration-employee-owner"
      >
        {t("migration.employee.owner")}
      </Button>
      <Button
        variant="text"
        size="md"
        onPress={() => (legacy.hasWallet ? setAsking(true) : void leave())}
        disabled={leaving}
        testID="migration-employee-other"
      >
        {t("migration.employee.other")}
      </Button>
      {/* Never on the web, where the v2 wallet's words are never on the device (store.web.ts). */}
      <ConfirmDialog
        visible={asking}
        tone="primary"
        title={t("migration.employee.otherWalletTitle")}
        body={t("migration.employee.otherWalletBody")}
        confirmLabel={t("common.continue")}
        cancelLabel={t("common.back")}
        onConfirm={() => void leave()}
        working={leaving}
        onCancel={() => setAsking(false)}
        testID="migration-employee-other-dialog"
        confirmTestID="migration-employee-other-confirm"
      />
    </MigrationFrame>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  blank: { flex: 1, backgroundColor: colors.background.app }
}));
