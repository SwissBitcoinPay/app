import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View, type ScrollViewInstance, type ViewInstance } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { Tabs } from "@/components/ui/Tabs";
import { useAppLockSwitch } from "@/features/app-lock/useAppLockSwitch";
import { DockScrollView } from "@/features/navigation/dock-area";
import { useHeaderNavigation } from "@/features/navigation/header-navigation";
import { useShellUnlock } from "@/features/navigation/unlock-context";
import { ShownProfileCard } from "@/features/profiles/ShownProfileCard";
import { SupportPanel } from "@/features/support/SupportSettings";
import { PosFrame } from "@/features/terminal/PosFrame";
import { isCardHolderProfile, type AccountProfile } from "@/lib/terminal/model";
import { gutter, space } from "@/theme";

import { SettingBlock } from "./fields";
import type { OwnerRubric } from "./OwnerRubrics";
import { ownerRubrics, ownerSections } from "./OwnerSettings";
import {
  BusinessIdentity,
  DesktopPage,
  MobileFooter,
  PHONE_COLUMN,
  SettingsCard,
  SettingsEntries,
  SettingsRow,
  TabPanel
} from "./parts";
import { RUBRIC_ICONS, RUBRIC_LABELS, SECTION_LABELS } from "./rubrics";
import { SettingFocusProvider } from "./search/focus";
import { ownerAudience, type IndexedSetting } from "./search/settings-index";
import {
  PhoneSettingsSearch,
  useDesktopResult,
  useDesktopSettingsSearch,
  useFocusRequest,
  usePhoneResult,
  useSettingsSearch
} from "./search/SettingsSearch";

/**
 * "Settings" in till mode (opened without the passkey, a reduced
 * version, laid out as unlocked: tabs on a computer, rows grouped by theme on
 * a phone): "Unlock" first (a computer: at the title's right), then the rubrics without their
 * values (nothing of the business shows that the till
 * does not: its payouts, its bank account, its relays), changed once the app is unlocked. A phone
 * shows the profile shown first, which switches profiles without the passkey (ShownProfileCard),
 * its rows on sand, "Account" too; a computer's tabs with a padlock, as the side bar's rows: a press
 * asks the passkey, then shows that tab (greyed alone, they would not read as locked). The
 * business and its display currency show as the point of sale shows them.
 * "Help" works as unlocked (the app's journal is the device's), "Send crash
 * reports" greyed: changed only unlocked. Nothing here reads nor writes the account: it is
 * closed. On a card holder's device, as unlocked (OwnerSettings'
 * `cardHolder`): no business, its display currency, relays, help and account. On a card's
 * profile (`card`), as unlocked: the merchant's rubrics of the app only, a computer opening on the
 * first that needs no passkey ("Help").
 */
export function LockedSettings({
  profile,
  card = false,
  unlock
}: {
  profile: AccountProfile;
  card?: boolean;
  /** The passkey's prompt; once it opened the account, `tab` shows (a computer's; null: the first). */
  unlock: (tab: OwnerRubric | null) => void;
}) {
  const desktop = useIsDesktop();
  return desktop ? (
    <LockedDesktop profile={profile} card={card} unlock={unlock} />
  ) : (
    <LockedHub profile={profile} card={card} unlock={() => unlock(null)} />
  );
}

/**
 * The rubrics that need the account open: shown, a press asks the passkey. What the till shows
 * anyway is not: the business's avatar and name ("Identity"), its display currency ("Billing").
 */
function needsAccount(rubric: OwnerRubric, cardHolder: boolean): boolean {
  // A merchant's "Display" (its "Theme") opens unlocked, as its other rubrics; a card
  // holder's shows its display currency in till mode too.
  if (rubric === "display") return !cardHolder;
  return !["identity", "billing", "help", "account"].includes(rubric);
}

/**
 * Whether till mode shows a rubric of the owner's: all but "Promotion", whose form starts from the
 * account's settings, which till mode does not read. It shows unlocked only.
 */
const shownInTillMode = (rubric: OwnerRubric) => rubric !== "promotion";

/** A search's result that needs the account open: greyed, opening nothing; "Help" opens. */
const lockedResult = (setting: IndexedSetting) => setting.rubric !== "help";

/** The search of till mode: the holder's settings named, none of the account read. */
function useLockedSearch(profile: AccountProfile, card: boolean) {
  return useSettingsSearch(ownerAudience(isCardHolderProfile(profile), card), null, profile);
}

function LockedDesktop({
  profile,
  card,
  unlock
}: {
  profile: AccountProfile;
  card: boolean;
  unlock: (tab: OwnerRubric) => void;
}) {
  const { t } = useTranslation();
  const shell = useShellUnlock();
  const cardHolder = isCardHolderProfile(profile);
  const rubrics = ownerRubrics(cardHolder || card).filter(shownInTillMode);
  // The first tab that shows without the passkey.
  const [tab, setTab] = useState<OwnerRubric>(
    () => rubrics.find((rubric) => !needsAccount(rubric, cardHolder)) ?? rubrics[0]
  );
  // As "Unlock": no prompt to ask outside an owner's shell, nor while the SDK loads.
  const unlockable = shell !== null && !shell.preparing;
  const search = useLockedSearch(profile, card);
  const [focus, request] = useFocusRequest();
  // "Help"'s settings only: the others are greyed.
  const select = useDesktopResult(
    null,
    (rubric) => {
      if (rubric === "help") setTab(rubric);
    },
    request
  );
  const { field, menu } = useDesktopSettingsSearch({
    search,
    locked: lockedResult,
    onSelect: select
  });
  return (
    <DesktopPage
      title={t("settings.title")}
      subtitle={t("settings.locked.body")}
      search={field}
      // Unlocked, the tab shown stays.
      aside={<UnlockButton onPress={() => unlock(tab)} />}
      overlay={menu}
      focus={focus}
      tabs={
        <Tabs
          items={rubrics.map((rubric) => ({
            value: rubric,
            label: t(RUBRIC_LABELS[rubric]),
            icon: RUBRIC_ICONS[rubric],
            locked: needsAccount(rubric, cardHolder),
            disabled: needsAccount(rubric, cardHolder) && !unlockable,
            testID: `settings-tab-${rubric}`
          }))}
          value={tab}
          onChange={(rubric) => {
            search.setQuery("");
            request(null);
            if (needsAccount(rubric, cardHolder)) unlock(rubric);
            else setTab(rubric);
          }}
          label={t("settings.title")}
          testID="settings-tabs"
        />
      }
      testID="settings-locked"
    >
      <TabPanel label={t(RUBRIC_LABELS[tab])} testID={`settings-panel-${tab}`}>
        {/* The first tab: a merchant's "Identity", a card holder's "Display". */}
        {tab === "identity" ? (
          <>
            <SettingBlock description={t("settings.businessDescription")}>
              <BusinessIdentity profile={profile} size={72} />
            </SettingBlock>
            <AppLockBlock profile={profile} />
          </>
        ) : null}
        {tab === "billing" || tab === "display" ? (
          <>
            {cardHolder ? <LockedMerchantBlock /> : null}
            <SettingBlock
              title={t("settings.displayCurrency")}
              description={t(
                cardHolder
                  ? "settings.displayCurrencyCardDescription"
                  : "settings.displayCurrencyDescription"
              )}
            >
              <Select
                value={profile.currency}
                disabled
                style={styles.select}
                testID="display-currency"
              />
            </SettingBlock>
            {cardHolder ? <AppLockBlock profile={profile} /> : null}
          </>
        ) : null}
        {tab === "help" ? <SupportPanel reportsEditable={false} /> : null}
        {tab === "account" ? <GreyedAccount /> : null}
      </TabPanel>
    </DesktopPage>
  );
}

function LockedHub({
  profile,
  card,
  unlock
}: {
  profile: AccountProfile;
  card: boolean;
  unlock: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const cardHolder = isCardHolderProfile(profile);
  // A card's phone, without a dock: back to "Cards" from the header.
  const headerNavigation = useHeaderNavigation();
  const search = useLockedSearch(profile, card);
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<ViewInstance>(null);
  // "Help"'s settings only, on its page: the others are greyed, and none is on this screen.
  const select = usePhoneResult(null, () => undefined);
  // What the till shows anyway: the business's name, the display currency.
  const summaryOf = (rubric: OwnerRubric): string | undefined => {
    if (rubric === "identity") return profile.businessName;
    if (rubric === "billing" || (rubric === "display" && cardHolder)) return profile.currency;
    if (rubric === "help") return t("settings.support.contact");
    return undefined;
  };
  return (
    // The gutter inside the scroll view, as unlocked (OwnerSettings.tsx).
    <PosFrame title={t("settings.title")} leading={headerNavigation?.cards} flush="mobile">
      <SettingFocusProvider focus={null} scroll={scroll} content={content}>
        <DockScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.mobileBody}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          testID="settings-locked"
        >
          <View ref={content} collapsable={false} style={styles.column}>
            {search.searching ? null : <ShownProfileCard />}
            <PhoneSettingsSearch search={search} locked={lockedResult} onSelect={select}>
              <SettingsCard>
                <View style={styles.lockedCard}>
                  <UnlockBlock card={cardHolder || card} unlock={unlock} />
                </View>
              </SettingsCard>
              {cardHolder ? <LockedMerchantBlock /> : null}
              <SettingsEntries
                groups={ownerSections(cardHolder || card).map(({ key, rubrics }) => ({
                  key,
                  label: t(SECTION_LABELS[key]),
                  entries: rubrics.filter(shownInTillMode).map((rubric) => ({
                    key: rubric,
                    title: t(RUBRIC_LABELS[rubric]),
                    summary: summaryOf(rubric),
                    icon: RUBRIC_ICONS[rubric],
                    disabled: rubric !== "help",
                    onPress: () => {
                      if (rubric === "help") router.push("/settings/help");
                    },
                    testID: `settings-card-${rubric}`
                  }))
                }))}
              />
              <AppLockBlock profile={profile} />
              <View style={styles.push} />
              <MobileFooter>
                <GreyedLogout />
              </MobileFooter>
            </PhoneSettingsSearch>
          </View>
        </DockScrollView>
      </SettingFocusProvider>
    </PosFrame>
  );
}

/**
 * A phone's "Till mode" ("App locked" on a card's, which has no till): why the settings are
 * greyed, and "Unlock".
 */
function UnlockBlock({ card, unlock }: { card: boolean; unlock: () => void }) {
  const { t } = useTranslation();
  return (
    <SettingBlock
      title={t(card ? "settings.locked.titleCard" : "settings.locked.title")}
      description={t("settings.locked.body")}
    >
      <View style={styles.row}>
        <UnlockButton onPress={unlock} />
      </View>
    </SettingBlock>
  );
}

/** "Unlock", which asks the passkey (the shell's prompt: unlock-context.ts). */
function UnlockButton({ onPress }: { onPress: () => void }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const shell = useShellUnlock();
  return (
    <Button
      icon="lock-open"
      size="md"
      fullWidth={!desktop}
      loading={shell?.unlocking ?? false}
      disabled={shell === null || shell.preparing}
      onPress={onPress}
      testID="settings-unlock"
    >
      {t("settings.locked.unlock")}
    </Button>
  );
}

/**
 * "Ask for biometrics to unlock the app" (the apps only): this device's choice shown,
 * greyed, changed only unlocked (app-lock/preference.ts); a phone's row on sand, as the rubrics'.
 */
function AppLockBlock({ profile }: { profile: AccountProfile }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const appLock = useAppLockSwitch(profile, false);
  if (!appLock.visible) return null;
  return (
    <SettingBlock
      title={t("settings.unlock.section")}
      description={t("settings.unlock.description")}
    >
      <SettingsCard>
        <SettingsRow
          icon="fingerprint"
          label={t("settings.unlock.title")}
          caption={appLock.caption}
          trailing={appLock.control}
          disabled
          locked={!desktop}
          wrap
          testID="unlock-asks-row"
        />
      </SettingsCard>
    </SettingBlock>
  );
}

/** "Create my merchant profile", a card holder's: shown, greyed, the passkey opens it. */
function LockedMerchantBlock() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  return (
    <SettingBlock
      title={t("settings.merchant.section")}
      description={t("settings.merchant.description")}
    >
      <View style={styles.row}>
        <Button
          icon="store"
          size="md"
          fullWidth={!desktop}
          disabled
          onPress={() => undefined}
          testID="merchant-create"
        >
          {t("settings.merchant.create")}
        </Button>
      </View>
    </SettingBlock>
  );
}

/**
 * A computer's "Delete account" as unlocked (AccountActions, DeleteAccount.tsx), greyed. A
 * phone's is on the page of "Account", whose row is greyed.
 */
function GreyedAccount() {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <Button
        variant="destructive"
        size="md"
        icon="trash-can"
        fullWidth={false}
        disabled
        onPress={() => undefined}
        style={styles.desktopDelete}
        testID="delete-account"
      >
        {t("settings.delete.button")}
      </Button>
    </View>
  );
}

/**
 * A phone's "Log out" as unlocked, greyed: at the very bottom, under the rubrics. A computer's
 * title has "Unlock" at its right instead, where "Log out" is unlocked.
 */
function GreyedLogout() {
  const { t } = useTranslation();
  return (
    <Button
      variant="destructiveSolid"
      size="md"
      icon="arrow-right-from-bracket"
      fullWidth
      disabled
      onPress={() => undefined}
      testID="logout"
    >
      {t("settings.logout")}
    </Button>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  mobileBody: {
    flexGrow: 1,
    paddingTop: space[3],
    paddingBottom: space[6],
    paddingHorizontal: gutter
  },
  column: { ...PHONE_COLUMN, flexGrow: 1, gap: 26 },
  push: { flexGrow: 1 },
  // On the groups' card: the screen keeps their two backgrounds.
  lockedCard: { padding: 16 },
  row: { flexDirection: "row" },
  select: { maxWidth: 420 },
  desktopDelete: { minWidth: 260 }
});
