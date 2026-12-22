import * as Clipboard from "expo-clipboard";
import { Redirect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import type { TFunction } from "i18next";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { openExternal } from "@/components/ui/external-link";
import { Callout } from "@/components/ui/Callout";
import { Lead } from "@/components/ui/Heading";
import { Icon } from "@/components/ui/Icon";
import { OptionCard } from "@/components/ui/OptionCard";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { NO_LOCATION_CREATION_COUNTRIES, STRIPE_KEY_CREATION_URL } from "@/config/tap-to-pay";
import { useUnlocked } from "@/features/navigation/lock";
import { linkBankCard } from "@/features/settings/account-settings";
import {
  GroupLabel,
  SettingsCard,
  SettingsPage,
  SettingsRow,
  useSettingsFailure,
  useSettingsSaved
} from "@/features/settings/parts";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import { usePos } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { expectSystemUi } from "@/lib/system-ui";
import { checkStripeKey } from "@/lib/tap-to-pay/key";
import {
  createConnectionToken,
  createLocation,
  getLocation,
  listLocations,
  StripeApiError,
  type StripeLocation
} from "@/lib/tap-to-pay/stripe-api";
import { tapToPayUnavailable } from "@/lib/tap-to-pay/terminal";
import { isCardHolderProfile, isMemberProfile } from "@/lib/terminal/model";
import { makeStyles, palette, sans, space, type, useTheme } from "@/theme";

import { linkDraft, noteKeyReplaced, setLinkDraft, type LinkDraft } from "./link-draft";

/*
 * The steps of linking Stripe, from "Bank card" (BankCardScreen.tsx): the key, created in Stripe
 * from a link that fills in its name and its two permissions, pasted here and checked with Stripe
 * (it lists the account's locations); then the location the phones take payments at, one of the
 * account's or one created with the business's name and address. Replacing the key keeps the
 * location when the new key's account has it. Stripe is asked from this device only, with the key
 * pasted; it reaches the account's settings once every check passed.
 */

/** The owner's, on a device that takes bank cards: anything else goes back to "Settings". */
function useOwnerSettings(): MerchantSettings | null {
  const { profile } = usePos();
  const settings = useAccountSettings();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  if (
    isMemberProfile(profile) ||
    isCardHolderProfile(profile) ||
    !unlocked ||
    !settings ||
    settings.signUp !== "done" ||
    tapToPayUnavailable() !== null
  ) {
    return null;
  }
  return settings;
}

/** What Stripe's refusal of the key or of a location means for the merchant. */
function stripeErrorMessage(error: unknown, t: TFunction): string {
  if (!(error instanceof StripeApiError)) return t("bankCard.settings.keyStep.network");
  switch (error.code) {
    case "unknownKey":
      return t("bankCard.settings.keyStep.unknownKey");
    case "permission":
      return t("bankCard.settings.keyStep.permission", {
        permission: error.permission ?? "rak_terminal_connection_token_write"
      });
    case "locationUnknown":
      return t("bankCard.failure.locationUnknown.owner");
    case "refused":
      return t("bankCard.settings.keyStep.refused", { reason: error.reason ?? "" });
    default:
      return t("bankCard.settings.keyStep.network");
  }
}

/** A Stripe answer the merchant can do nothing about is the app's failure: logged. */
function logStripeFailure(event: string, error: unknown): void {
  if (
    !(error instanceof StripeApiError) ||
    error.code === "network" ||
    error.code === "invalidResponse"
  ) {
    logFailure(event, error);
  }
}

export function BankCardKeyScreen() {
  const settings = useOwnerSettings();
  const { replace } = useLocalSearchParams<{ replace?: string }>();
  if (!settings) return <Redirect href="/settings" />;
  return <KeyStep settings={settings} replacing={replace === "1" && settings.bankCard !== null} />;
}

function KeyStep({ settings, replacing }: { settings: MerchantSettings; replacing: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const router = useRouter();
  const fail = useSettingsFailure();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const openStripe = () => {
    // The browser over the app, which the merchant comes back from with the key copied.
    expectSystemUi();
    openExternal(STRIPE_KEY_CREATION_URL);
  };
  const paste = async () => {
    const pasted = await Clipboard.getStringAsync().catch(() => "");
    if (pasted) {
      setText(pasted.trim());
      setError(null);
    }
  };

  const verify = async () => {
    Keyboard.dismiss();
    const checked = checkStripeKey(text);
    if ("error" in checked) {
      setError(t(`bankCard.settings.keyStep.${checked.error}`));
      return;
    }
    setChecking(true);
    const stripe = { key: checked.key };
    try {
      const current = settings.bankCard;
      if (replacing && current) {
        // The same location, when the new key's account has it: nothing else to choose.
        const kept = await getLocation(stripe, current.locationId).catch((reason: unknown) => {
          if (reason instanceof StripeApiError && reason.code === "locationUnknown") return null;
          throw reason;
        });
        if (kept) {
          await createConnectionToken(stripe, kept.id);
          try {
            await linkBankCard({
              key: checked.key,
              locationId: kept.id,
              locationName: kept.name,
              country: kept.country
            });
          } catch (saveError) {
            fail(saveError, "settings-bank-card");
            return;
          }
          noteKeyReplaced();
          router.back();
          return;
        }
      }
      const locations = await listLocations(stripe);
      setLinkDraft({ key: checked.key, locations, replacing });
      router.push("/settings/bank-card/location");
    } catch (reason) {
      logStripeFailure("Checking the Stripe key failed", reason);
      setError(stripeErrorMessage(reason, t));
    } finally {
      setChecking(false);
    }
  };

  return (
    <SettingsPage title={t("bankCard.settings.keyStep.title")} testID="bank-card-key-page">
      <View>
        <Text accessibilityRole="header" style={styles.heading}>
          {t("bankCard.settings.keyStep.heading")}
        </Text>
        <Lead>{t("bankCard.settings.keyStep.lead")}</Lead>
      </View>
      <SettingsCard>
        <View style={styles.steps}>
          <NumberedStep
            number={1}
            title={t("bankCard.settings.keyStep.open")}
            caption={t("bankCard.settings.keyStep.openCaption")}
          >
            <Button
              variant="text"
              size="sm"
              icon="arrow-up-right-from-square"
              fullWidth={false}
              onPress={openStripe}
              testID="bank-card-open-stripe"
            >
              {t("bankCard.settings.keyStep.open")}
            </Button>
          </NumberedStep>
          <NumberedStep
            number={2}
            title={t("bankCard.settings.keyStep.create")}
            caption={t("bankCard.settings.keyStep.createCaption")}
          />
          <NumberedStep
            number={3}
            title={t("bankCard.settings.keyStep.paste")}
            caption={t("bankCard.settings.keyStep.pasteCaption")}
          />
        </View>
      </SettingsCard>
      <TextField
        label={t("bankCard.settings.keyStep.field")}
        labelAction={{
          label: t("bankCard.settings.keyStep.pasteAction"),
          icon: "paste",
          onPress: () => void paste(),
          testID: "bank-card-key-paste"
        }}
        value={text}
        onChangeText={(value) => {
          setText(value);
          setError(null);
        }}
        placeholder="rk_live_…"
        monospace
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="done"
        onSubmitEditing={() => void verify()}
        disabled={checking}
        error={error}
        testID="bank-card-key-field"
      />
      <Button
        variant="primary"
        loading={checking}
        onPress={() => void verify()}
        testID="bank-card-key-verify"
      >
        {t("bankCard.settings.keyStep.verify")}
      </Button>
    </SettingsPage>
  );
}

function NumberedStep({
  number,
  title,
  caption,
  children
}: {
  number: number;
  title: string;
  caption: string;
  children?: ReactNode;
}) {
  const styles = useStyles();
  return (
    <View style={styles.step}>
      <View style={styles.stepNumber}>
        <Text style={styles.stepNumberText}>{String(number)}</Text>
      </View>
      <View style={styles.stepTexts}>
        <Text style={styles.stepTitle}>{title}</Text>
        <Text style={styles.stepCaption}>{caption}</Text>
        {children ? <View style={styles.stepAction}>{children}</View> : null}
      </View>
    </View>
  );
}

export function BankCardLocationScreen() {
  const settings = useOwnerSettings();
  const draft = linkDraft();
  if (!settings || !draft)
    return <Redirect href={settings ? "/settings/bank-card" : "/settings"} />;
  return <LocationStep settings={settings} draft={draft} />;
}

/** Why the business's own location cannot be created from here, or null when it can. */
function creationBlocked(settings: MerchantSettings): "address" | "japan" | null {
  const address = settings.businessAddress;
  if (!address?.street || !address.postalCode || !address.city || !address.country) {
    return "address";
  }
  return NO_LOCATION_CREATION_COUNTRIES.includes(address.country) ? "japan" : null;
}

function LocationStep({ settings, draft }: { settings: MerchantSettings; draft: LinkDraft }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const navigation = useNavigation();
  const saved = useSettingsSaved();
  const fail = useSettingsFailure();
  const [locations, setLocations] = useState<StripeLocation[] | null>(draft.locations);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"reading" | "creating" | "saving" | null>(
    draft.locations === null ? "reading" : null
  );
  const stripe = { key: draft.key };

  /** Reads the account's locations; `busy` is "reading" meanwhile (set by the caller). */
  const fetchLocations = () =>
    listLocations(stripe).then(
      (listed) => {
        setLocations(listed);
        setBusy(null);
      },
      (reason: unknown) => {
        logStripeFailure("Reading the Stripe locations failed", reason);
        setError(stripeErrorMessage(reason, t));
        setBusy(null);
      }
    );
  const read = () => {
    setBusy("reading");
    setError(null);
    void fetchLocations();
  };
  useEffect(() => {
    // Busy "reading" from the start when the draft holds none.
    if (draft.locations === null) void fetchLocations();
    // Once, for the draft this step opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The location linked, else the first one: one choice always made while there is one.
  const selected =
    locations?.find((location) => location.id === chosen) ??
    locations?.find((location) => location.id === settings.bankCard?.locationId) ??
    locations?.[0] ??
    null;
  const blocked = creationBlocked(settings);

  const create = async () => {
    const address = settings.businessAddress;
    if (blocked !== null || !address?.country) return;
    setBusy("creating");
    setError(null);
    try {
      const created = await createLocation(stripe, {
        name: settings.businessName,
        line1: address.street,
        postalCode: address.postalCode,
        city: address.city,
        country: address.country
      });
      setLocations((current) => [created, ...(current ?? [])]);
      setChosen(created.id);
    } catch (reason) {
      logStripeFailure("Creating a Stripe location failed", reason);
      setError(
        reason instanceof StripeApiError && reason.code === "refused"
          ? t("bankCard.settings.locationStep.refused", { reason: reason.reason ?? "" })
          : stripeErrorMessage(reason, t)
      );
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!selected) return;
    setBusy("saving");
    setError(null);
    try {
      // The key may take payments there: what the phones' reader asks Stripe for.
      await createConnectionToken(stripe, selected.id);
    } catch (reason) {
      logStripeFailure("Checking the Stripe key's location failed", reason);
      setError(stripeErrorMessage(reason, t));
      setBusy(null);
      return;
    }
    const linked = settings.bankCard !== null;
    try {
      await linkBankCard({
        key: draft.key,
        locationId: selected.id,
        locationName: selected.name,
        country: selected.country
      });
    } catch (reason) {
      fail(reason, "settings-bank-card");
      setBusy(null);
      return;
    }
    setLinkDraft(null);
    if (draft.replacing) noteKeyReplaced();
    else if (!linked) {
      saved("settings-bank-card", t("bankCard.settings.linked"), t("bankCard.settings.linkedBody"));
    }
    setBusy(null);
    // Back to "Bank card" with its parameters (opened from a sale: useBackToSale). Not
    // `router.dismissTo`, whose return replaces them.
    navigation.dispatch(StackActions.popTo("bank-card/index", undefined, { merge: true }));
  };

  return (
    <SettingsPage
      title={t("bankCard.settings.locationStep.title")}
      testID="bank-card-location-page"
    >
      <View>
        <Text accessibilityRole="header" style={styles.heading}>
          {t("bankCard.settings.locationStep.heading")}
        </Text>
        <Lead>{t("bankCard.settings.locationStep.lead")}</Lead>
      </View>
      {error ? (
        <Callout tone="error" testID="bank-card-location-error">
          {error}
        </Callout>
      ) : null}
      {busy === "reading" ? (
        <View style={styles.reading}>
          <Spinner size={28} testID="bank-card-locations-reading" />
        </View>
      ) : locations === null ? (
        <Button variant="secondary" size="md" onPress={read} testID="bank-card-locations-retry">
          {t("bankCard.settings.readerRetry")}
        </Button>
      ) : (
        <>
          <View style={styles.list}>
            <GroupLabel>{t("bankCard.settings.locationStep.list")}</GroupLabel>
            {locations.length === 0 ? (
              <Text style={styles.empty} testID="bank-card-locations-none">
                {t("bankCard.settings.locationStep.none")}
              </Text>
            ) : (
              <View style={styles.choices} accessibilityRole="radiogroup">
                {locations.map((location) => (
                  <OptionCard
                    key={location.id}
                    title={location.name}
                    description={[location.line1, location.city].filter((part) => part).join(", ")}
                    leading={<Icon name="store" size={18} color={colors.text.primary} />}
                    selected={selected?.id === location.id}
                    disabled={busy !== null}
                    onPress={() => setChosen(location.id)}
                    testID={`bank-card-location-${location.id}`}
                  />
                ))}
              </View>
            )}
          </View>
          <SettingsCard>
            <SettingsRow
              icon="plus"
              label={t("bankCard.settings.locationStep.create")}
              caption={
                blocked === "address"
                  ? t("bankCard.settings.locationStep.createNeedsAddress")
                  : blocked === "japan"
                    ? t("bankCard.settings.locationStep.createJapan")
                    : t("bankCard.settings.locationStep.createCaption")
              }
              captionWarning={blocked !== null}
              trailing={busy === "creating" ? <Spinner size={18} /> : undefined}
              onPress={blocked === null && busy === null ? () => void create() : undefined}
              wrap
              testID="bank-card-location-create"
            />
          </SettingsCard>
          <Button
            variant="primary"
            loading={busy === "saving"}
            disabled={selected === null || (busy !== null && busy !== "saving")}
            onPress={() => void confirm()}
            testID="bank-card-location-continue"
          >
            {t("bankCard.settings.locationStep.continue")}
          </Button>
        </>
      )}
    </SettingsPage>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  heading: { ...sans(700), fontSize: type.title, color: colors.text.primary },
  steps: { gap: space[6], paddingVertical: space[6], paddingHorizontal: space[5] },
  step: { flexDirection: "row", gap: space[5] },
  stepNumber: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: palette.orange,
    alignItems: "center",
    justifyContent: "center"
  },
  stepNumberText: { ...sans(700), fontSize: type.label, color: palette.ink },
  stepTexts: { flex: 1, minWidth: 0, gap: 2 },
  stepTitle: { ...sans(700), fontSize: type.body, color: colors.text.primary },
  stepCaption: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.45,
    color: colors.text.secondary
  },
  stepAction: { flexDirection: "row", marginTop: space[3] },
  reading: { alignItems: "center", paddingVertical: space[8] },
  list: { gap: space[3] },
  choices: { gap: space[4] },
  empty: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.prose,
    color: colors.text.secondary
  }
}));
