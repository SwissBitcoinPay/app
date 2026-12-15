import * as Clipboard from "expo-clipboard";
import type { TFunction } from "i18next";
import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Platform, Pressable, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CheckBox } from "@/components/ui/CheckBox";
import type { IconName } from "@/components/ui/Icon";
import { QuietAction } from "@/components/ui/QuietAction";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import {
  PROMOTION_EMAIL,
  PROMOTION_HANDLE_MAX_LENGTH,
  PROMOTION_NAME_MAX_LENGTH,
  PROMOTION_WEBSITE_MAX_LENGTH
} from "@/config/promotion";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { SettingBlock } from "@/features/settings/fields";
import { SettingsCard, SettingsPage } from "@/features/settings/parts";
import { SettingAnchor, type SettingFocus } from "@/features/settings/search/focus";
import { logEvent, logFailure } from "@/lib/log/log";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { makeStyles, radius, sans, space, stroke, type, useTheme } from "@/theme";

import { openBtcMap, type BtcMapOutcome } from "./btc-map";
import {
  initialPromotionForm,
  senderDomain,
  validatePromotionForm,
  type Promotion,
  type PromotionError,
  type PromotionForm
} from "./form";
import { openPromotionMail } from "./mail";
import { promotionMail, promotionMailText } from "./mail-text";

/*
 * "Settings › Promotion", a merchant's, unlocked: "Promote my business for free", two ways ticked
 * from the start: sattle.me's announcement, and BTC Map.
 *
 * sattle.me's: the form starts from what the account knows (form.ts) and lives in this screen's
 * state only: nothing is saved, on the account nor on the device, and leaving the screen forgets
 * it. "Prepare my email" opens the merchant's mail app on the mail written (mail.ts), to send from
 * the business's address, which is what shows that it speaks for the business; the app can tell
 * neither whether it was sent nor from which address, so it shows no state of a listing. Without a
 * mail app, "Copy the email's text" gives it, with where it goes. A change or a withdrawal is a mail
 * to PROMOTION_EMAIL too.
 *
 * BTC Map's: its map in its "add a place" mode, in the browser (btc-map.ts); the app sends BTC Map
 * nothing. Both ticked, one tap opens both.
 *
 * A phone: the page's action in a bar under it, which stays as the page scrolls (PromotionPage).
 * A computer: the actions under the form, in the rubric's tab (PromotionRubric).
 */

/** Long enough to read the address a notification gives (a notification has no close button). */
const ADDRESS_NOTICE_MS = 10_000;

/** The notifications of this screen replace each other. */
const KEY = "promotion";

/** The longest of each field typed. */
const MAX_LENGTHS = {
  name: PROMOTION_NAME_MAX_LENGTH,
  website: PROMOTION_WEBSITE_MAX_LENGTH,
  x: PROMOTION_HANDLE_MAX_LENGTH,
  instagram: PROMOTION_HANDLE_MAX_LENGTH
} as const;

type TypedField = keyof PromotionForm;

/** The ways to make the business known, each ticked or not. */
type Choices = { sattle: boolean; btcMap: boolean };

/** What the screen's main button does: nothing (no way ticked), the mail, or BTC Map alone. */
type MainAction = "none" | "mail" | "btcMap";

type PromotionState = ReturnType<typeof usePromotion>;

/** "Settings › Promotion" on a phone: its page, the action in a bar under it. */
export function PromotionPage({
  settings,
  title,
  focus,
  testID
}: {
  settings: MerchantSettings;
  title: string;
  focus: SettingFocus | null;
  testID?: string;
}) {
  const state = usePromotion(settings);
  return (
    <SettingsPage
      title={title}
      focus={focus}
      footer={<PhoneActions state={state} />}
      testID={testID}
    >
      <PromotionBlock state={state} />
    </SettingsPage>
  );
}

/** "Settings › Promotion" in a computer's tab: the actions under the form. */
export function PromotionRubric({ settings }: { settings: MerchantSettings }) {
  const state = usePromotion(settings);
  return <PromotionBlock state={state} actions={<DesktopActions state={state} />} />;
}

/** The screen's state: the ways ticked, the form, and what its buttons do. */
function usePromotion(settings: MerchantSettings) {
  const { t } = useTranslation();
  const { notify } = useNotifications();
  const [choices, setChoices] = useState<Choices>({ sattle: true, btcMap: true });
  const [form, setForm] = useState<PromotionForm>(() => initialPromotionForm(settings));
  // A field's error shows once the field was left, not while the merchant types in it; a field
  // the account filled in, at once: the merchant never typed it.
  const [left, setLeft] = useState<Partial<Record<TypedField, boolean>>>(() => ({
    name: form.name !== "",
    website: form.website !== ""
  }));
  // Two taps in the same frame both see the mail app closed: the second never opens another.
  const opening = useRef(false);
  const { errors, promotion } = validatePromotionForm(form);
  const action: MainAction = choices.sattle ? "mail" : choices.btcMap ? "btcMap" : "none";
  const enabled = action === "btcMap" || (action === "mail" && promotion !== null);

  const toggle = (choice: keyof Choices) =>
    setChoices((current) => ({ ...current, [choice]: !current[choice] }));
  const change = (patch: Partial<PromotionForm>) =>
    setForm((current) => ({ ...current, ...patch }));
  const leave = (field: TypedField) => setLeft((current) => ({ ...current, [field]: true }));
  const errorOf = (field: TypedField): string | null =>
    left[field] ? errorText(errors[field], MAX_LENGTHS[field], t) : null;

  /** BTC Map refused by the browser: its notification opens it again, from its own tap. */
  const blocked = () =>
    notify({
      tone: "warning",
      title: t("settings.promotion.btcMap.blockedTitle"),
      body: t("settings.promotion.btcMap.blockedBody"),
      action: {
        label: t("settings.promotion.btcMap.retry"),
        icon: "arrow-right",
        onPress: () => {
          if (openBtcMap() === "blocked") blocked();
        }
      },
      duration: ADDRESS_NOTICE_MS,
      key: KEY
    });

  const mail = async (ready: Promotion) => {
    opening.current = true;
    try {
      // Both within the tap, nothing awaited before: a browser opens a tab, or a mail app, only
      // right after a user gesture. BTC Map first: in the apps, the mail app opens over it.
      const map: BtcMapOutcome | null = choices.btcMap ? openBtcMap() : null;
      const outcome = await openPromotionMail(promotionMail(ready, t));
      if (outcome === "noMailApp") {
        notify({
          tone: "warning",
          title: t("settings.promotion.noMailTitle"),
          body: t("settings.promotion.noMailBody", { email: PROMOTION_EMAIL }),
          duration: ADDRESS_NOTICE_MS,
          key: KEY
        });
        return;
      }
      logEvent("Promotion mail opened");
      if (map === "blocked") {
        blocked();
        return;
      }
      // A browser may have no mail app to open: where to send it, said.
      const web = Platform.OS === "web";
      const body =
        map === null
          ? web
            ? "settings.promotion.readyBodyWeb"
            : "settings.promotion.readyBody"
          : web
            ? "settings.promotion.readyBodyBtcMapWeb"
            : "settings.promotion.readyBodyBtcMap";
      notify({
        tone: "info",
        title: t("settings.promotion.readyTitle"),
        body: t(body, { email: PROMOTION_EMAIL }),
        duration: ADDRESS_NOTICE_MS,
        key: KEY
      });
    } finally {
      opening.current = false;
    }
  };

  const go = () => {
    if (opening.current) return;
    if (action === "btcMap") {
      if (openBtcMap() === "blocked") blocked();
    } else if (action === "mail" && promotion !== null) {
      void mail(promotion);
    }
  };

  const copy = async () => {
    if (promotion === null) return;
    const text = promotionMailText(promotionMail(promotion, t), t);
    const copied = await Clipboard.setStringAsync(text).catch((error: unknown) => {
      logFailure("Copying the promotion mail's text failed", error);
      return false;
    });
    notify(
      copied
        ? {
            tone: "success",
            title: t("settings.promotion.copiedTitle"),
            body: t("settings.promotion.copiedBody", { email: PROMOTION_EMAIL }),
            duration: ADDRESS_NOTICE_MS,
            key: KEY
          }
        : { tone: "error", title: t("settings.promotion.copyFailed"), key: KEY }
    );
  };

  return {
    choices,
    toggle,
    form,
    change,
    leave,
    errors,
    errorOf,
    action,
    enabled,
    canCopy: promotion !== null,
    go,
    copy: () => void copy()
  };
}

/** A field's error as shown in it; none for no link at all: the links' label says so already. */
function errorText(error: PromotionError | undefined, max: number, t: TFunction): string | null {
  switch (error) {
    case undefined:
    case "linkMissing":
      return null;
    case "tooLong":
      return t("settings.promotion.errors.tooLong", { max });
    default:
      return t(`settings.promotion.errors.${error}`);
  }
}

/** The title, the two ways, sattle.me's form when ticked, then how to change or withdraw. */
function PromotionBlock({ state, actions }: { state: PromotionState; actions?: ReactNode }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <SettingBlock
      title={t("settings.promotion.title")}
      description={t("settings.promotion.description")}
      anchor="promotion"
      testID="promotion-block"
    >
      <View style={styles.content}>
        <SettingAnchor anchor="btc-map" style={styles.column}>
          <SettingsCard testID="promotion-choices">
            <ChoiceRow
              title={t("settings.promotion.sattle.title")}
              caption={t("settings.promotion.sattle.caption")}
              checked={state.choices.sattle}
              onPress={() => state.toggle("sattle")}
              testID="promotion-choice-sattle"
            />
            <ChoiceRow
              title={t("settings.promotion.btcMap.title")}
              caption={t("settings.promotion.btcMap.caption")}
              checked={state.choices.btcMap}
              onPress={() => state.toggle("btcMap")}
              separated
              testID="promotion-choice-btc-map"
            />
          </SettingsCard>
        </SettingAnchor>
        {state.choices.sattle ? <SattleForm state={state} /> : null}
        {actions}
        <Text style={[styles.hint, styles.column]} testID="promotion-manage">
          {t("settings.promotion.manage", { email: PROMOTION_EMAIL })}
        </Text>
      </View>
    </SettingBlock>
  );
}

/** One way to make the business known: its box, its name and what it does; the row checks it. */
function ChoiceRow({
  title,
  caption,
  checked,
  onPress,
  separated = false,
  testID
}: {
  title: string;
  caption: string;
  checked: boolean;
  onPress: () => void;
  separated?: boolean;
  testID: string;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={`${title}, ${caption}`}
      onPress={onPress}
      style={[styles.choice, separated && styles.choiceSeparated]}
      testID={testID}
    >
      <CheckBox checked={checked} size="lg" />
      <View style={styles.choiceTexts}>
        <Text style={styles.choiceTitle}>{title}</Text>
        <Text style={styles.choiceCaption}>{caption}</Text>
      </View>
    </Pressable>
  );
}

/** sattle.me's announcement: the name, the links, the address to send from, the consent. */
function SattleForm({ state }: { state: PromotionState }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const field = (name: TypedField) => ({
    value: state.form[name],
    onChangeText: (value: string) => state.change({ [name]: value }),
    onBlur: () => state.leave(name),
    maxLength: MAX_LENGTHS[name],
    error: state.errorOf(name),
    testID: `promotion-${name}`
  });
  const domain = senderDomain(state.form.website) ?? t("settings.promotion.exampleDomain");
  return (
    <View style={[styles.form, styles.column]} testID="promotion-form">
      <Text accessibilityRole="header" style={styles.group}>
        {t("settings.promotion.sattle.group")}
      </Text>
      <TextField label={t("settings.promotion.name")} autoCapitalize="words" {...field("name")} />
      <LinkFields state={state} field={field} />
      <Callout tone="warning" icon="envelope" small testID="promotion-sender">
        {t("settings.promotion.sender", { domain })}
      </Callout>
      <Text style={styles.hint} testID="promotion-consent">
        {t("settings.promotion.consent")}
      </Text>
    </View>
  );
}

/** The three links, one at least: one frame around their rows, red when one of them is wrong. */
function LinkFields({
  state,
  field
}: {
  state: PromotionState;
  field: (name: TypedField) => {
    value: string;
    onChangeText: (value: string) => void;
    onBlur: () => void;
    maxLength: number;
    error: string | null;
    testID: string;
  };
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const [focused, setFocused] = useState<TypedField | null>(null);
  const links: { name: "website" | "x" | "instagram"; icon: IconName }[] = [
    { name: "website", icon: "globe" },
    { name: "x", icon: "x-twitter" },
    { name: "instagram", icon: "instagram" }
  ];
  const shown = links.map((link) => ({ ...link, ...field(link.name) }));
  const borderColor = shown.some((link) => link.error !== null)
    ? colors.danger.fg
    : focused !== null
      ? colors.border.accent
      : colors.border.subtle;
  return (
    <View style={styles.links}>
      <Text style={styles.label}>{t("settings.promotion.links")}</Text>
      <View style={[styles.linksFrame, { borderColor }]} testID="promotion-links">
        {shown.map(({ name, icon, onBlur, ...props }, index) => (
          <View key={name} style={index > 0 ? styles.linkSeparated : null}>
            <TextField
              variant="row"
              label={t(`settings.promotion.${name}`)}
              placeholder={t(`settings.promotion.${name}`)}
              icon={icon}
              keyboardType={name === "website" ? "url" : "default"}
              autoCapitalize="none"
              autoCorrect={false}
              {...props}
              onFocus={() => setFocused(name)}
              onBlur={() => {
                setFocused((current) => (current === name ? null : current));
                onBlur();
              }}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/** The main button: what it does follows the ways ticked. */
function MainButton({ state, desktop }: { state: PromotionState; desktop: boolean }) {
  const { t } = useTranslation();
  const look: { label: string; icon?: IconName; caption?: string } =
    state.action === "none"
      ? { label: t("settings.promotion.chooseOne") }
      : state.action === "btcMap"
        ? { label: t("settings.promotion.btcMap.open"), icon: "arrow-up-right-from-square" }
        : {
            label: t("settings.promotion.prepare"),
            icon: "envelope",
            // What the same tap opens too, while it can.
            caption:
              state.choices.btcMap && state.enabled
                ? t("settings.promotion.btcMap.andOpen")
                : undefined
          };
  return (
    <Button
      size={desktop ? "md" : "lg"}
      icon={look.icon}
      caption={look.caption}
      fullWidth={!desktop}
      disabled={!state.enabled}
      onPress={state.go}
      testID="promotion-prepare"
    >
      {look.label}
    </Button>
  );
}

/** A phone's bar under the page: the main button, and the copy of the mail under it. */
function PhoneActions({ state }: { state: PromotionState }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <MainButton state={state} desktop={false} />
      {state.choices.sattle ? (
        <QuietAction
          label={t("settings.promotion.copy")}
          onPress={state.copy}
          disabled={!state.canCopy}
          style={styles.quiet}
          testID="promotion-copy"
        />
      ) : null}
    </>
  );
}

/** A computer's: the main button, the copy of the mail beside it. */
function DesktopActions({ state }: { state: PromotionState }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.buttons}>
      <MainButton state={state} desktop />
      {state.choices.sattle ? (
        <Button
          variant="secondary"
          size="md"
          icon="copy"
          disabled={!state.canCopy}
          onPress={state.copy}
          testID="promotion-copy"
        >
          {t("settings.promotion.copy")}
        </Button>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  content: { gap: space[6] },
  // A computer's tab is wider than the form: as wide as a phone's at most.
  column: { maxWidth: 480 },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    minHeight: 60,
    paddingVertical: space[2],
    paddingHorizontal: space[6]
  },
  choiceSeparated: { borderTopWidth: stroke.hairline, borderTopColor: colors.border.subtle },
  choiceTexts: { flex: 1, gap: 1, paddingVertical: 8 },
  choiceTitle: { ...sans(600), fontSize: 14.5, color: colors.text.primary },
  choiceCaption: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 17,
    color: colors.text.secondary
  },
  form: { gap: space[6] },
  // "For the sattle.me announcement": a group's label, close to the first field's own.
  group: {
    ...sans(600),
    marginBottom: -space[3],
    paddingHorizontal: space[2],
    fontSize: type.fieldLabel,
    color: colors.text.secondary
  },
  label: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  links: { gap: space[4] },
  linksFrame: {
    backgroundColor: colors.background.surface,
    borderWidth: stroke.control,
    borderRadius: radius.md,
    overflow: "hidden"
  },
  linkSeparated: { borderTopWidth: stroke.hairline, borderTopColor: colors.border.subtle },
  hint: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.5,
    color: colors.text.secondary
  },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  quiet: { alignSelf: "center" }
}));
