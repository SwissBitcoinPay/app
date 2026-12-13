import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { BusinessMark } from "@/components/ui/BusinessMark";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { MAX_PROFILE_SLOTS } from "@/config/profiles";
import { getAccountWalletId } from "@/features/account/session";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { SettingsGroup } from "@/features/settings/parts";
import { logFailure } from "@/lib/log/log";
import { TooManyProfilesError } from "@/lib/profiles/registry";
import type { MerchantSettings } from "@/lib/settings/merchant";
import type { SavedMembership } from "@/lib/team/saved-membership";
import { makeStyles, sans, type, useTheme } from "@/theme";

import { useDeviceProfiles } from "./lines";
import {
  RestoreError,
  membershipsOnDevice,
  pendingMembershipsOf,
  retryPendingMembership
} from "./memberships";

/**
 * What a kept profile's row says: on this device; waiting for it (opened by itself after a login
 * here, not yet: "Try again"), being opened; or on another device.
 */
type RowState = "here" | "pending" | "opening" | "elsewhere";

const ROW_HEIGHT = 68;
const MARK_SIZE = 36;

/**
 * "Businesses I work for", in the account's "Settings": the employee's profiles kept with the
 * account (src/features/profiles/memberships.ts). They come back by themselves once the account is
 * logged in on a device; each row says where it is, and offers to try again one that could not
 * come back yet. Nothing without any.
 */
export function SavedMembershipsBlock({ settings }: { settings: MerchantSettings }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const saved = settings.memberships;
  const profiles = useDeviceProfiles();
  const walletId = getAccountWalletId();
  const pending = walletId ? pendingMembershipsOf(walletId, profiles?.pendingMemberships) : null;
  const [here, setHere] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let alive = true;
    void membershipsOnDevice().then((onDevice) => {
      if (alive) setHere(new Set(onDevice.map((membership) => membership.team)));
    });
    return () => {
      alive = false;
    };
  }, [saved, profiles]);
  if (saved.length === 0 || here === null || !walletId) return null;
  const stateOf = (membership: SavedMembership): RowState => {
    if (here.has(membership.team)) return "here";
    if (!pending) return "elsewhere";
    // Every one after a login, until they were tried: being opened.
    if (pending.teams === null) return "opening";
    return pending.teams.includes(membership.team) ? "pending" : "elsewhere";
  };
  return (
    <View testID="saved-memberships">
      <SettingsGroup label={t("profiles.memberships.title")}>
        {saved.map((membership, index) => (
          <SavedRow
            key={membership.team}
            walletId={walletId}
            membership={membership}
            state={stateOf(membership)}
            separated={index < saved.length - 1}
          />
        ))}
      </SettingsGroup>
      <Text style={styles.note}>{t("profiles.memberships.note")}</Text>
    </View>
  );
}

function SavedRow({
  walletId,
  membership,
  state: shown,
  separated
}: {
  walletId: string;
  membership: SavedMembership;
  state: RowState;
  separated: boolean;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const { notify } = useNotifications();
  // "Try again" running.
  const [retrying, setRetrying] = useState(false);
  const state: RowState = retrying ? "opening" : shown;
  const retry = () => {
    setRetrying(true);
    retryPendingMembership(walletId, membership)
      .catch((error: unknown) => {
        logFailure("Opening a kept employee's profile again failed", error);
        // Ended meanwhile (removed, left, the business deleted): the account forgot it.
        const ended = error instanceof RestoreError && error.code === "inactive";
        notify({
          tone: "error",
          title: t("profiles.memberships.restoreFailedTitle", {
            business: membership.businessName
          }),
          body: ended
            ? t("profiles.memberships.endedBody")
            : error instanceof TooManyProfilesError
              ? t("profiles.memberships.fullBody", { count: MAX_PROFILE_SLOTS })
              : t("profiles.memberships.restoreFailedBody"),
          key: "membership-restore"
        });
      })
      .finally(() => setRetrying(false));
  };

  const status: { icon: IconName; color: string; label: string } =
    state === "here"
      ? { icon: "circle-check", color: colors.success.fg, label: t("profiles.memberships.here") }
      : state === "pending"
        ? {
            icon: "triangle-exclamation",
            color: colors.warning.fg,
            label: t("profiles.memberships.pending")
          }
        : state === "opening"
          ? {
              icon: "clock-regular",
              color: colors.text.secondary,
              label: t("profiles.memberships.checking")
            }
          : {
              icon: "mobile-screen-button",
              color: colors.text.secondary,
              label: t("profiles.memberships.elsewhere")
            };
  return (
    <View
      style={[styles.row, separated && styles.separated]}
      testID={`saved-membership-${membership.team.slice(0, 8)}`}
    >
      <BusinessMark name={membership.businessName} image={null} size={MARK_SIZE} />
      <View style={styles.texts}>
        <Text style={styles.name} numberOfLines={1}>
          {membership.businessName}
        </Text>
        <View style={styles.status}>
          <Icon name={status.icon} size={11} color={status.color} />
          <Text style={[styles.statusLabel, { color: status.color }]} numberOfLines={1}>
            {status.label}
          </Text>
        </View>
      </View>
      {state === "pending" ? (
        <Button
          variant="secondary"
          size="sm"
          fullWidth={false}
          onPress={retry}
          testID="saved-membership-retry"
        >
          {t("profiles.memberships.retry")}
        </Button>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: {
    minHeight: ROW_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16
  },
  separated: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  texts: { flex: 1, minWidth: 0 },
  name: { ...sans(600), fontSize: type.body, color: colors.text.primary },
  status: { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 3 },
  statusLabel: { ...sans(500), fontSize: type.caption },
  note: {
    ...sans(500),
    marginTop: 10,
    paddingHorizontal: 4,
    fontSize: type.caption,
    lineHeight: type.caption * 1.45,
    color: colors.text.secondary
  }
}));
