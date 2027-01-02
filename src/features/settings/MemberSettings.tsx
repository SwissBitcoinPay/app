import { Redirect, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View, type ScrollViewInstance, type ViewInstance } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { Tabs } from "@/components/ui/Tabs";
import { Text } from "@/components/ui/Text";
import { useThemePreferenceChoice } from "@/features/appearance/theme-preference";
import { rememberImage, useImageUri } from "@/features/media/images";
import { pickSquareImage } from "@/features/media/pick-image";
import { DockScrollView } from "@/features/navigation/dock-area";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { ShownProfileCard } from "@/features/profiles/ShownProfileCard";
import { PrintingRubric, usePrintingSummary } from "@/features/receipt/PrintingSettings";
import { ReadOnlyRelays, useTestOnce } from "@/features/relays/RelaysEditor";
import { InstallSetting } from "@/features/install/InstallSetting";
import { useDeviceRelays } from "@/features/relays/device-relays";
import { SupportPanel } from "@/features/support/SupportSettings";
import { LeaveError, setOwnAvatar } from "@/features/team/member";
import { useBranding } from "@/features/terminal/branding";
import { PosFrame } from "@/features/terminal/PosFrame";
import { usePosProfile } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import { isMemberProfile, type MemberTerminalProfile } from "@/lib/terminal/model";
import { cardInset, gutter, makeStyles, radius, sans, space, type, useTheme } from "@/theme";

import { SettingBlock } from "./fields";
import { ThemeSetting, themeSummary } from "./ThemeSetting";
import {
  AvatarBusy,
  BusinessIdentity,
  DesktopPage,
  MobileFooter,
  PHONE_COLUMN,
  SettingsEntries,
  SettingsPage,
  TabPanel,
  TextAction,
  useSettingsFailure,
  useSettingsSaved
} from "./parts";
import { MEMBER_ICONS, MEMBER_LABELS, MEMBER_RUBRICS, type MemberRubric } from "./rubrics";
import { SettingAnchor, SettingFocusProvider, useFocusParam } from "./search/focus";
import {
  PhoneSettingsSearch,
  useDesktopResult,
  useDesktopSettingsSearch,
  useFocusRequest,
  usePhoneResult,
  useSettingsSearch
} from "./search/SettingsSearch";
import { leaveBusiness } from "./sign-out";

/*
 * "Settings" of an employee (laid out as the owner's: tabs on a computer, rows on a phone): the
 * business's logo and name, read only (a phone: the profile shown, which opens the profiles' list,
 * ShownProfileCard); the employee's photo, which it changes or removes, under
 * its name, which the owner set; the business's relays with their lights, read only; "Help";
 * "Leave the business" (in place of "Log out"), confirmed. A photo
 * is saved once a relay took the profile naming it: its loader
 * until then, then a notification says it is saved, or why not (the photo before back).
 */

export function MemberSettings({ profile }: { profile: MemberTerminalProfile }) {
  const desktop = useIsDesktop();
  return desktop ? <MemberDesktop profile={profile} /> : <MemberHub profile={profile} />;
}

function MemberDesktop({ profile }: { profile: MemberTerminalProfile }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<MemberRubric>("profile");
  const search = useSettingsSearch("member", null, profile);
  const [focus, request] = useFocusRequest();
  const select = useDesktopResult(
    null,
    (rubric) => {
      if (MEMBER_RUBRICS.includes(rubric as MemberRubric)) setTab(rubric as MemberRubric);
    },
    request
  );
  const { field, menu } = useDesktopSettingsSearch({ search, onSelect: select });
  return (
    <DesktopPage
      title={t("settings.title")}
      search={field}
      overlay={menu}
      focus={focus}
      tabs={
        <Tabs
          items={MEMBER_RUBRICS.map((rubric) => ({
            value: rubric,
            label: t(MEMBER_LABELS[rubric]),
            icon: MEMBER_ICONS[rubric],
            testID: `settings-tab-${rubric}`
          }))}
          value={tab}
          onChange={(rubric) => {
            search.setQuery("");
            request(null);
            setTab(rubric);
          }}
          label={t("settings.title")}
          testID="settings-tabs"
        />
      }
      testID="settings"
    >
      <TabPanel label={t(MEMBER_LABELS[tab])} testID={`settings-panel-${tab}`}>
        {tab === "profile" ? <MemberProfileRubric profile={profile} /> : null}
        {tab === "display" ? (
          <>
            <ThemeSetting />
            <InstallSetting />
          </>
        ) : null}
        {tab === "printing" ? <PrintingRubric /> : null}
        {tab === "network" ? <MemberNetworkRubric /> : null}
        {tab === "help" ? <SupportPanel /> : null}
        {tab === "account" ? <LeaveAction profile={profile} /> : null}
      </TabPanel>
    </DesktopPage>
  );
}

function MemberHub({ profile }: { profile: MemberTerminalProfile }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const relays = useDeviceRelays();
  const theme = useThemePreferenceChoice();
  const printing = usePrintingSummary();
  const search = useSettingsSearch("member", null, profile);
  const [focus, request] = useFocusRequest();
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<ViewInstance>(null);
  // "Leave the business": on this screen, the search emptied.
  const select = usePhoneResult(null, (anchor) => {
    search.setQuery("");
    request({ kind: "anchor", anchor });
  });
  return (
    // The gutter inside the scroll view: a block's glow spreads beyond its edges uncut.
    <PosFrame title={t("settings.title")} flush="mobile">
      <SettingFocusProvider focus={focus} scroll={scroll} content={content}>
        <DockScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.mobileBody}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          testID="settings"
        >
          <View ref={content} collapsable={false} style={styles.column}>
            {/* The business, its name: the profile shown. */}
            {search.searching ? null : <ShownProfileCard />}
            <PhoneSettingsSearch search={search} onSelect={select} onSearch={() => request(null)}>
              {/* One group, without a title: "Leave the business", its "Account", is the
                  screen's last button. */}
              <SettingsEntries
                groups={[
                  {
                    key: "app",
                    entries: [
                      {
                        key: "profile",
                        title: t(MEMBER_LABELS.profile),
                        summary: profile.memberName,
                        icon: MEMBER_ICONS.profile,
                        onPress: () => router.push("/settings/profile"),
                        testID: "settings-card-profile"
                      },
                      {
                        key: "display",
                        title: t(MEMBER_LABELS.display),
                        summary: themeSummary(t, theme),
                        icon: MEMBER_ICONS.display,
                        onPress: () => router.push("/settings/display"),
                        testID: "settings-card-display"
                      },
                      {
                        key: "printing",
                        title: t(MEMBER_LABELS.printing),
                        summary: printing,
                        icon: MEMBER_ICONS.printing,
                        onPress: () => router.push("/settings/printing"),
                        testID: "settings-card-printing"
                      },
                      {
                        key: "network",
                        title: t(MEMBER_LABELS.network),
                        summary: t("settings.relaysCount", { count: relays.length }),
                        icon: MEMBER_ICONS.network,
                        onPress: () => router.push("/settings/network"),
                        testID: "settings-card-network"
                      },
                      {
                        key: "help",
                        title: t(MEMBER_LABELS.help),
                        summary: t("settings.support.contact"),
                        icon: MEMBER_ICONS.help,
                        onPress: () => router.push("/settings/help"),
                        testID: "settings-card-help"
                      }
                    ]
                  }
                ]}
              />
              <View style={styles.push} />
              <MobileFooter>
                <LeaveAction profile={profile} />
              </MobileFooter>
            </PhoneSettingsSearch>
          </View>
        </DockScrollView>
      </SettingFocusProvider>
    </PosFrame>
  );
}

/** An employee's rubric on a phone: its page, opened from its row. */
export function MemberRubricScreen({
  rubric
}: {
  rubric: Exclude<MemberRubric, "help" | "account">;
}) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { profile } = usePosProfile();
  const focus = useFocusParam();
  if (desktop || !isMemberProfile(profile)) return <Redirect href="/settings" />;
  return (
    <SettingsPage title={t(MEMBER_LABELS[rubric])} focus={focus} testID={`settings-page-${rubric}`}>
      {rubric === "profile" ? <MemberProfileRubric profile={profile} /> : null}
      {rubric === "display" ? (
        <>
          <ThemeSetting />
          <InstallSetting />
        </>
      ) : null}
      {rubric === "printing" ? <PrintingRubric /> : null}
      {rubric === "network" ? <MemberNetworkRubric /> : null}
    </SettingsPage>
  );
}

/** "Your profile": the business, then the employee's photo, under its name set by the owner. */
function MemberProfileRubric({ profile }: { profile: MemberTerminalProfile }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const branding = useBranding(profile);
  // Read again once a photo is saved (branding.ts tells the screens).
  const photo = useImageUri(branding?.avatar ?? null);
  const hasPhoto = (branding?.avatar ?? null) !== null;
  // A photo being sent: the loader, and no other change meanwhile. Only then:
  // a sync of the channel writing the branding meanwhile makes the photo wait (withOwnBranding).
  const [busy, setBusy] = useState(false);

  const pick = async () => {
    if (busy) return;
    try {
      const bytes = await pickSquareImage();
      if (!bytes) return;
      setBusy(true);
      const avatar = await setOwnAvatar(bytes);
      if (avatar) rememberImage(avatar, bytes);
      saved("settings-photo", t("settings.photoSavedTitle"));
    } catch (error) {
      fail(error, "settings-photo");
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await setOwnAvatar(null);
      saved("settings-photo", t("settings.photoRemovedTitle"));
    } catch (error) {
      fail(error, "settings-photo");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* On a phone, "Settings" shows the business above the rubrics already. */}
      {desktop ? <BusinessIdentity profile={profile} size={64} /> : null}
      <SettingAnchor anchor="profile" style={[styles.card, desktop && styles.cardDesktop]}>
        <View style={styles.profileRow}>
          <View>
            <Avatar
              name={profile.memberName}
              image={photo}
              size={52}
              badge
              onPress={() => void pick()}
              disabled={busy}
              accessibilityLabel={hasPhoto ? t("settings.changePhoto") : t("settings.addPhoto")}
              testID="member-photo"
            />
            {busy ? <AvatarBusy size={52} /> : null}
          </View>
          <View style={styles.profileTexts}>
            <Text numberOfLines={1} style={styles.memberName} testID="member-name">
              {profile.memberName}
            </Text>
            <View style={styles.lockedName}>
              <Icon name="lock" size={10} color={colors.text.secondary} />
              <Text style={styles.lockedText}>{t("settings.nameLocked")}</Text>
            </View>
          </View>
        </View>
        <View style={styles.photoActions}>
          <TextAction
            label={hasPhoto ? t("settings.changePhoto") : t("settings.addPhoto")}
            icon={hasPhoto ? "camera" : "plus"}
            onPress={() => void pick()}
            disabled={busy}
            testID="pick-photo"
          />
          {hasPhoto ? (
            <TextAction
              label={t("settings.removePhoto")}
              onPress={() => void remove()}
              disabled={busy}
              testID="remove-photo"
            />
          ) : null}
        </View>
      </SettingAnchor>
    </>
  );
}

/** "Network": the business's relays with their lights, read only (the owner sets them). */
function MemberNetworkRubric() {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const relays = useDeviceRelays();
  useTestOnce(relays);
  return (
    <SettingBlock
      title={t("settings.relays")}
      description={t("settings.relaysDescription")}
      anchor="relays"
    >
      <ReadOnlyRelays relays={relays} style={styles.relays} testID="member-relays" />
      <View style={styles.locked}>
        <Icon name="lock" size={10} color={colors.text.secondary} />
        <Text style={styles.lockedText}>{t("settings.relaysLocked")}</Text>
      </View>
    </SettingBlock>
  );
}

/** "Leave the business", confirmed: its departure published, then the welcome screen. */
function LeaveAction({ profile }: { profile: MemberTerminalProfile }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const [confirming, setConfirming] = useState(false);
  // The departure being published (publishDeparture): the button waits, then the welcome screen.
  const [leaving, setLeaving] = useState(false);
  const leave = () => {
    setConfirming(false);
    if (leaving) return;
    setLeaving(true);
    leaveBusiness().catch((error: unknown) => {
      logFailure("Leaving the business failed", error);
      setLeaving(false);
      notify({
        tone: "error",
        title: t("settings.failedTitle"),
        body: t(
          error instanceof LeaveError
            ? "settings.errors.leaveUnreachable"
            : "settings.errors.leaveFailed"
        ),
        key: "settings"
      });
    });
  };
  const button = (
    <Button
      variant="destructiveSolid"
      size="md"
      icon="arrow-right-from-bracket"
      fullWidth={!desktop}
      onPress={() => setConfirming(true)}
      loading={leaving}
      style={desktop ? styles.leaveDesktop : undefined}
      testID="leave-business"
    >
      {t("settings.leave")}
    </Button>
  );
  return (
    <>
      {desktop ? (
        <SettingBlock
          title={t("settings.leave")}
          description={t("settings.leaveBody")}
          anchor="leave"
        >
          <View style={styles.leaveRow}>{button}</View>
        </SettingBlock>
      ) : (
        <SettingAnchor anchor="leave">{button}</SettingAnchor>
      )}
      <ConfirmDialog
        visible={confirming}
        title={t("settings.leaveTitle", { business: profile.businessName })}
        body={t("settings.leaveBody")}
        confirmLabel={t("settings.leave")}
        cancelLabel={t("settings.back")}
        onConfirm={leave}
        onCancel={() => setConfirming(false)}
        testID="leave-dialog"
        confirmTestID="leave-confirm"
      />
    </>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  scroll: { flex: 1 },
  mobileBody: {
    flexGrow: 1,
    paddingTop: space[3],
    paddingBottom: space[6],
    paddingHorizontal: gutter
  },
  column: { ...PHONE_COLUMN, flexGrow: 1, gap: 26 },
  push: { flexGrow: 1 },
  card: {
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    boxShadow: shadow.card,
    paddingHorizontal: cardInset
  },
  cardDesktop: { paddingHorizontal: 22 },
  profileRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    height: 84,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.subtle
  },
  profileTexts: { flex: 1, minWidth: 0, gap: 5 },
  memberName: {
    ...sans(700),
    fontSize: 16,
    color: colors.text.primary
  },
  locked: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 4 },
  lockedName: { flexDirection: "row", alignItems: "center", gap: 7 },
  lockedText: {
    ...sans(500),
    flexShrink: 1,
    fontSize: type.caption,
    color: colors.text.secondary
  },
  photoActions: { flexDirection: "row", alignItems: "center", gap: 22, height: 56 },
  relays: { paddingVertical: 10, paddingHorizontal: 18 },
  leaveRow: { flexDirection: "row" },
  leaveDesktop: { minWidth: 200 }
}));
