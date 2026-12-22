import { locationAddressFields } from "@/config/tap-to-pay";
import { normalizeAddressLine } from "@/features/settings/account-settings";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { isLocationName, MAX_LOCATION_NAME_LENGTH } from "@/lib/tap-to-pay/link";
import type { NewLocation, StripeLocation } from "@/lib/tap-to-pay/stripe-api";

/*
 * The form of a new Stripe location (LocationSheet.tsx): what it starts with, and what is sent of
 * it. What is typed is the location's alone: the business's name and address in the account's
 * settings stay as they are.
 */

export type LocationForm = {
  name: string;
  line1: string;
  line2: string;
  postalCode: string;
  city: string;
  /** ISO 3166-1 alpha-2; null: none picked. */
  country: string | null;
  state: string;
};

export type LocationFormField = keyof LocationForm;

/**
 * The form as it opens: the business's name and address, as far as the account knows them. Without
 * a country in its address, the one of the Stripe account (its locations are all there), else the
 * one detected.
 */
export function initialLocationForm(
  settings: Pick<MerchantSettings, "businessName" | "businessAddress" | "detectedCountry">,
  locations: readonly StripeLocation[]
): LocationForm {
  const address = settings.businessAddress;
  return {
    name: settings.businessName,
    line1: address?.street ?? "",
    line2: "",
    postalCode: address?.postalCode ?? "",
    city: address?.city ?? "",
    country: address?.country ?? locations[0]?.country ?? settings.detectedCountry,
    state: ""
  };
}

/**
 * The location to create, or the fields still missing in the order they show. A field its country
 * does not show is not sent, whatever was typed before the country changed.
 */
export function checkLocationForm(
  form: LocationForm
): { location: NewLocation } | { missing: LocationFormField[] } {
  const { shown, required } = locationAddressFields(form.country);
  const name = form.name.trim().slice(0, MAX_LOCATION_NAME_LENGTH).trim();
  const line = (field: "line2" | "postalCode" | "city" | "state") =>
    shown.includes(field) ? normalizeAddressLine(form[field]) : "";
  const location = {
    name,
    line1: normalizeAddressLine(form.line1),
    line2: line("line2"),
    postalCode: line("postalCode"),
    city: line("city"),
    state: line("state")
  };
  const missing: LocationFormField[] = [];
  if (!isLocationName(name)) missing.push("name");
  if (location.line1 === "") missing.push("line1");
  for (const field of ["line2", "postalCode", "city"] as const) {
    if (required.includes(field) && location[field] === "") missing.push(field);
  }
  if (form.country === null) missing.push("country");
  if (required.includes("state") && location.state === "") missing.push("state");
  if (missing.length > 0 || form.country === null) return { missing };
  return { location: { ...location, country: form.country } };
}
