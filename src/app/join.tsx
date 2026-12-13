import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Logo } from "@/components/layout/Logo";
import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { BusinessMark } from "@/components/ui/BusinessMark";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Lead, ScreenTitle } from "@/components/ui/Heading";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { WaitingIndicator } from "@/components/ui/WaitingIndicator";
import { useUrlFragment } from "@/features/linking/useUrlFragment";
import { joinInNewSlot } from "@/features/profiles/add";
import { useImageUri } from "@/features/media/images";
import { InviteScanner, canScanInApp } from "@/features/team/InviteScanner";
import type { InvitePreview } from "@/features/team/member";
import { useJoin } from "@/features/team/useJoin";
import { useTerminalProfile } from "@/features/terminal/profile-cache";
import { MAX_PROFILE_SLOTS } from "@/config/profiles";
import { INVITE_PATH } from "@/config/team";
import { RelaunchRefusedError } from "@/features/profiles/guards";
import { logFailure } from "@/lib/log/log";
import { NewerProfilesError, TooManyProfilesError, deviceProfiles } from "@/lib/profiles/registry";
import { activeSlot } from "@/lib/profiles/slots";
import { currentRelays } from "@/lib/relays/current";
import { unionRelays } from "@/lib/relays/list";
import type { TerminalProfile } from "@/lib/terminal/model";
import { gutter, makeStyles, proseLineHeight, sans, tracked, type, useTheme } from "@/theme";

const SCANNER_SIZE = 260;
const BUSINESS_DISC_SIZE = 88;

/**
 * Joining a team: `/join#<id>.<key>`, the link of the QR code the owner
 * shows (src/lib/team/invite.ts), opened by the phone's camera, in the app (universal links) or in
 * the browser; or scanned and pasted here. Composed of the app's pieces. The
 * invitation is read and shown first, used only once the employee confirms.
 */
export default function JoinScreen() {
  const fragment = useUrlFragment();
  const profile = useTerminalProfile({ follow: false });
  const elsewhere = useJoinsElsewhere(profile, fragment);
  if (elsewhere.failure) return <JoinElsewhereFailed failure={elsewhere.failure} />;
  // Read from the device's storage: an instant. A team joined in a new profile: the app reloads.
  if (profile === undefined || elsewhere.joining) return <JoinLoading />;
  // Another link opened meanwhile starts afresh.
  return <Join key={fragment} fragment={fragment} />;
}

/** Why the invitation's profile could not be made (nothing changed). */
type ElsewhereFailure =
  | { kind: "limit" }
  | { kind: "refused"; reason: RelaunchRefusedError["reason"] }
  | { kind: "frozen" }
  | { kind: "failed" };

function elsewhereFailureOf(error: unknown): ElsewhereFailure {
  if (error instanceof TooManyProfilesError) return { kind: "limit" };
  if (error instanceof RelaunchRefusedError) return { kind: "refused", reason: error.reason };
  if (error instanceof NewerProfilesError) return { kind: "frozen" };
  return { kind: "failed" };
}

/**
 * Whether the invitation goes to a profile of its own (src/features/profiles/add.ts): the profile
 * shown takes payments already, or is the account's being made. The link is then noted for a new
 * slot, where the app reloads and opens it once; `failure` when it could not be.
 */
function useJoinsElsewhere(
  profile: TerminalProfile | null | undefined,
  fragment: string
): { joining: boolean; failure: ElsewhereFailure | null } {
  const joining =
    profile !== undefined &&
    (profile !== null ||
      deviceProfiles()?.slots.find((entry) => entry.slot === activeSlot())?.kind === "account");
  const asked = useRef(false);
  const [failure, setFailure] = useState<ElsewhereFailure | null>(null);
  useEffect(() => {
    if (!joining || asked.current) return;
    asked.current = true;
    joinInNewSlot(`${INVITE_PATH}${fragment}`).catch((error: unknown) => {
      if (!(error instanceof RelaunchRefusedError)) {
        logFailure("Joining a team in a new profile failed", error);
      }
      setFailure(elsewhereFailureOf(error));
    });
  }, [joining, fragment]);
  return { joining, failure };
}

/** The invitation's profile not made: why, and the way back to the profile shown. */
function JoinElsewhereFailed({ failure }: { failure: ElsewhereFailure }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [title, body] =
    failure.kind === "limit"
      ? [
          t("profiles.addScreen.limitTitle", { count: MAX_PROFILE_SLOTS }),
          t("profiles.addScreen.limitBody", { count: MAX_PROFILE_SLOTS })
        ]
      : failure.kind === "refused"
        ? [
            t(`profiles.refused.${failure.reason}Title`),
            t(`profiles.refused.${failure.reason}Body`)
          ]
        : failure.kind === "frozen"
          ? [t("profiles.refused.frozenTitle"), t("profiles.refused.frozenBody")]
          : [t("profiles.addScreen.failedTitle"), t("profiles.addScreen.failedBody")];
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));
  return (
    <View
      style={[
        styles.screen,
        styles.centred,
        { paddingTop: insets.top + 20, paddingBottom: Math.max(insets.bottom, 24) }
      ]}
      testID="join-elsewhere-failed"
    >
      <View style={[styles.column, styles.section, styles.failedColumn]}>
        <ScreenTitle>{t("team.join.title")}</ScreenTitle>
        <Callout tone="warning" title={title}>
          {body}
        </Callout>
        <Button variant="text" size="md" onPress={leave} testID="join-elsewhere-back">
          {t("common.back")}
        </Button>
      </View>
    </View>
  );
}

function JoinLoading() {
  const styles = useStyles();
  return (
    <View style={[styles.screen, styles.centred]} testID="join-elsewhere">
      <Spinner />
    </View>
  );
}

function Join({ fragment }: { fragment: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  const { state, submit, confirm, restart } = useJoin(fragment);

  useEffect(() => {
    // The point of sale replaces the whole history, as at the end of a sign-up (useFinishSignUp):
    // "back" must lead neither to this page nor to the welcome screen below it, whose "Log in"
    // would prepare the device as an account's own point of sale.
    if (state.phase !== "joined") return;
    router.dismissTo("/");
    router.replace("/pos");
  }, [state.phase, router]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace("/"));

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[
        styles.body,
        {
          paddingTop: insets.top + (desktop ? 40 : 20),
          paddingBottom: Math.max(insets.bottom, desktop ? 40 : 24)
        }
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.column}>
        <View style={styles.logo}>
          <Logo width={desktop ? 168 : 150} />
        </View>
        {(() => {
          switch (state.phase) {
            case "scan":
              return <Scan invalid={state.invalid} onSubmit={submit} onLeave={leave} />;
            case "checking":
            case "joined":
              return <Waiting label={t("team.join.checking")} />;
            case "joining":
              return <Waiting label={t("team.join.joining")} />;
            case "preview":
              return <Preview preview={state.preview} onConfirm={confirm} onCancel={restart} />;
            case "failed":
              return (
                <View style={styles.section}>
                  <ScreenTitle>{t("team.join.title")}</ScreenTitle>
                  <ErrorMessage testID="join-failure">
                    {t(`team.join.errors.${state.failure}`)}
                  </ErrorMessage>
                  <Button icon="qrcode" onPress={restart} testID="join-restart">
                    {t("team.join.scanAnother")}
                  </Button>
                  <Button variant="text" size="md" onPress={leave}>
                    {t("common.back")}
                  </Button>
                </View>
              );
          }
        })()}
      </View>
    </ScrollView>
  );
}

function Waiting({ label }: { label: string }) {
  const styles = useStyles();
  return (
    <View style={styles.waiting}>
      <Spinner testID="join-spinner" />
      <WaitingIndicator label={label} />
    </View>
  );
}

/** The scanner (where the platform has one), and a field for a link pasted. */
function Scan({
  invalid,
  onSubmit,
  onLeave
}: {
  invalid: boolean;
  onSubmit: (text: string) => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [link, setLink] = useState("");
  const scanning = canScanInApp();
  return (
    <View style={styles.section}>
      <ScreenTitle>{t("team.join.title")}</ScreenTitle>
      <Lead>{t(scanning ? "team.join.scanLead" : "team.join.cameraAppLead")}</Lead>
      {scanning ? <InviteScanner onScan={onSubmit} size={SCANNER_SIZE} /> : null}
      <TextField
        label={t("team.join.pasteLabel")}
        value={link}
        onChangeText={setLink}
        placeholder="https://…/join#…"
        icon="link"
        // The link holds the member's secret: Android's keyboards would learn it, but in a
        // password's field.
        keyboardType={Platform.OS === "android" ? "visible-password" : "default"}
        error={invalid ? t("team.join.errors.invalid") : null}
        testID="join-link"
      />
      <Button
        variant="secondary"
        size="md"
        onPress={() => onSubmit(link)}
        disabled={link.trim() === ""}
        testID="join-submit"
      >
        {t("common.continue")}
      </Button>
      <Button variant="text" size="md" onPress={onLeave}>
        {t("common.back")}
      </Button>
    </View>
  );
}

/** The team the invitation leads to, before the device joins it. */
function Preview({
  preview,
  onConfirm,
  onCancel
}: {
  preview: InvitePreview;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const { channel, link } = preview;
  const business = channel.profile.businessName;
  // The business's logo ("Settings"), read on the business's relays, those joinTeam publishes to:
  // the channel's and the link's (the logo is copied to a new list in the background after a
  // change of relays). This device's own list may not hold it. The shop's icon while it is read,
  // and without one.
  const logo = useImageUri(
    channel.profile.logo,
    unionRelays(channel.relays, link.relays ?? currentRelays())
  );
  return (
    <View style={styles.section}>
      <BusinessMark
        name={business}
        image={logo}
        size={BUSINESS_DISC_SIZE}
        style={styles.mark}
        testID="join"
      />
      <Text accessibilityRole="header" style={styles.business} testID="join-business">
        {business}
      </Text>
      <Text style={styles.as}>{t("team.join.as", { business, name: channel.name })}</Text>
      <View style={styles.notice}>
        <Icon
          name="circle-info"
          size={15}
          color={colors.text.secondary}
          style={styles.noticeIcon}
        />
        <Text style={styles.noticeText}>{t("team.join.rights", { business })}</Text>
      </View>
      <Button icon="user-plus" onPress={onConfirm} testID="join-confirm">
        {t("team.join.confirm")}
      </Button>
      <Button variant="text" size="md" onPress={onCancel} testID="join-cancel">
        {t("common.cancel")}
      </Button>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { flex: 1, backgroundColor: colors.background.app },
  centred: { alignItems: "center", justifyContent: "center" },
  body: { flexGrow: 1, alignItems: "center", paddingHorizontal: gutter },
  column: { width: 440, maxWidth: "100%", flexGrow: 1 },
  failedColumn: { flexGrow: 0, paddingHorizontal: gutter },
  logo: { alignItems: "center", marginBottom: 28 },
  section: { gap: 18 },
  waiting: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 20,
    paddingBottom: 80
  },
  mark: { alignSelf: "center" },
  business: {
    ...sans(700),
    fontSize: type.title,
    letterSpacing: tracked.title,
    color: colors.text.primary,
    textAlign: "center"
  },
  as: {
    ...sans(500),
    fontSize: type.body,
    lineHeight: type.body * 1.5,
    color: colors.text.secondary,
    textAlign: "center"
  },
  notice: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    paddingVertical: 15,
    paddingHorizontal: 17,
    backgroundColor: colors.background.subtle
  },
  noticeIcon: { marginTop: (proseLineHeight - 15 * 1.15) / 2 },
  noticeText: {
    ...sans(500),
    flex: 1,
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  }
}));
