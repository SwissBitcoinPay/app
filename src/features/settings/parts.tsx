import { Stack, useRouter } from "expo-router";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, Pressable, View, type ViewInstance, type ViewStyle } from "react-native";
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewRef
} from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LegalLinks } from "@/components/LegalLinks";
import { Avatar } from "@/components/ui/Avatar";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { useHover } from "@/components/ui/useHover";
import { VersionLabel } from "@/components/VersionLabel";
import { OtherAccountError } from "@/features/account/session";
import { toUnlockFailure, unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import { useImageUri } from "@/features/media/images";
import { PickImageError } from "@/features/media/pick-image";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { relaysAtFault } from "@/features/relays/relays-at-fault";
import { AvatarError } from "@/features/team/member";
import { TeamError } from "@/features/team/owner";
import { useBranding } from "@/features/terminal/branding";
import { POS_COLUMN_WIDTH, PosFrame } from "@/features/terminal/PosFrame";
import { PasskeyError } from "@/lib/breez/errors";
import { getDeviceLocale } from "@/lib/locale/device";
import { logFailure } from "@/lib/log/log";
import type { TerminalProfile } from "@/lib/terminal/model";
import type { TextRange } from "@/lib/text/fold";
import {
  cardInset,
  gutter,
  makeStyles,
  radius,
  sans,
  space,
  stroke,
  TITLE_EM,
  tracked,
  tracking,
  type,
  useTheme
} from "@/theme";

import { SettingsError } from "./account-settings";
import { SettingFocusProvider, type SettingFocus } from "./search/focus";

/*
 * The pieces of the screens "Settings": on a phone, the rubrics as rows of white cards, grouped by
 * theme, each opening its page of settings (SettingsEntries); on a computer, tabs over a column of
 * settings. Rows of a white card (SettingsRow) inside them.
 */

/**
 * Mobile: the screen's last button ("Log out", "Leave the business"), then the terms and the
 * privacy policy (LegalLinks) and the version chip under them (VersionLabel), as on the welcome
 * screen: every account's "Settings" reaches them, till mode's included. Desktop shows them in
 * the side bar.
 */
export function MobileFooter({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.footer}>
      {children}
      {/* The links' touch height (44 px) parts them from the chip. */}
      <View>
        <LegalLinks testID="settings-legal" />
        <VersionLabel style={styles.version} testID="settings-version" />
      </View>
    </View>
  );
}

/** The device's locale, for numbers and percentages (never the UI language). */
export function useLanguageTag(): string {
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  return languageTag;
}

/**
 * Mobile: the column of "Settings"' first screen, inside the screen's gutter: centred, no wider
 * than the point of sale's (PosFrame's `posColumn`), so that a tablet held upright has no rows
 * across its whole width.
 */
export const PHONE_COLUMN: ViewStyle = {
  alignSelf: "center",
  width: "100%",
  maxWidth: POS_COLUMN_WIDTH
};

/** Mobile: a group's label ("Payments"), then its card. */
export function SettingsGroup({ label, children }: { label: string; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={styles.groupLabel}>
        {label}
      </Text>
      <View style={styles.card}>{children}</View>
    </View>
  );
}

/**
 * A group's card without its label (rows of a panel, "Cards"). `outlined`: ringed rather than
 * raised, on a dialog's white (as OptionCard's `outlined`): a raised white card does not lift off
 * white, and a scrolling dialog clips its shadow.
 */
export function SettingsCard({
  outlined = false,
  testID,
  children
}: {
  outlined?: boolean;
  testID?: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.card, outlined && styles.cardOutlined]} testID={testID}>
      {children}
    </View>
  );
}

/** Mobile: the label of a group whose content is not a card (a read-only list). */
export function GroupLabel({ children }: { children: string }) {
  const styles = useStyles();
  return (
    <Text accessibilityRole="header" style={styles.groupLabel}>
      {children}
    </Text>
  );
}

/**
 * Mobile: one row of a group's card: its icon, its label (and caption), then its value and a
 * chevron when it opens something, or a control of its own (`trailing`: a switch waits in its knob,
 * Switch's `loading`). `disabled` (till mode: LockedSettings.tsx), greyed, opening nothing.
 * `locked`: disabled, the whole row on sand across its card, its separator kept (a phone's till
 * mode: disabled is sand, never opacity).
 * `entry`: a rubric's entry of a phone's "Settings" (SettingsEntries): read as one button named by
 * its label and its caption, a disabled one too.
 * `wrap`: its label and caption whole, on several lines, the row as tall as they need.
 * `captionWarning`: the caption is a warning, the yellow triangle at its left (as CardRows' caption
 * warning), on its first line.
 * `danger`: an action that takes something away ("Disconnect Stripe"), its icon and label in red.
 */
export function SettingsRow({
  icon,
  label,
  caption,
  captionWarning = false,
  value,
  trailing,
  onPress,
  disabled = false,
  locked = false,
  entry = false,
  wrap = false,
  separated = false,
  danger = false,
  highlights,
  accessibleLabel,
  testID
}: {
  icon: IconName;
  label: string;
  /** Parts of `label` in umber (a search's matches): a screen reader still says `label`. */
  highlights?: readonly TextRange[];
  caption?: string;
  captionWarning?: boolean;
  value?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  locked?: boolean;
  entry?: boolean;
  wrap?: boolean;
  separated?: boolean;
  danger?: boolean;
  /** What a screen reader says for `label` when the row reads as one (disabled), if it differs. */
  accessibleLabel?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const off = disabled || locked;
  const content = (
    <>
      <View style={styles.rowIcon}>
        <Icon
          name={icon}
          size={icon === "bitcoin" ? 15 : 14}
          color={off ? colors.text.tertiary : danger ? colors.danger.fg : colors.text.secondary}
        />
      </View>
      <View style={styles.rowTexts}>
        <Text
          numberOfLines={wrap ? undefined : 1}
          style={[styles.rowLabel, danger && styles.rowLabelDanger, off && styles.rowLabelDisabled]}
        >
          {highlights && highlights.length > 0
            ? highlighted(label, highlights, off ? colors.text.disabled : colors.text.accent)
            : label}
        </Text>
        {caption && captionWarning ? (
          <View style={styles.rowCaptionLine}>
            <View style={styles.rowCaptionIcon} testID={testID && `${testID}-warning`}>
              <Icon name="triangle-exclamation" size={11} color={colors.warning.solid} />
            </View>
            <Text
              numberOfLines={wrap ? undefined : 1}
              style={[styles.rowCaption, styles.rowCaptionWarned]}
            >
              {caption}
            </Text>
          </View>
        ) : caption ? (
          <Text numberOfLines={wrap ? undefined : 1} style={styles.rowCaption}>
            {caption}
          </Text>
        ) : null}
      </View>
      {value !== undefined ? (
        <Text numberOfLines={1} style={styles.rowValue}>
          {value}
        </Text>
      ) : null}
      {trailing}
      {onPress && !off ? (
        <Icon name="chevron-right" size={12} color={colors.text.tertiary} />
      ) : null}
    </>
  );
  const style = [
    styles.row,
    caption ? styles.rowTall : null,
    wrap && styles.rowWrap,
    separated && styles.separated
  ];
  if (!onPress || off) {
    return (
      <View
        style={[styles.rowInset, locked && styles.rowLocked]}
        accessible={off}
        accessibilityRole={off && entry ? "button" : undefined}
        // Read as one: its value and caption too (the till's "Ask for biometrics…" says by
        // its caption whether it is on, its switch out of reach).
        accessibilityLabel={
          off
            ? [accessibleLabel ?? label, value, caption].filter((text) => text).join(", ")
            : undefined
        }
        accessibilityState={off ? { disabled: true } : undefined}
        testID={testID}
      >
        <View style={style}>{content}</View>
      </View>
    );
  }
  return (
    <ListRow
      inset={cardInset}
      cornerRadius={radius.lg}
      accessibilityRole="button"
      accessibilityLabel={[label, value, entry ? caption : undefined]
        .filter((text) => text)
        .join(", ")}
      onPress={onPress}
      style={style}
      testID={testID}
    >
      {content}
    </ListRow>
  );
}

/** `label` cut at `ranges`, those parts in `color` (nested texts: one line, as one text). */
function highlighted(label: string, ranges: readonly TextRange[], color: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) parts.push(label.slice(at, start));
    parts.push(
      <Text key={start} style={{ color }}>
        {label.slice(start, end)}
      </Text>
    );
    at = end;
  }
  if (at < label.length) parts.push(label.slice(at));
  return parts;
}

/**
 * Desktop: "Settings": its title over its tabs, then the chosen
 * tab's column (`TabPanel`) scrolling below. At the title's right: the search's field (`search`),
 * then the owner's "Log out" (`aside`); in till mode (LockedSettings.tsx), a line under the title
 * and "Unlock" there instead. `overlay`: drawn over the whole page (the search's menu, under the
 * field), the header above the column. `focus`: where a search's result leads (search/focus.tsx).
 */
export function DesktopPage({
  title,
  subtitle,
  search,
  aside,
  overlay,
  focus = null,
  tabs,
  children,
  testID
}: {
  title: string;
  subtitle?: string;
  search?: ReactNode;
  aside?: ReactNode;
  overlay?: ReactNode;
  focus?: SettingFocus | null;
  tabs: ReactNode;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const content = useRef<ViewInstance>(null);
  return (
    <SettingFocusProvider focus={focus} scroll={scroll} content={content}>
      <View style={[styles.desktop, { paddingTop: insets.top }]}>
        <View style={styles.desktopHeader}>
          <View style={styles.desktopTitleRow}>
            <View style={styles.desktopTitles}>
              <Text accessibilityRole="header" style={styles.desktopTitle}>
                {title}
              </Text>
              {subtitle ? <Text style={styles.desktopSubtitle}>{subtitle}</Text> : null}
            </View>
            {search || aside ? (
              <View style={styles.desktopAside}>
                {search}
                {aside}
              </View>
            ) : null}
          </View>
          {tabs}
        </View>
        <KeyboardAwareScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={[
            styles.desktopBody,
            { paddingBottom: Math.max(insets.bottom, 22) }
          ]}
          keyboardShouldPersistTaps="handled"
          testID={testID}
        >
          <View ref={content} collapsable={false}>
            {children}
          </View>
        </KeyboardAwareScrollView>
        {overlay}
      </View>
    </SettingFocusProvider>
  );
}

/** Desktop: the chosen tab's settings, one column under the tabs. */
export function TabPanel({
  label,
  children,
  testID
}: {
  label: string;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View role="tabpanel" accessibilityLabel={label} style={styles.tabPanel} testID={testID}>
      {children}
    </View>
  );
}

/**
 * Mobile: a rubric of "Settings" over the whole window (an `isFullScreenRoute`), back to the
 * cards from its header; its settings in a column that the keyboard keeps in view.
 */
export function SettingsPage({
  title,
  focus = null,
  footer,
  onBack,
  children,
  testID
}: {
  title: string;
  /** Where a search's result leads (search/focus.tsx): scrolled to and lit as the page opens. */
  focus?: SettingFocus | null;
  /**
   * A bar under the column, which stays as the column scrolls ("Promotion": "Prepare my email"):
   * the page's action, apart from settings saved one by one.
   */
  footer?: ReactNode;
  /** Where the back button leads, when not back in the history. */
  onBack?: () => void;
  children: ReactNode;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const scroll = useRef<KeyboardAwareScrollViewRef>(null);
  const content = useRef<ViewInstance>(null);
  const back = () => {
    // A field still focused saves when it is left (fields.tsx): leave it before the page goes, or
    // its blur reaches a page already gone and what was typed is lost (iOS's decimal pad has no
    // "Done" to leave it first).
    Keyboard.dismiss();
    if (onBack) onBack();
    else if (router.canGoBack()) router.back();
    else router.replace("/settings");
  };
  return (
    <PosFrame
      title={title}
      leading={{
        icon: "arrow-left",
        label: t("common.back"),
        onPress: back,
        testID: "settings-page-back"
      }}
      // The gutter inside the scroll view: a block's glow spreads beyond its edges uncut.
      flush="mobile"
    >
      {/* No iOS swipe off the screen's edge: it leaves without `back`, a focused field's blur would
          reach a page already gone. Android's back button
          first closes the keyboard, which saves the field. */}
      <Stack.Screen options={{ gestureEnabled: false }} />
      <SettingFocusProvider focus={focus} scroll={scroll} content={content}>
        <KeyboardAwareScrollView
          ref={scroll}
          style={styles.scroll}
          // A page a search's result opened: room above its first block for the block's glow,
          // which spreads beyond its edges (search/focus.tsx), uncut by the scroll view's top.
          contentContainerStyle={[styles.pageBody, focus !== null && styles.pageBodyLit]}
          keyboardShouldPersistTaps="handled"
          bottomOffset={space[6]}
          showsVerticalScrollIndicator={false}
          testID={testID}
        >
          <View ref={content} collapsable={false} style={styles.pageColumn}>
            {children}
          </View>
        </KeyboardAwareScrollView>
        {footer ? <View style={styles.pageFooter}>{footer}</View> : null}
      </SettingFocusProvider>
    </PosFrame>
  );
}

/** A rubric's entry on a phone's "Settings": a row opening its page. */
export type SettingsEntry = {
  key: string;
  title: string;
  /** What it holds now ("5 relays"): its caption. */
  summary?: string;
  icon: IconName;
  onPress: () => void;
  /**
   * Till mode: what needs the account, its row on sand, opening nothing; its summary only what the
   * till shows anyway (the business's name, the display currency).
   */
  disabled?: boolean;
  testID?: string;
};

/** Entries of one theme ("Payments"), in one card under its title. */
export type SettingsEntryGroup = {
  key: string;
  label?: string;
  entries: readonly SettingsEntry[];
};

/**
 * Mobile: "Settings" opens on its rubrics as rows of white cards, grouped by theme, each its icon,
 * its title and what it holds now; a row opens its rubric's page. The groups' titles show when
 * there are several: a lone group (a card holder's, an employee's) is a card alone.
 */
export function SettingsEntries({
  groups,
  titled: titledAsked
}: {
  groups: readonly SettingsEntryGroup[];
  /** Each group under its label: by default when there are several (a list split in two). */
  titled?: boolean;
}) {
  const shown = groups.filter((group) => group.entries.length > 0);
  const titled = titledAsked ?? shown.length > 1;
  return (
    <>
      {shown.map((group) => {
        const rows = group.entries.map((item, index) => (
          <SettingsRow
            key={item.key}
            icon={item.icon}
            label={item.title}
            caption={item.summary}
            onPress={item.disabled ? undefined : item.onPress}
            locked={item.disabled ?? false}
            entry
            separated={index < group.entries.length - 1}
            testID={item.testID}
          />
        ));
        return titled && group.label ? (
          <SettingsGroup key={group.key} label={group.label}>
            {rows}
          </SettingsGroup>
        ) : (
          <SettingsCard key={group.key}>{rows}</SettingsCard>
        );
      })}
    </>
  );
}

/**
 * The business as its point of sale shows it, read only (till mode, an employee's device): its
 * avatar and its name.
 */
export function BusinessIdentity({ profile, size }: { profile: TerminalProfile; size: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  // The avatar: the branding's `logo` (its name is persisted).
  const avatar = useImageUri(useBranding(profile)?.logo ?? null);
  return (
    <View style={styles.identity}>
      <Avatar
        name={profile.businessName}
        image={avatar}
        size={size}
        accessibilityLabel={t("settings.avatar")}
        testID="business-avatar"
      />
      <Text numberOfLines={1} style={styles.businessName} testID="business-name">
        {profile.businessName}
      </Text>
    </View>
  );
}

/** A text action in umber ("Edit the name", "Add a photo"), 44 pt high. */
export function TextAction({
  label,
  icon,
  onPress,
  disabled = false,
  testID
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { hovered, hoverProps } = useHover();
  const color = disabled
    ? colors.text.secondary
    : hovered
      ? colors.button.text.labelHover
      : colors.text.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      {...hoverProps}
      style={styles.textAction}
      testID={testID}
    >
      {icon ? <Icon name={icon} size={icon === "pen" ? 10 : 12} color={color} /> : null}
      <Text style={[styles.textActionLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * A spinner over an avatar while its new image is saved: sent to the relays, then written once a
 * sync writing the same record is through (an employee's photo, src/features/team/member.ts).
 */
export function AvatarBusy({ size }: { size: number }) {
  const styles = useStyles();
  return (
    <View
      style={[styles.avatarBusy, { width: size, height: size, borderRadius: size / 2 }]}
      testID="avatar-busy"
    >
      <Spinner size={Math.round(size / 2.4)} />
    </View>
  );
}

/** The size of `Spinner` in a field whose change is being saved (a button's, md). */
export const SAVING_SPINNER = 16;

/**
 * The message of a SettingsError (settings.errors): a write fewer than a majority of the relays
 * took (the backup, an image) is the relays' fault while they answer this device ("relays"), else
 * the connection's ("unpublished"; an image's: "unreachable").
 */
function settingsErrorCode(error: SettingsError): string {
  const unconfirmed = error.code === "unpublished" || error.code === "imageUnpublished";
  if (unconfirmed && relaysAtFault()) return "relays";
  return error.code === "imageUnpublished" ? "unreachable" : error.code;
}

/** Why a change of the settings failed, in words (settings.errors). */
export function useSettingsErrorMessage(): (error: unknown) => string {
  const { t } = useTranslation();
  return (error) => {
    let code: string = "saveFailed";
    if (error instanceof SettingsError) code = settingsErrorCode(error);
    else if (error instanceof PickImageError) code = error.code;
    // The team's move at a change of relays: no majority of the relays left took a channel.
    else if (error instanceof TeamError && error.code === "unreachable") code = "unreachable";
    else if (error instanceof AvatarError)
      code = error.code === "notMember" ? "saveFailed" : error.code;
    else logFailure("Saving a setting failed", error);
    return t(`settings.errors.${code}` as "settings.errors.saveFailed");
  };
}

/**
 * Notifies why a change of the settings failed (an error notification, "Error while
 * saving"), a passkey asked before it included. `key`: the notification it replaces, the
 * same field's success or failure (useSettingsSaved).
 */
export function useSettingsFailure(): (error: unknown, key?: string) => void {
  const { t } = useTranslation();
  const { notify } = useNotifications();
  const message = useSettingsErrorMessage();
  return (error, key = "settings") => {
    const passkey = error instanceof PasskeyError || error instanceof OtherAccountError;
    const failure = passkey ? toUnlockFailure(error) : null;
    // The passkey's prompt dismissed: nothing changed, nothing to say.
    if (passkey && failure === null) return;
    notify({
      tone: "error",
      title: t("settings.saveFailedTitle"),
      body: failure === null ? message(error) : unlockFailureMessage(failure, t),
      key
    });
  };
}

/**
 * Notifies that a change of the settings is saved: a relay took it (a success notification).
 * `key` as useSettingsFailure's.
 */
export function useSettingsSaved(): (
  key: string,
  title: string,
  body?: string,
  options?: { verbatim?: boolean }
) => void {
  const { notify } = useNotifications();
  return (key, title, body, options) =>
    notify(
      options?.verbatim && body !== undefined
        ? // The merchant's own text (a name): shown as typed, its final period included
          // (Notification drops that of plain text only).
          { tone: "success", title, body: <>{body}</>, bodyLabel: body, key }
        : { tone: "success", title, body, key }
    );
}

/** A warned caption's line height, as CardRows' captions: its triangle sits on the first line. */
const CAPTION_LINE = 18;

const useStyles = makeStyles(({ colors, shadow }) => ({
  footer: { gap: space[6] },
  version: { alignSelf: "center" },
  group: { gap: space[4] },
  groupLabel: {
    ...sans(600),
    paddingHorizontal: 4,
    fontSize: type.fieldLabel,
    color: colors.text.secondary
  },
  // Its padding is its rows' (cardInset: ListRow, pressed up to its edges), clipped to its corners.
  card: {
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    overflow: "hidden",
    boxShadow: shadow.card
  },
  cardOutlined: {
    boxShadow: "none",
    borderWidth: stroke.control,
    borderColor: colors.border.subtle
  },
  rowInset: { paddingHorizontal: cardInset },
  row: { flexDirection: "row", alignItems: "center", gap: 12, height: 60 },
  rowTall: { height: 64 },
  rowWrap: { height: "auto", minHeight: 64, paddingVertical: 12 },
  separated: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  rowIcon: { width: 18, alignItems: "center" },
  rowTexts: { flex: 1, minWidth: 0, gap: 2 },
  rowLabel: {
    ...sans(600),
    fontSize: 15,
    color: colors.text.primary
  },
  rowLabelDisabled: { color: colors.text.disabled },
  rowLabelDanger: { color: colors.danger.fg },
  rowLocked: { backgroundColor: colors.background.subtle },
  rowCaption: { ...sans(500), fontSize: type.caption, color: colors.text.secondary },
  rowCaptionLine: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  // As tall as the caption's line: the triangle centred on its first line when it wraps.
  rowCaptionIcon: { height: CAPTION_LINE, justifyContent: "center" },
  rowCaptionWarned: { flexShrink: 1, lineHeight: CAPTION_LINE },
  rowValue: {
    ...sans(500),
    flexShrink: 1,
    maxWidth: "45%",
    fontSize: 14,
    color: colors.text.secondary
  },
  desktop: { flex: 1, backgroundColor: colors.background.app },
  desktopTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 24
  },
  desktopTitles: { flexShrink: 1, gap: 4 },
  desktopAside: { flexDirection: "row", alignItems: "center", gap: space[5] },
  desktopTitle: {
    ...sans(700),
    fontSize: 26,
    letterSpacing: tracking(TITLE_EM, 26),
    color: colors.text.primary
  },
  // As the point of sale's header line (PosFrame).
  desktopSubtitle: { ...sans(500), fontSize: 14, color: colors.text.secondary },
  scroll: { flex: 1 },
  desktopBody: { paddingHorizontal: 38 },
  // Above the column: the search's menu drops from the header over it (DesktopPage's `overlay`).
  desktopHeader: { gap: space[7], paddingTop: 30, paddingHorizontal: 38, zIndex: 2 },
  tabPanel: { width: "100%", maxWidth: 640, gap: 34, paddingTop: 30 },
  pageBody: {
    flexGrow: 1,
    paddingTop: space[3],
    paddingBottom: space[9],
    paddingHorizontal: gutter
  },
  pageColumn: { flexGrow: 1, gap: 30 },
  pageFooter: {
    gap: space[1],
    paddingTop: space[5],
    paddingHorizontal: gutter,
    borderTopWidth: stroke.hairline,
    borderTopColor: colors.border.faint,
    backgroundColor: colors.background.app
  },
  pageBodyLit: { paddingTop: space[5] },
  identity: { flexDirection: "row", alignItems: "center", gap: 16 },
  businessName: {
    ...sans(700),
    flex: 1,
    minWidth: 0,
    fontSize: 20,
    color: colors.text.primary
  },
  textAction: { flexDirection: "row", alignItems: "center", gap: 7, minHeight: 44 },
  textActionLabel: { ...sans(600), fontSize: type.label, letterSpacing: tracked.label },
  avatarBusy: {
    position: "absolute",
    left: 0,
    top: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  }
}));
