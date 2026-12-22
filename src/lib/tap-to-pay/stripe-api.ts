import { STRIPE_API_ORIGIN } from "@/config/tap-to-pay";

import { isLocationId, isLocationName, MAX_LOCATION_NAME_LENGTH } from "./link";

/*
 * Stripe's REST API, called by the device itself with the merchant's restricted key (no server of
 * sattle.me in between): a connection token for the reader of the phone (Stripe Terminal's SDK
 * asks for one when it connects), and the account's Terminal locations. Bodies are form-encoded,
 * as Stripe's API takes them; every answer is checked before use. The key is never logged.
 */

/** How long a call may take, its body included. */
export const STRIPE_TIMEOUT_MS = 15_000;

export type StripeApiErrorCode =
  /** The key is not one of the account (revoked, mistyped): 401. */
  | "unknownKey"
  /** The key lacks a permission (`permission` names it when Stripe does): 403. */
  | "permission"
  /** The location is not one of the account (deleted in Stripe): 404. */
  | "locationUnknown"
  /** Stripe refused the request itself (`reason`: its message): another 4xx. */
  | "refused"
  /** No answer: offline, timeout, or Stripe failing (429, 5xx). */
  | "network"
  /** An answer out of shape. */
  | "invalidResponse";

export class StripeApiError extends Error {
  readonly code: StripeApiErrorCode;
  /** The permission the key lacks (`rak_…`), when Stripe named it. */
  readonly permission: string | null;
  /** Stripe's own message, for "refused". */
  readonly reason: string | null;

  constructor(
    code: StripeApiErrorCode,
    message: string,
    {
      permission = null,
      reason = null,
      cause
    }: { permission?: string | null; reason?: string | null; cause?: unknown } = {}
  ) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = "StripeApiError";
    this.code = code;
    this.permission = permission;
    this.reason = reason;
  }
}

export type StripeLocation = {
  id: string;
  name: string;
  /** ISO 3166-1 alpha-2, upper case. */
  country: string;
  /** The address's first line and city, as Stripe has them ("" when none). */
  line1: string;
  city: string;
};

export type NewLocation = {
  name: string;
  line1: string;
  /** As the postal code, the city and the state: empty or absent, it is not sent. */
  line2?: string;
  postalCode: string;
  city: string;
  state?: string;
  country: string;
};

/** The key a call is made with, and the fetch it goes through (tests: the fake API). */
export type StripeCall = { key: string; fetchImpl?: typeof fetch };

function formBody(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
    .join("&");
}

/** The longest part of Stripe's message kept. */
const MAX_REASON_LENGTH = 300;

function errorOf(status: number, body: unknown): StripeApiError {
  const error = (body as { error?: { message?: unknown; code?: unknown } } | null)?.error;
  const message = typeof error?.message === "string" ? error.message : "";
  if (status === 401) return new StripeApiError("unknownKey", "Stripe refused the key");
  if (status === 403) {
    const permission = /\b(rak_[a-z_]+)\b/.exec(message)?.[1] ?? null;
    return new StripeApiError("permission", "The key lacks a permission", { permission });
  }
  if (status === 404) return new StripeApiError("locationUnknown", "Stripe has no such location");
  if (status === 429 || status >= 500) {
    return new StripeApiError("network", `Stripe answered ${status}`);
  }
  // Stripe's message quotes no key (it names keys by their prefix and last characters at most).
  const reason = message.replace(/\b(sk|rk|pk)_(live|test)_[A-Za-z0-9]+/g, "$1_$2_…").trim();
  return new StripeApiError("refused", `Stripe refused the request (${status})`, {
    reason: reason === "" ? null : reason.slice(0, MAX_REASON_LENGTH)
  });
}

async function call(
  { key, fetchImpl = fetch }: StripeCall,
  method: "GET" | "POST",
  path: string,
  fields?: Record<string, string>
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), STRIPE_TIMEOUT_MS);
  try {
    let response: Response;
    try {
      response = await fetchImpl(`${STRIPE_API_ORIGIN}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${key}`,
          Accept: "application/json",
          ...(fields ? { "Content-Type": "application/x-www-form-urlencoded" } : {})
        },
        ...(fields ? { body: formBody(fields) } : {}),
        redirect: "error",
        signal: controller.signal
      });
    } catch (cause) {
      throw new StripeApiError("network", `${method} ${path} failed`, { cause });
    }
    let body: unknown = null;
    try {
      body = await response.json();
    } catch (cause) {
      if (response.ok) {
        throw new StripeApiError("invalidResponse", "Stripe's answer is not JSON", { cause });
      }
    }
    if (!response.ok) throw errorOf(response.status, body);
    return body;
  } finally {
    clearTimeout(timer);
  }
}

function parseLocation(value: unknown): StripeLocation | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  if (v.object !== "terminal.location" || !isLocationId(v.id)) return null;
  const address = v.address as Record<string, unknown> | null | undefined;
  const country = address?.country;
  if (typeof country !== "string" || !/^[A-Z]{2}$/.test(country)) return null;
  const name = typeof v.display_name === "string" ? v.display_name.trim() : "";
  return {
    id: v.id,
    // A location without a name shows its id: never an empty row.
    name: isLocationName(name) ? name : v.id,
    country,
    line1: typeof address?.line1 === "string" ? address.line1 : "",
    city: typeof address?.city === "string" ? address.city : ""
  };
}

/** Most locations listed: Stripe's largest page. More are not shown (none to pick among them). */
export const MAX_LOCATIONS = 100;

/** The account's Terminal locations, as Stripe lists them (its first page). */
export async function listLocations(stripe: StripeCall): Promise<StripeLocation[]> {
  const body = await call(stripe, "GET", `/v1/terminal/locations?limit=${MAX_LOCATIONS}`);
  const data = (body as { object?: unknown; data?: unknown } | null)?.data;
  if ((body as { object?: unknown } | null)?.object !== "list" || !Array.isArray(data)) {
    throw new StripeApiError("invalidResponse", "Stripe's list of locations is out of shape");
  }
  // A location out of shape is left out, the others stay.
  return data.map(parseLocation).filter((location) => location !== null);
}

/** One location of the account; StripeApiError "locationUnknown" once deleted. */
export async function getLocation(stripe: StripeCall, id: string): Promise<StripeLocation> {
  if (!isLocationId(id)) throw new StripeApiError("locationUnknown", "Not a location id");
  const location = parseLocation(await call(stripe, "GET", `/v1/terminal/locations/${id}`));
  if (!location || location.id !== id) {
    throw new StripeApiError("invalidResponse", "Stripe's location is out of shape");
  }
  return location;
}

/**
 * Creates a location with the name and address given. A part of the address left empty is not sent:
 * which ones a country requires is Stripe's to say (locationAddressFields).
 */
export async function createLocation(
  stripe: StripeCall,
  location: NewLocation
): Promise<StripeLocation> {
  const { line2, state, postalCode, city } = location;
  const created = parseLocation(
    await call(stripe, "POST", "/v1/terminal/locations", {
      display_name: location.name.trim().slice(0, MAX_LOCATION_NAME_LENGTH),
      "address[line1]": location.line1,
      ...(line2 ? { "address[line2]": line2 } : {}),
      ...(postalCode ? { "address[postal_code]": postalCode } : {}),
      ...(city ? { "address[city]": city } : {}),
      ...(state ? { "address[state]": state } : {}),
      "address[country]": location.country
    })
  );
  if (!created) throw new StripeApiError("invalidResponse", "Stripe's location is out of shape");
  return created;
}

/**
 * A connection token for the phone's reader at `locationId`: what Stripe Terminal's SDK asks for
 * whenever it connects (its token provider).
 */
export async function createConnectionToken(
  stripe: StripeCall,
  locationId: string
): Promise<string> {
  const body = await call(stripe, "POST", "/v1/terminal/connection_tokens", {
    location: locationId
  });
  const v = body as { object?: unknown; secret?: unknown } | null;
  if (v?.object !== "terminal.connection_token" || typeof v.secret !== "string" || !v.secret) {
    throw new StripeApiError("invalidResponse", "Stripe's connection token is out of shape");
  }
  return v.secret;
}
