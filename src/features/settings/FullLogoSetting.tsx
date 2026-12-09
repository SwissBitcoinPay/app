import { useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Image, Pressable, View, type ViewInstance } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon, type IconName } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Popover } from "@/components/ui/Popover";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { rememberImage, useImageUri } from "@/features/media/images";
import { useLogoPicker, type LogoSource } from "@/features/media/logo-picker";
import { PickImageError } from "@/features/media/pick-image";
import { shownFullLogoOnDark, type MerchantSettings } from "@/lib/settings/merchant";
import {
  control,
  makeStyles,
  palette,
  radius,
  sans,
  space,
  stroke,
  tracked,
  type,
  useTheme
} from "@/theme";

import { changeFullLogo, SettingsError, type FullLogoVariant } from "./account-settings";
import { SettingBlock } from "./fields";
import { useSettingsFailure, useSettingsSaved } from "./parts";

/** The largest logo a slot draws: its proportions kept (`contain`), never cut. */
const LOGO_BOX = { width: 220, height: 52 };

/** The apps' menu of where the image comes from, as an article's photo menu (ArticleSheet). */
const MENU_WIDTH = 256;
const MENU_INSET = space[6];

/** Each image's notifications replace each other only. */
const NOTICE_KEYS: Record<FullLogoVariant, string> = {
  main: "settings-full-logo",
  onDark: "settings-full-logo-dark"
};

/**
 * "Logo" of "Identity": the business's full logo, which its customers see (the point of sale's
 * code, the payment links' page, the invoices' PDF), and its light version for their dark theme,
 * optional and offered once the logo is there. Each in its slot, drawn on the background the
 * customers see it on (white, ink), whatever the app's theme; under a filled slot, "Change" and
 * "Remove". An empty slot imports. The apps ask first where the image comes from (the photo
 * library, the files: useLogoPicker), the web opens the browser's file picker at once. Saved as
 * the other settings (changeFullLogo): the slot waits until a majority of the relays took the image
 * and a relay the settings, both buttons greyed, then a notification says it is saved, or why not.
 * Removing the logo asks first, and removes its light version too; removing the light version
 * alone does not ask.
 */
export function FullLogoSetting({ settings }: { settings: MerchantSettings }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const picker = useLogoPicker();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const onDark = shownFullLogoOnDark(settings);
  const mainUri = useImageUri(settings.fullLogo);
  const onDarkUri = useImageUri(onDark);
  // The image being saved or removed: its slot waits, and no other change starts meanwhile.
  const [busy, setBusy] = useState<FullLogoVariant | null>(null);
  // A picker open or an image being saved: a second one never starts before it ended.
  const working = useRef(false);
  // The apps' menu of sources: shown under the slot it is for (kept while it fades out).
  const [menu, setMenu] = useState<{ variant: FullLogoVariant; shown: boolean }>({
    variant: "main",
    shown: false
  });
  /** The source chosen in the menu: opened once the menu is gone (Popover's onClosed). */
  const chosen = useRef<{ variant: FullLogoVariant; source: LogoSource } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const mainAnchor = useRef<ViewInstance>(null);
  const onDarkAnchor = useRef<ViewInstance>(null);

  const importImage = async (variant: FullLogoVariant, source: LogoSource) => {
    if (working.current) return;
    working.current = true;
    try {
      const bytes = await picker.pick(source);
      if (!bytes) return;
      setBusy(variant);
      const changed = await changeFullLogo(bytes, variant);
      const image = variant === "main" ? changed.fullLogo : changed.fullLogoOnDark;
      if (image) rememberImage(image, bytes);
      if (variant === "main") {
        saved(
          NOTICE_KEYS.main,
          t("settings.fullLogo.savedTitle"),
          t("settings.fullLogo.savedBody")
        );
      } else {
        saved(NOTICE_KEYS.onDark, t("settings.fullLogo.darkSavedTitle"));
      }
    } catch (error) {
      // An image the account refused (not a PNG of one record, or a light version without the
      // logo, removed meanwhile on another device): as one that cannot be used.
      fail(
        error instanceof SettingsError && error.code === "invalid"
          ? new PickImageError("unreadable", error.message)
          : error,
        NOTICE_KEYS[variant]
      );
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  const remove = async (variant: FullLogoVariant) => {
    if (working.current) return;
    working.current = true;
    setBusy(variant);
    try {
      await changeFullLogo(null, variant);
      saved(
        NOTICE_KEYS[variant],
        t(
          variant === "main"
            ? "settings.fullLogo.removedTitle"
            : "settings.fullLogo.darkRemovedTitle"
        )
      );
    } catch (error) {
      fail(error, NOTICE_KEYS[variant]);
    } finally {
      working.current = false;
      setBusy(null);
    }
  };

  /** "Import", "Add" or "Change": the menu of sources in the apps, the file picker on the web. */
  const startImport = (variant: FullLogoVariant) => {
    if (busy !== null || working.current) return;
    if (picker.sources.length > 1) {
      // A choice whose menu never told it closed opens nothing now.
      chosen.current = null;
      setMenu({ variant, shown: true });
      return;
    }
    const [source] = picker.sources;
    if (source) void importImage(variant, source);
  };
  const choose = (source: LogoSource) => {
    chosen.current = { variant: menu.variant, source };
    setMenu((current) => ({ ...current, shown: false }));
  };
  const menuClosed = () => {
    const choice = chosen.current;
    chosen.current = null;
    if (choice) void importImage(choice.variant, choice.source);
  };

  const disabled = busy !== null;
  return (
    <SettingBlock
      title={t("settings.fullLogo.title")}
      description={t("settings.fullLogo.description")}
      anchor="full-logo"
      testID="full-logo"
    >
      <View style={[styles.versions, desktop && styles.desktopColumn]}>
        <LogoVersion
          tone="light"
          caption={t("settings.fullLogo.light")}
          uri={mainUri}
          filled={settings.fullLogo !== null}
          busy={busy === "main"}
          disabled={disabled}
          anchor={mainAnchor}
          onImport={() => startImport("main")}
          onRemove={() => setConfirming(true)}
          testID="full-logo-light"
        />
        <LogoVersion
          tone="dark"
          caption={t("settings.fullLogo.dark")}
          optional
          uri={onDarkUri}
          filled={onDark !== null}
          // Its version only follows the logo: none to add before it.
          locked={settings.fullLogo === null}
          busy={busy === "onDark"}
          disabled={disabled}
          anchor={onDarkAnchor}
          onImport={() => startImport("onDark")}
          onRemove={() => void remove("onDark")}
          testID="full-logo-dark"
        />
      </View>
      <Text style={[styles.hint, desktop && styles.desktopColumn]}>
        {t("settings.fullLogo.hint")}
      </Text>
      {picker.host}
      <Popover
        visible={menu.shown}
        anchor={menu.variant === "main" ? mainAnchor : onDarkAnchor}
        width={MENU_WIDTH}
        label={t("settings.fullLogo.menu")}
        onClose={() => setMenu((current) => ({ ...current, shown: false }))}
        onClosed={menuClosed}
        testID="full-logo-menu"
      >
        <MenuRow
          icon="image"
          label={t("articles.form.pickPhoto")}
          onPress={() => choose("library")}
          testID="full-logo-library"
        />
        <MenuRow
          icon="folder-open"
          label={t("settings.fullLogo.pickFile")}
          onPress={() => choose("files")}
          testID="full-logo-files"
        />
      </Popover>
      <ConfirmDialog
        visible={confirming}
        title={t("settings.fullLogo.removeTitle")}
        body={t("settings.fullLogo.removeBody")}
        confirmLabel={t("settings.fullLogo.remove")}
        confirmIcon="trash-can"
        cancelLabel={t("common.cancel")}
        onConfirm={() => {
          setConfirming(false);
          void remove("main");
        }}
        onCancel={() => setConfirming(false)}
        testID="full-logo-remove-dialog"
        confirmTestID="full-logo-remove-confirm"
      />
    </SettingBlock>
  );
}

/**
 * One image of the logo: its caption ("Light theme", "Dark theme · optional"), its slot, then, once
 * filled, "Change" and "Remove". The slot: the image on its customers' background, white or ink,
 * at its proportions; empty, a press that imports ("+ Import", "+ Add"); the light version
 * before the logo, greyed ("After the logo"); being saved, sand with a spinner.
 */
function LogoVersion({
  tone,
  caption,
  optional = false,
  uri,
  filled,
  locked = false,
  busy,
  disabled,
  anchor,
  onImport,
  onRemove,
  testID
}: {
  tone: "light" | "dark";
  caption: string;
  optional?: boolean;
  /** The image, once read (null while it is read). */
  uri: string | null;
  filled: boolean;
  locked?: boolean;
  busy: boolean;
  disabled: boolean;
  /** Where the apps' menu of sources drops from. */
  anchor: RefObject<ViewInstance | null>;
  onImport: () => void;
  onRemove: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const dark = tone === "dark";
  const action = t(dark ? "settings.fullLogo.add" : "settings.fullLogo.import");
  const slot = (() => {
    if (busy) {
      return (
        <View style={[styles.slot, styles.waiting]} testID={`${testID}-busy`}>
          <Spinner size={24} />
        </View>
      );
    }
    if (filled) {
      return (
        <View style={[styles.slot, dark ? styles.ink : styles.white]}>
          {uri ? (
            <Image
              source={{ uri }}
              resizeMode="contain"
              style={styles.logo}
              accessibilityLabel={`${t("settings.fullLogo.image")}, ${caption}`}
              testID={`${testID}-image`}
            />
          ) : null}
        </View>
      );
    }
    if (locked) {
      return (
        <View
          style={[styles.slot, styles.waiting, styles.empty]}
          accessibilityState={{ disabled: true }}
          testID={`${testID}-locked`}
        >
          <Icon name="moon" size={14} color={colors.text.tertiary} />
          <Text style={styles.lockedLabel}>{t("settings.fullLogo.afterLogo")}</Text>
        </View>
      );
    }
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${action}, ${caption}`}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onImport}
        style={({ pressed }) => [
          styles.slot,
          styles.empty,
          dark ? styles.addOnInk : styles.addOnPaper,
          pressed && styles.pressed
        ]}
        testID={`${testID}-import`}
      >
        <Icon name="plus" size={16} color={dark ? palette.white : colors.text.accent} />
        <Text style={[styles.addLabel, dark && styles.addLabelOnInk]}>{action}</Text>
      </Pressable>
    );
  })();
  return (
    <View style={styles.version} testID={testID}>
      <Text style={styles.caption}>
        {caption}
        {optional ? (
          <Text style={styles.optional}>{` · ${t("settings.fullLogo.optional")}`}</Text>
        ) : null}
      </Text>
      <View ref={anchor} collapsable={false}>
        {slot}
      </View>
      {filled ? (
        <View style={styles.buttons}>
          <Button
            variant="secondary"
            size="sm"
            icon="image"
            fullWidth={false}
            disabled={disabled}
            onPress={onImport}
            accessibilityLabel={`${t("settings.fullLogo.change")}, ${caption}`}
            testID={`${testID}-change`}
          >
            {t("settings.fullLogo.change")}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            icon="trash-can"
            fullWidth={false}
            disabled={disabled}
            onPress={onRemove}
            accessibilityLabel={`${t("settings.fullLogo.remove")}, ${caption}`}
            testID={`${testID}-remove`}
          >
            {t("settings.fullLogo.remove")}
          </Button>
        </View>
      ) : null}
    </View>
  );
}

/** A row of the menu of sources, as an article's photo menu draws them (ArticleSheet). */
function MenuRow({
  icon,
  label,
  onPress,
  testID
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <ListRow
      inset={MENU_INSET}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.menuRow}
      testID={testID}
    >
      <Icon name={icon} size={14} color={colors.text.secondary} style={styles.menuIcon} />
      <Text numberOfLines={1} style={styles.menuText}>
        {label}
      </Text>
    </ListRow>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  versions: { gap: 14 },
  // A computer: as wide as the fields above it.
  desktopColumn: { maxWidth: 420 },
  version: { gap: space[3] },
  caption: {
    ...sans(600),
    fontSize: type.caption,
    color: colors.text.secondary,
    paddingHorizontal: space[1]
  },
  optional: { ...sans(500), color: colors.text.tertiary },
  slot: {
    height: 96,
    borderRadius: radius.md,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
    paddingHorizontal: space[6],
    borderWidth: stroke.control,
    borderColor: "transparent"
  },
  // The customers' backgrounds, the same in both themes of the app.
  white: { backgroundColor: palette.white, borderColor: colors.border.subtle },
  ink: { backgroundColor: palette.ink, borderColor: palette.white12 },
  logo: { width: LOGO_BOX.width, height: LOGO_BOX.height, maxWidth: "100%" },
  empty: { gap: space[3] },
  addOnPaper: { borderStyle: "dashed", borderColor: colors.text.tertiary },
  addOnInk: { backgroundColor: palette.ink, borderColor: colors.onDark.ring },
  pressed: { opacity: 0.7 },
  addLabel: {
    ...sans(600),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.accent
  },
  addLabelOnInk: { color: palette.white },
  waiting: { backgroundColor: colors.background.subtle },
  lockedLabel: {
    ...sans(600),
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  hint: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 17,
    color: colors.text.secondary
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    minHeight: control.min
  },
  menuIcon: { width: 16, textAlign: "center" },
  menuText: {
    ...sans(500),
    flex: 1,
    minWidth: 0,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary
  }
}));
