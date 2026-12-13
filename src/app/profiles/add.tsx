import { useRouter } from "expo-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Icon, type IconName } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { ListRow } from "@/components/ui/ListRow";
import { Text } from "@/components/ui/Text";
import { MAX_PROFILE_SLOTS } from "@/config/profiles";
import { AddCardDialog } from "@/features/card/AddCardDialog";
import { addCardHref } from "@/features/card/add-card-href";
import { BoltCardAppSheet } from "@/features/card/BoltCardAppSheet";
import { readsCards, useReadsCards } from "@/features/card/useReadsCards";
import { accountUnlocked } from "@/features/navigation/lock";
import {
  NotificationsProvider,
  useNotifications
} from "@/features/notifications/NotificationsProvider";
import { addCardFrom, addEntriesOf, addProfile, type AddEntry } from "@/features/profiles/add";
import { RelaunchRefusedError } from "@/features/profiles/guards";
import { useProfileList } from "@/features/profiles/lines";
import { leaveEmptySlot } from "@/features/profiles/remove";
import { useTerminalProfile } from "@/features/terminal/profile-cache";
import { logFailure } from "@/lib/log/log";
import { TooManyProfilesError } from "@/lib/profiles/registry";
import { isMemberProfile } from "@/lib/terminal/model";
import {
  cardInset,
  gutter,
  makeStyles,
  radius,
  sans,
  tracking,
  TITLE_EM,
  type,
  useTheme
} from "@/theme";

/** The title's size, as the welcome screen's steps. */
const TITLE_SIZE = 26;
const ROW_HEIGHT = 68;

/**
 * "Add a profile", from the profiles' list (src/features/profiles/ProfilesPanel.tsx) or at launch
 * in a profile being added and left (src/app/index.tsx): what one may add, as the welcome screen's
 * "I already have". Always an invitation; a card for the device's account; on a device without an
 * account (an employee's phone), the account's own ways in, "Create my account" first. Past
 * MAX_PROFILE_SLOTS, it says so, its rows disabled. "Back" leads back to the profile shown, or,
 * in a profile being added, to the one shown before (its slot goes).
 *
 * A card is programmed by a phone that reads it (useReadsCards.ts): on a device that reads none
 * (the web app, an iPad), its row says so, and nothing it cannot finish starts here. A card for the
 * account: "Add a card" over this screen (AddCardDialog.tsx) while the account is not open in the
 * profile shown, which "Cards" would need (till mode leads back to the till, an employee's profile
 * would reload in the account's); open there, "Cards" and its dialog, which follows the card
 * added. Without an account: the app's stores (BoltCardAppSheet.tsx), no account's slot made.
 */
export default function AddProfileScreen() {
  return (
    <NotificationsProvider>
      <AddProfile />
    </NotificationsProvider>
  );
}

function AddProfile() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const profile = useTerminalProfile({ follow: false });
  const list = useProfileList();
  const reads = useReadsCards();
  const [busy, setBusy] = useState(false);
  // What shows over this screen on a device that reads no card (above).
  const [shown, setShown] = useState<"addCard" | "boltCard" | null>(null);
  // In a profile being added (its slot holds none): "Back" goes back to the profile before it.
  const empty = profile === null;
  const back = () => {
    if (empty) {
      leaveEmptySlot().catch((error: unknown) => {
        logFailure("Leaving a profile being added failed", error);
      });
    } else if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const failed = (error: unknown) => {
    setBusy(false);
    // A sale or a card's payment under way: nothing changed, the user finishes it first.
    if (error instanceof RelaunchRefusedError) {
      notify({
        tone: "warning",
        title: t(`profiles.refused.${error.reason}Title`),
        body: t(`profiles.refused.${error.reason}Body`),
        key: "profile-add"
      });
      return;
    }
    logFailure("Adding a profile failed", error);
    notify({
      tone: "error",
      title: t("profiles.addScreen.failedTitle"),
      body: t(
        error instanceof TooManyProfilesError
          ? "profiles.addScreen.limitTitle"
          : "profiles.addScreen.failedBody",
        { count: MAX_PROFILE_SLOTS }
      ),
      key: "profile-add"
    });
  };
  // The account open in the profile shown: its own, unlocked by its passkey (lock.ts).
  const accountOpenHere = () =>
    !!profile && !isMemberProfile(profile) && accountUnlocked(profile.walletId);
  const addCard = () => {
    addCardFrom().then((where) => {
      if (where === "here") {
        setBusy(false);
        router.replace(addCardHref());
      } else if (where === "noAccount") void addProfile("boltCard").catch(failed);
    }, failed);
  };
  const take = (entry: AddEntry) => {
    if (busy) return;
    // A profile being added already: its own step here, nothing to make.
    if (empty && entry === "join") {
      router.push("/join");
      return;
    }
    setBusy(true);
    if (entry === "addCard" || entry === "boltCard") {
      // Known at once after the first ask (the web app: at once); never rejects.
      void readsCards().then((present) => {
        if (present || (entry === "addCard" && accountOpenHere())) {
          if (entry === "addCard") addCard();
          else addProfile(entry).catch(failed);
          return;
        }
        setBusy(false);
        setShown(entry);
      });
      return;
    }
    addProfile(entry).catch(failed);
  };

  if (profile === undefined || !list) return <View style={styles.screen} />;
  const entries = addEntriesOf(list.hasAccount);
  const full = list.full;
  // A card of the account takes no slot: added on a full device too.
  const disabledOf = (entry: AddEntry) => busy || list.frozen || (full && entry !== "addCard");
  const rows: { entry: AddEntry; icon: IconName; title: string; action: string }[] = entries
    .filter((entry): entry is Exclude<AddEntry, "create"> => entry !== "create")
    .map((entry) => {
      switch (entry) {
        case "join":
          return {
            entry,
            icon: "qrcode",
            title: t("profiles.addScreen.invitation"),
            action: t("profiles.addScreen.join")
          };
        case "logIn":
          return {
            entry,
            icon: "key",
            title: t("profiles.addScreen.account"),
            action: t("profiles.addScreen.logIn")
          };
        // A device that reads no card says where a card is added (as long as it is not known,
        // the app's words).
        case "boltCard":
          return {
            entry,
            icon: "credit-card",
            title: t("profiles.addScreen.boltCard"),
            action: t(
              reads === false ? "profiles.addScreen.onPhone" : "profiles.addScreen.manageBoltCard"
            )
          };
        case "addCard":
          return {
            entry,
            icon: "credit-card",
            title: t("profiles.addScreen.boltCard"),
            action: t(reads === false ? "profiles.addScreen.onPhone" : "profiles.addScreen.addCard")
          };
      }
    });
  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top }]}>
        <View style={styles.headerSide}>
          <IconButton
            icon="arrow-left"
            label={t("profiles.addScreen.back")}
            overhang="left"
            onPress={back}
            testID="add-profile-back"
          />
        </View>
        <Text numberOfLines={1} style={styles.headerTitle}>
          {t("profiles.addScreen.title")}
        </Text>
        <View style={styles.headerSide} />
      </View>
      <ScrollView
        contentContainerStyle={[
          styles.body,
          desktop && styles.bodyDesktop,
          { paddingBottom: Math.max(insets.bottom, 24) }
        ]}
      >
        <View style={styles.column}>
          <Text accessibilityRole="header" style={styles.title}>
            {t("profiles.addScreen.title")}
          </Text>
          <Text style={styles.lead}>{t("profiles.addScreen.lead")}</Text>
          {full ? (
            <View style={styles.callout}>
              <Callout
                tone="warning"
                title={t("profiles.addScreen.limitTitle", { count: MAX_PROFILE_SLOTS })}
                testID="add-profile-limit"
              >
                {t("profiles.addScreen.limitBody", { count: MAX_PROFILE_SLOTS })}
              </Callout>
            </View>
          ) : null}
          <View style={styles.card}>
            {rows.map(({ entry, icon, title, action }, index) => {
              const disabled = disabledOf(entry);
              return (
                <ListRow
                  key={entry}
                  inset={cardInset}
                  cornerRadius={radius.lg}
                  accessibilityRole="button"
                  accessibilityLabel={`${title}, ${action}`}
                  accessibilityState={{ disabled }}
                  disabled={disabled}
                  onPress={() => take(entry)}
                  style={styles.row}
                  testID={`add-profile-${entry}`}
                >
                  <View style={styles.disc}>
                    <Icon
                      name={icon}
                      size={16}
                      color={disabled ? colors.text.secondary : colors.text.primary}
                    />
                  </View>
                  <View style={[styles.rowBody, index > 0 && styles.rowSeparated]}>
                    <View style={styles.rowTexts}>
                      <Text style={[styles.rowTitle, disabled && styles.disabledText]}>
                        {title}
                      </Text>
                      <Text style={[styles.rowAction, disabled && styles.disabledText]}>
                        {action}
                      </Text>
                    </View>
                    <Icon name="chevron-right" size={12} color={colors.text.tertiary} />
                  </View>
                </ListRow>
              );
            })}
          </View>
          {entries.includes("create") ? (
            <>
              <Button
                icon="user-plus"
                onPress={() => take("create")}
                disabled={disabledOf("create")}
                style={styles.create}
                testID="add-profile-create"
              >
                {t("profiles.addScreen.create")}
              </Button>
              <Text style={styles.oneAccount}>{t("profiles.addScreen.oneAccount")}</Text>
            </>
          ) : null}
        </View>
      </ScrollView>
      {/* The account closed here: its cards cannot be read, the card added is not followed. */}
      <AddCardDialog visible={shown === "addCard"} onClose={() => setShown(null)} follow={false} />
      <BoltCardAppSheet visible={shown === "boltCard"} onClose={() => setShown(null)} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  screen: { flex: 1, backgroundColor: colors.background.app },
  header: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 64,
    paddingHorizontal: gutter
  },
  headerSide: { width: 44 },
  headerTitle: {
    flex: 1,
    ...sans(600),
    fontSize: type.body,
    textAlign: "center",
    color: colors.text.secondary
  },
  body: { paddingHorizontal: gutter, paddingTop: 12 },
  bodyDesktop: { alignItems: "center", paddingTop: 40 },
  column: { width: "100%", maxWidth: 480 },
  title: {
    ...sans(700),
    fontSize: TITLE_SIZE,
    letterSpacing: tracking(TITLE_EM, TITLE_SIZE),
    color: colors.text.primary
  },
  lead: {
    ...sans(500),
    marginTop: 8,
    fontSize: type.prose,
    lineHeight: type.prose * 1.5,
    color: colors.text.secondary
  },
  callout: { marginTop: 20 },
  card: {
    marginTop: 24,
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card,
    overflow: "hidden"
  },
  row: { minHeight: ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: 14 },
  disc: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  },
  rowBody: {
    flex: 1,
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 12
  },
  rowSeparated: { borderTopWidth: 1, borderTopColor: colors.border.subtle },
  rowTexts: { flex: 1, minWidth: 0, paddingVertical: 12 },
  rowTitle: { ...sans(700), fontSize: type.body, color: colors.text.primary },
  rowAction: { ...sans(600), marginTop: 2, fontSize: type.label, color: colors.text.accent },
  disabledText: { color: colors.text.secondary },
  create: { marginTop: 24 },
  oneAccount: {
    ...sans(500),
    marginTop: 10,
    fontSize: type.caption,
    textAlign: "center",
    color: colors.text.secondary
  }
}));
