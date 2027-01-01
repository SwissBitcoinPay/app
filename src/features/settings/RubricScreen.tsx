import { Redirect } from "expo-router";
import { useTranslation } from "react-i18next";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { useUnlocked } from "@/features/navigation/lock";
import { PromotionPage } from "@/features/promotion/PromotionSettings";
import { SupportPanel } from "@/features/support/SupportSettings";
import { usePosProfile } from "@/features/terminal/pos";
import { isCardHolderProfile, isMemberProfile } from "@/lib/terminal/model";

import { ownerRubrics, RubricContent } from "./OwnerSettings";
import type { OwnerRubric } from "./OwnerRubrics";
import { SettingsPage } from "./parts";
import { RUBRIC_LABELS } from "./rubrics";
import { tabHref, useFocusParam } from "./search/focus";
import { useAccountSettings } from "./useAccountSettings";

/**
 * A rubric of the owner's "Settings" on a phone: its page, over
 * the whole window, opened from its row. A computer shows it as a tab of "Settings", where a link
 * to it leads (tabHref); a link to a rubric the account has not (a card holder's "Identity"), or
 * with the account closed (till mode), leads back to "Settings".
 */
export function OwnerRubricScreen({ rubric }: { rubric: Exclude<OwnerRubric, "help"> }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { profile } = usePosProfile();
  const settings = useAccountSettings();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  const focus = useFocusParam();
  if (desktop) return <Redirect href={tabHref(rubric, focus?.anchor)} />;
  if (
    isMemberProfile(profile) ||
    !unlocked ||
    !settings ||
    settings.signUp !== "done" ||
    !ownerRubrics(isCardHolderProfile(profile)).includes(rubric)
  ) {
    return <Redirect href="/settings" />;
  }
  const title = t(RUBRIC_LABELS[rubric]);
  const testID = `settings-page-${rubric}`;
  // "Promotion" has an action of its own, in a bar under its page.
  if (rubric === "promotion") {
    return <PromotionPage settings={settings} title={title} focus={focus} testID={testID} />;
  }
  return (
    <SettingsPage title={title} focus={focus} testID={testID}>
      <RubricContent
        rubric={rubric}
        settings={settings}
        cardHolder={isCardHolderProfile(profile)}
      />
    </SettingsPage>
  );
}

/**
 * "Help" on a phone: the owner's, a card holder's, an employee's, and in till mode ("Send crash
 * reports" greyed there: changed only unlocked). The app's journal is the device's.
 */
export function HelpScreen() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { profile } = usePosProfile();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  const focus = useFocusParam();
  if (desktop) return <Redirect href={tabHref("help", focus?.anchor)} />;
  return (
    <SettingsPage title={t("settings.support.group")} focus={focus} testID="settings-page-help">
      <SupportPanel reportsEditable={isMemberProfile(profile) || unlocked} />
    </SettingsPage>
  );
}
