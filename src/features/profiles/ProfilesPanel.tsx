import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle
} from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion } from "react-native-reanimated";

import { Avatar } from "@/components/ui/Avatar";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/features/navigation/motion";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { useInvoiceWait } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import type { ProfileLine } from "@/lib/profiles/registry-format";
import {
  gutter,
  makeStyles,
  motion,
  palette,
  radius,
  sans,
  tracked,
  type,
  useTheme
} from "@/theme";

import { markProfilesHintDone } from "./hint";
import { lineName, lineRole } from "./line-text";
import { sameLine, useProfileList, type ProfileLineView } from "./lines";
import { ProfileMark } from "./ProfileMark";
import { showSwitching } from "./SwitchingScreen";
import { switchRefusal, switchToLine } from "./switch";

/** A row of the list: its mark, its name and role on two lines. */
const ROW_HEIGHT = 64;
const MARK_SIZE = 40;
/** Room kept above the tile, under the top of the window. */
const TOP_ROOM = 72;

/**
 * Where the tile goes: above the dock (mobile), at the bottom of the window as a sheet (a phone
 * without a dock: a card's, its safe area's `bottom` kept inside), or beside the side bar's block
 * (desktop).
 */
export type ProfilesPlacement =
  | { kind: "dock"; bottom: number }
  | { kind: "sheet"; bottom: number }
  | { kind: "sidebar"; left: number; bottom: number; width: number };

/**
 * The profiles' list, a white tile rising from the dock as the "More" panel does (the same motion:
 * MobileNavigation.tsx), from the window's bottom on a phone without a dock, or beside the side
 * bar's block on a desktop. Its businesses (the
 * account's, then those the device works for), its cards ("Organise" from two), then "Add a
 * profile". The profile shown is checked. Choosing another within the slot shown opens it at once;
 * in another slot, the app reloads in it, the switching screen meanwhile (SwitchingScreen), unless
 * a sale or a card's payment is under way (switch.ts): told, the tile stays open. Its first
 * opening ends the hint "Your cards are here" on this device (hint.ts).
 */
export function ProfilesPanel({
  open,
  placement,
  onClose,
  onOrganize,
  organizeLocked = false,
  top = null
}: {
  open: boolean;
  placement: ProfilesPlacement;
  onClose: () => void;
  /** "Organise" (two cards or more), null without it. */
  onOrganize: (() => void) | null;
  /** "Organise" asks the passkey first (CardOrganizer.tsx): a padlock says so. */
  organizeLocked?: boolean;
  /**
   * Shown above the list (a phone's dock without "More": the previews of the new features,
   * src/features/feature-previews/PreviewPhone.tsx).
   */
  top?: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const { height: windowHeight } = useWindowDimensions();
  const shown = useEased(open ? 1 : 0, { duration: motion.navPanel });
  const [mounted, setMounted] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  const [round, setRound] = useState(0);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setMounted(true);
      setRound(round + 1);
    }
  }
  useEffect(() => {
    if (open || !mounted) return;
    const timer = setTimeout(() => setMounted(false), motion.navPanel);
    return () => clearTimeout(timer);
  }, [open, mounted]);
  useEffect(() => {
    if (open) markProfilesHintDone();
  }, [open]);

  // Android's back button and the web's Escape close it, as "More".
  useEffect(() => {
    if (!open) return;
    const close = () => {
      onClose();
      return true;
    };
    const subscription = BackHandler.addEventListener("hardwareBackPress", close);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    if (Platform.OS === "web" && typeof document !== "undefined") {
      document.addEventListener("keydown", onKey);
    }
    return () => {
      subscription.remove();
      if (Platform.OS === "web" && typeof document !== "undefined") {
        document.removeEventListener("keydown", onKey);
      }
    };
  }, [open, onClose]);

  const scrimStyle = useAnimatedStyle(() => ({ opacity: shown.get() }));
  // As "More" (MobileNavigation.tsx, MorePanel): rising 14 px while it grows from 97 %, faded in;
  // with Reduce Motion, it only fades.
  const cardStyle = useAnimatedStyle(
    () => ({
      opacity: shown.get(),
      transform: reduceMotion
        ? []
        : [{ translateY: (1 - shown.get()) * 14 }, { scale: 0.97 + shown.get() * 0.03 }]
    }),
    [reduceMotion]
  );

  if (!mounted) return null;
  const place: StyleProp<ViewStyle> =
    placement.kind === "dock"
      ? { left: gutter, right: gutter, bottom: placement.bottom }
      : placement.kind === "sheet"
        ? [styles.sheet, { paddingBottom: placement.bottom }]
        : { left: placement.left, bottom: placement.bottom, width: placement.width };
  const maxHeight = Math.max(
    ROW_HEIGHT * 3,
    windowHeight - (placement.kind === "sheet" ? 0 : placement.bottom) - TOP_ROOM
  );
  return (
    <>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          placement.kind === "sidebar" ? null : styles.scrim,
          { pointerEvents: open ? "auto" : "none" },
          scrimStyle
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          accessibilityLabel={t("navigation.close")}
          onPress={onClose}
          testID="profiles-scrim"
        />
      </Animated.View>
      <Animated.View
        style={[
          styles.card,
          place,
          { maxHeight, pointerEvents: open ? "auto" : "none" },
          cardStyle
        ]}
        testID="profiles-panel"
      >
        <ProfilesBody
          key={round}
          round={round}
          onClose={onClose}
          onOrganize={onOrganize}
          organizeLocked={organizeLocked}
          top={top}
        />
      </Animated.View>
    </>
  );
}

/** The tile's content: fetched anew at each opening (`round`). */
function ProfilesBody({
  round,
  onClose,
  onOrganize,
  organizeLocked,
  top
}: {
  round: number;
  onClose: () => void;
  onOrganize: (() => void) | null;
  organizeLocked: boolean;
  top: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const router = useRouter();
  const { notify } = useNotifications();
  const invoiceWait = useInvoiceWait();
  const list = useProfileList(round);
  if (!list) return <View style={styles.loading} />;

  const choose = (line: ProfileLineView) => {
    if (list.active && sameLine(list.active.line, line.line)) {
      onClose();
      return;
    }
    const refusal = list.frozen ? "frozen" : switchRefusal(line.line, { invoiceWait });
    if (refusal) {
      notify({
        tone: "error",
        title: t(`profiles.refused.${refusal}Title`),
        body: t(`profiles.refused.${refusal}Body`),
        key: "profile-switch"
      });
      return;
    }
    onClose();
    const target: ProfileLine = line.line;
    const reloads = list.active?.line.slot !== target.slot;
    if (reloads) showSwitching(line);
    void switchToLine(target).then(
      (result) => {
        if (result === "same")
          router.navigate(target.cardId === null && line.kind !== "addCard" ? "/pos" : "/cards");
      },
      (error: unknown) => {
        logFailure("Switching profiles failed", error);
        showSwitching(null);
        notify({
          tone: "error",
          title: t("profiles.refused.failedTitle"),
          body: t("profiles.refused.failedBody"),
          key: "profile-switch"
        });
      }
    );
  };

  const businesses = list.lines.filter(
    (line) => line.kind === "business" || line.kind === "member"
  );
  const cards = list.lines.filter((line) => line.kind === "card" || line.kind === "addCard");
  const organizable =
    onOrganize !== null && cards.filter((line) => line.kind === "card").length >= 2;
  return (
    <>
      <ScrollView bounces={false} contentContainerStyle={styles.body}>
        {top}
        <Text accessibilityRole="header" style={styles.title}>
          {t("profiles.title")}
        </Text>
        {businesses.length > 0 ? (
          <Group label={t("profiles.groups.businesses")}>
            {businesses.map((line) => (
              <ProfileRow
                key={`${line.line.slot}:${line.line.cardId ?? ""}`}
                line={line}
                active={!!list.active && sameLine(list.active.line, line.line)}
                onPress={() => choose(line)}
              />
            ))}
          </Group>
        ) : null}
        {cards.length > 0 ? (
          <Group
            label={t("profiles.groups.cards")}
            action={
              organizable ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    organizeLocked
                      ? t("navigation.lock.lockedLabel", { name: t("profiles.organize") })
                      : t("profiles.organize")
                  }
                  onPress={() => {
                    onClose();
                    onOrganize?.();
                  }}
                  style={styles.organize}
                  testID="profiles-organize"
                >
                  <Icon name="arrows-up-down" size={12} color={colors.button.text.label} />
                  <Text style={styles.organizeLabel}>{t("profiles.organize")}</Text>
                  {/* The account is not open here: its passkey is asked first. */}
                  {organizeLocked ? (
                    <View testID="profiles-organize-lock">
                      <Icon name="lock" size={10} color={colors.button.text.label} />
                    </View>
                  ) : null}
                </Pressable>
              ) : null
            }
          >
            {cards.map((line) => (
              <ProfileRow
                key={`${line.line.slot}:${line.line.cardId ?? ""}`}
                line={line}
                active={!!list.active && sameLine(list.active.line, line.line)}
                onPress={() => choose(line)}
              />
            ))}
          </Group>
        ) : null}
        <View style={styles.divider} />
        <ListRow
          inset={16}
          accessibilityRole="button"
          accessibilityLabel={t("profiles.add")}
          accessibilityHint={t("profiles.addHint")}
          onPress={() => {
            onClose();
            router.push("/profiles/add");
          }}
          style={styles.row}
          containerStyle={styles.rowContainer}
          testID="profiles-add"
        >
          <Avatar name="+" image={null} size={MARK_SIZE} tone="pending" />
          <View style={styles.texts}>
            <Text style={[styles.name, styles.addName]} numberOfLines={1}>
              {t("profiles.add")}
            </Text>
            <Text style={styles.role} numberOfLines={1}>
              {t("profiles.addHint")}
            </Text>
          </View>
        </ListRow>
      </ScrollView>
    </>
  );
}

function Group({
  label,
  action,
  children
}: {
  label: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <Text style={styles.groupLabel} accessibilityRole="header">
          {label}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

function ProfileRow({
  line,
  active,
  onPress
}: {
  line: ProfileLineView;
  active: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const name = lineName(line, t);
  const role = lineRole(line, t);
  return (
    <ListRow
      inset={16}
      accessibilityRole="button"
      accessibilityLabel={active ? t("profiles.current", { name, role }) : `${name}, ${role}`}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={styles.row}
      containerStyle={[styles.rowContainer, active && { backgroundColor: colors.background.app }]}
      testID={`profiles-line-${line.line.slot}-${line.line.cardId ?? line.kind}`}
    >
      <ProfileMark line={line} size={MARK_SIZE} />
      <View style={styles.texts}>
        <Text style={styles.name} numberOfLines={1}>
          {name}
        </Text>
        <Text style={styles.role} numberOfLines={1}>
          {role}
        </Text>
      </View>
      {active ? (
        <View style={styles.check} testID="profiles-check">
          <Icon name="check" size={12} color={palette.white} />
        </View>
      ) : null}
    </ListRow>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  scrim: { backgroundColor: colors.scrim },
  card: {
    position: "absolute",
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card,
    overflow: "hidden"
  },
  // From the window's edges, its top corners a sheet's.
  sheet: {
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 0,
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet
  },
  loading: { height: ROW_HEIGHT * 3 },
  body: { paddingVertical: 16 },
  title: {
    ...sans(700),
    paddingHorizontal: 20,
    fontSize: type.title,
    letterSpacing: tracked.title,
    color: colors.text.primary
  },
  group: { marginTop: 14 },
  groupHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    marginBottom: 6
  },
  groupLabel: {
    ...sans(600),
    fontSize: type.overline,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.text.secondary
  },
  organize: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 32 },
  organizeLabel: {
    ...sans(700),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.button.text.label
  },
  rowContainer: { paddingHorizontal: 20 },
  row: { height: ROW_HEIGHT, flexDirection: "row", alignItems: "center", gap: 14 },
  texts: { flex: 1, minWidth: 0 },
  name: { ...sans(600), fontSize: type.body, color: colors.text.primary },
  addName: { color: colors.button.text.label },
  role: { ...sans(500), marginTop: 2, fontSize: type.caption, color: colors.text.secondary },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.orange
  },
  divider: {
    height: 1,
    marginHorizontal: 20,
    marginTop: 8,
    backgroundColor: colors.border.subtle
  }
}));
