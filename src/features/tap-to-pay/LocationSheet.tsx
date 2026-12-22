import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Keyboard,
  ScrollView,
  View,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance
} from "react-native";

import { CountryPicker } from "@/components/CountryPicker";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { SCROLL_FADE_HEIGHT, ScrollFade, useMoreBelow } from "@/components/ui/scroll-fade";
import { Select } from "@/components/ui/Select";
import { Sheet } from "@/components/ui/Sheet";
import { TextField } from "@/components/ui/TextField";
import { locationAddressFields, NO_LOCATION_CREATION_COUNTRIES } from "@/config/tap-to-pay";
import type { Language } from "@/i18n/languages";
import { getCountryName } from "@/lib/countries";
import { BUSINESS_ADDRESS_FIELD_MAX_LENGTH, type MerchantSettings } from "@/lib/settings/merchant";
import { MAX_LOCATION_NAME_LENGTH } from "@/lib/tap-to-pay/link";
import {
  createLocation,
  StripeApiError,
  type StripeCall,
  type StripeLocation
} from "@/lib/tap-to-pay/stripe-api";
import { makeStyles, space, useTheme } from "@/theme";

import { checkLocationForm, initialLocationForm, type LocationFormField } from "./location-form";
import { logStripeFailure, stripeErrorMessage } from "./stripe-failure";

/**
 * "New location", over the location step (BankCardSteps.tsx): the location's name and address,
 * filled in with what the account knows of the business, created in the merchant's Stripe account.
 * Open from its mount; `onHidden` once it is out of sight, with the location created, or null when
 * it was closed without one: its caller unmounts it then, so that each opening starts afresh.
 */
export function LocationSheet({
  stripe,
  settings,
  locations,
  onHidden
}: {
  stripe: StripeCall;
  settings: MerchantSettings;
  /** The account's locations listed so far. */
  locations: readonly StripeLocation[];
  onHidden: (created: StripeLocation | null) => void;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const [form, setForm] = useState(() => initialLocationForm(settings, locations));
  const [missing, setMissing] = useState<readonly LocationFormField[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<StripeLocation | null>(null);
  const [open, setOpen] = useState(true);
  // The countries' panel, kept until it has slid out (`onHidden`).
  const [picker, setPicker] = useState<"open" | "leaving" | null>(null);
  const { scroll, moreBelow, row, reveal } = useFieldInSight();

  const { shown } = locationAddressFields(form.country);
  const japan = form.country !== null && NO_LOCATION_CREATION_COUNTRIES.includes(form.country);
  const errorOf = (name: LocationFormField) =>
    missing.includes(name) ? t("bankCard.settings.locationForm.required") : null;

  const pickCountry = (country: string) => {
    setForm((current) => ({ ...current, country }));
    // What was said was about the country before: another one asks for other fields.
    setMissing([]);
    setError(null);
  };

  const create = async () => {
    Keyboard.dismiss();
    setError(null);
    const checked = checkLocationForm(form);
    if ("missing" in checked) {
      setMissing(checked.missing);
      reveal(checked.missing[0]!);
      return;
    }
    setCreating(true);
    try {
      setCreated(await createLocation(stripe, checked.location));
      setOpen(false);
    } catch (reason) {
      logStripeFailure("Creating a Stripe location failed", reason);
      setError(
        reason instanceof StripeApiError && reason.code === "refused"
          ? t("bankCard.settings.locationStep.refused", { reason: reason.reason ?? "" })
          : stripeErrorMessage(reason, t)
      );
      setCreating(false);
    }
  };

  const field = (name: Exclude<LocationFormField, "country">, label: string) => ({
    label,
    value: form[name],
    onChangeText: (value: string) => {
      setForm((current) => ({ ...current, [name]: value }));
      setMissing((current) => current.filter((other) => other !== name));
    },
    onFocus: () => reveal(name),
    maxLength: name === "name" ? MAX_LOCATION_NAME_LENGTH : BUSINESS_ADDRESS_FIELD_MAX_LENGTH,
    returnKeyType: "done" as const,
    disabled: creating,
    error: errorOf(name),
    testID: `location-form-${name}`
  });

  return (
    <Sheet
      title={t("bankCard.settings.locationForm.title")}
      subtitle={t("bankCard.settings.locationForm.subtitle")}
      closeLabel={t("settings.close")}
      visible={open}
      onClose={() => setOpen(false)}
      onHidden={() => onHidden(created)}
      dismissible={!creating}
      over={
        picker ? (
          <CountryPicker
            title={t("settings.address.country")}
            visible={picker === "open"}
            value={form.country}
            suggested={settings.detectedCountry}
            onSelect={pickCountry}
            onClose={() => setPicker("leaving")}
            onHidden={() => setPicker(null)}
          />
        ) : null
      }
      testID="location-form"
    >
      <View style={styles.box} collapsable={false}>
        <ScrollView
          {...scroll}
          style={styles.scroll}
          contentContainerStyle={styles.fields}
          keyboardShouldPersistTaps="handled"
          testID="location-form-scroll"
        >
          <View {...row("name")}>
            <TextField {...field("name", t("bankCard.settings.locationForm.name"))} />
          </View>
          <View {...row("line1")}>
            <TextField
              autoComplete="street-address"
              {...field("line1", t("settings.address.street"))}
            />
          </View>
          {shown.includes("line2") ? (
            <View {...row("line2")}>
              <TextField {...field("line2", t("bankCard.settings.locationForm.line2"))} />
            </View>
          ) : null}
          <View style={styles.cityRow} {...row("postalCode", "city")}>
            <TextField
              autoComplete="postal-code"
              style={styles.postal}
              {...field("postalCode", t("settings.address.postalCode"))}
            />
            <TextField style={styles.city} {...field("city", t("settings.address.city"))} />
          </View>
          <View {...row("country")}>
            <Select
              label={t("settings.address.country")}
              value={form.country ? getCountryName(form.country, i18n.language as Language) : null}
              onPress={() => setPicker("open")}
              disabled={creating}
              error={errorOf("country")}
              testID="location-form-country"
            />
          </View>
          {shown.includes("state") ? (
            <View {...row("state")}>
              <TextField {...field("state", t("bankCard.settings.locationForm.state"))} />
            </View>
          ) : null}
        </ScrollView>
        {moreBelow ? <ScrollFade color={colors.background.surface} /> : null}
      </View>
      {japan ? (
        <Callout tone="warning" testID="location-form-japan">
          {t("bankCard.settings.locationStep.createJapan")}
        </Callout>
      ) : error ? (
        <Callout tone="error" testID="location-form-error">
          {error}
        </Callout>
      ) : null}
      <Button
        variant="primary"
        loading={creating}
        disabled={japan}
        onPress={() => void create()}
        testID="location-form-create"
      >
        {t("bankCard.settings.locationForm.create")}
      </Button>
    </Sheet>
  );
}

/**
 * Keeps in sight the field in use, or the first one missing, when the panel cannot hold the form:
 * scrolled to when it is asked for, and again as the keyboard takes room from the fields.
 */
function useFieldInSight() {
  const fold = useMoreBelow();
  const ref = useRef<ScrollViewInstance>(null);
  const rows = useRef<Partial<Record<LocationFormField, { y: number; height: number }>>>({});
  const viewport = useRef(0);
  const offset = useRef(0);
  const wanted = useRef<LocationFormField | null>(null);

  const scrollToWanted = () => {
    const at = wanted.current && rows.current[wanted.current];
    if (!at || viewport.current === 0) return;
    // Clear of the fade over the bottom edge.
    const lowest = at.y + at.height + SCROLL_FADE_HEIGHT - viewport.current;
    // The top of a row taller than what shows comes first.
    const y = Math.min(at.y, Math.max(offset.current, lowest));
    if (y !== offset.current) ref.current?.scrollTo({ y, animated: false });
  };

  return {
    moreBelow: fold.moreBelow,
    /** Of the ScrollView. */
    scroll: {
      ref,
      onLayout: (event: LayoutChangeEvent) => {
        fold.onLayout(event);
        viewport.current = event.nativeEvent.layout.height;
        scrollToWanted();
      },
      onContentSizeChange: fold.onContentSizeChange,
      onScroll: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
        fold.onScroll(event);
        offset.current = event.nativeEvent.contentOffset.y;
      },
      scrollEventThrottle: fold.scrollEventThrottle
    },
    /** Of the row that holds these fields, a child of the ScrollView's content. */
    row: (...names: LocationFormField[]) => ({
      onLayout: ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
        for (const name of names) rows.current[name] = { y: layout.y, height: layout.height };
      }
    }),
    reveal: (name: LocationFormField) => {
      wanted.current = name;
      scrollToWanted();
    }
  };
}

const useStyles = makeStyles(() => ({
  // Shrinks to what the panel leaves it: the fields scroll, the message and the button stay.
  box: { flexShrink: 1 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  fields: { gap: space[4] },
  cityRow: { flexDirection: "row", gap: space[4] },
  postal: { width: 120 },
  city: { flex: 1 }
}));
