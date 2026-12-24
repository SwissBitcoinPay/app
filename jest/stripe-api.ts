/**
 * A fake of Stripe's REST API as the app calls it with a merchant's restricted key
 * (src/lib/tap-to-pay/stripe-api.ts): the Terminal connection tokens and locations, and the
 * Payment Links, in memory.
 * Routed by the global fetch of jest.setup.ts; emptied before each test (jest.after-env.ts).
 *
 * `addStripeAccount` makes an account and its key (the two Terminal permissions by default, as a key
 * made before the payment links took cards: `ALL_PERMISSIONS` for the three); `payStripeLink` pays
 * a Payment Link; `stripeOffline` makes every call fail as with no network; `stripeCalls` records
 * what was asked (never the key).
 */

export type FakeLocation = {
  id: string;
  display_name: string;
  address: {
    line1: string;
    line2?: string;
    city: string;
    postal_code: string;
    state?: string;
    country: string;
  };
};

type FakePaymentLink = {
  id: string;
  url: string;
  active: boolean;
  livemode: boolean;
  completed: number;
  /** What it was created with. */
  body: Record<string, string>;
};

type FakeAccount = {
  country: string;
  permissions: Set<string>;
  locations: FakeLocation[];
  paymentLinks: FakePaymentLink[];
};

export const TERMINAL_PERMISSIONS = [
  "rak_terminal_connection_token_write",
  "rak_terminal_location_write"
] as const;

export const ALL_PERMISSIONS = [...TERMINAL_PERMISSIONS, "rak_payment_links_write"] as const;

const accounts = new Map<string, FakeAccount>();
let offline = false;
let nextLocation = 1;
let nextPaymentLink = 1;

export const stripeCalls: { method: string; path: string; body: Record<string, string> }[] = [];

export function addStripeAccount({
  key,
  country = "CH",
  permissions = [...TERMINAL_PERMISSIONS],
  locations = []
}: {
  key: string;
  country?: string;
  permissions?: string[];
  locations?: { id?: string; name: string; city?: string; country?: string }[];
}): FakeAccount {
  const account: FakeAccount = {
    country,
    permissions: new Set(permissions),
    locations: locations.map((location) => ({
      id: location.id ?? `tml_Fake${nextLocation++}`,
      display_name: location.name,
      address: {
        line1: "Rue du Lac 1",
        city: location.city ?? "Lausanne",
        postal_code: "1000",
        country: location.country ?? country
      }
    })),
    paymentLinks: []
  };
  accounts.set(key, account);
  return account;
}

/** Revokes a key in Stripe: its calls answer 401. */
export function revokeStripeKey(key: string): void {
  accounts.delete(key);
}

/** The Payment Links of every account, in the order of their creation. */
export function stripePaymentLinks(): FakePaymentLink[] {
  return [...accounts.values()].flatMap((account) => account.paymentLinks);
}

/** The payer pays the Payment Link `id` by card; false when its page takes no payment. */
export function payStripeLink(id: string): boolean {
  const link = stripePaymentLinks().find((found) => found.id === id);
  if (!link?.active || link.completed > 0) return false;
  link.completed = 1;
  return true;
}

export function stripeOffline(value = true): void {
  offline = value;
}

export function resetStripeApi(): void {
  accounts.clear();
  offline = false;
  nextLocation = 1;
  nextPaymentLink = 1;
  stripeCalls.length = 0;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function stripeError(status: number, message: string, code?: string): Response {
  return json(
    { error: { type: "invalid_request_error", message, ...(code ? { code } : {}) } },
    status
  );
}

function locationObject(location: FakeLocation) {
  return { object: "terminal.location", livemode: false, metadata: {}, ...location };
}

function paymentLinkObject({ id, url, active, livemode, completed }: FakePaymentLink) {
  return {
    object: "payment_link",
    id,
    url,
    active,
    livemode,
    restrictions: { completed_sessions: { count: completed, limit: 1 } }
  };
}

function parseBody(body: unknown): Record<string, string> {
  if (typeof body !== "string" || body === "") return {};
  return Object.fromEntries(
    body.split("&").map((pair) => {
      const [name, value = ""] = pair.split("=");
      return [decodeURIComponent(name!), decodeURIComponent(value)];
    })
  );
}

function answer(url: URL, init: RequestInit | undefined): Response {
  const method = init?.method ?? "GET";
  const body = parseBody(init?.body);
  stripeCalls.push({ method, path: url.pathname, body });
  const auth = new Headers(init?.headers).get("Authorization") ?? "";
  const key = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length) : "";
  const account = accounts.get(key);
  if (!account) return stripeError(401, "Invalid API Key provided: rk_live_****");
  const needs = (permission: string) =>
    account.permissions.has(permission)
      ? null
      : stripeError(
          403,
          `The provided key 'rk_live_***' does not have the required permissions for this endpoint on account 'acct_1Fake'. Having the '${permission}' permission would allow this request to continue.`
        );
  if (url.pathname === "/v1/terminal/connection_tokens" && method === "POST") {
    const missing = needs("rak_terminal_connection_token_write");
    if (missing) return missing;
    if (body.location && !account.locations.some((location) => location.id === body.location)) {
      return stripeError(404, `No such location: '${body.location}'`, "resource_missing");
    }
    return json({ object: "terminal.connection_token", secret: "pst_test_FakeToken" });
  }
  if (url.pathname === "/v1/terminal/locations" && method === "GET") {
    const missing = needs("rak_terminal_location_write");
    if (missing) return missing;
    return json({
      object: "list",
      data: account.locations.map(locationObject),
      has_more: false,
      url: "/v1/terminal/locations"
    });
  }
  if (url.pathname === "/v1/terminal/locations" && method === "POST") {
    const missing = needs("rak_terminal_location_write");
    if (missing) return missing;
    const country = body["address[country]"] ?? "";
    if (country !== account.country) {
      return stripeError(400, "The location's country must be the account's country.");
    }
    const created: FakeLocation = {
      id: `tml_Fake${nextLocation++}`,
      display_name: body.display_name ?? "",
      address: {
        line1: body["address[line1]"] ?? "",
        line2: body["address[line2]"],
        city: body["address[city]"] ?? "",
        postal_code: body["address[postal_code]"] ?? "",
        state: body["address[state]"],
        country
      }
    };
    account.locations.push(created);
    return json(locationObject(created));
  }
  const single = /^\/v1\/terminal\/locations\/([^/]+)$/.exec(url.pathname);
  if (single && method === "GET") {
    const missing = needs("rak_terminal_location_write");
    if (missing) return missing;
    const found = account.locations.find((location) => location.id === single[1]);
    return found
      ? json(locationObject(found))
      : stripeError(404, `No such location: '${single[1]}'`, "resource_missing");
  }
  if (url.pathname === "/v1/payment_links") {
    const missing = needs("rak_payment_links_write");
    if (missing) return missing;
    if (method === "GET") {
      return json({
        object: "list",
        data: account.paymentLinks.map(paymentLinkObject),
        has_more: false,
        url: "/v1/payment_links"
      });
    }
    const livemode = !key.startsWith("rk_test_");
    const number = nextPaymentLink++;
    const created: FakePaymentLink = {
      id: `plink_Fake${number}`,
      url: `https://buy.stripe.com/${livemode ? "" : "test_"}Fake${number}`,
      active: true,
      livemode,
      completed: 0,
      body
    };
    account.paymentLinks.push(created);
    return json(paymentLinkObject(created));
  }
  const paymentLink = /^\/v1\/payment_links\/([^/]+)$/.exec(url.pathname);
  if (paymentLink) {
    const missing = needs("rak_payment_links_write");
    if (missing) return missing;
    const found = account.paymentLinks.find((link) => link.id === paymentLink[1]);
    if (!found) {
      return stripeError(404, `No such payment link: '${paymentLink[1]}'`, "resource_missing");
    }
    if (method === "POST" && body.active === "false") found.active = false;
    return json(paymentLinkObject(found));
  }
  return stripeError(404, "Unrecognized request URL");
}

/** Stripe's API's answer to `input`, or null for another host. */
export function tryFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> | null {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.origin !== "https://api.stripe.com") return null;
  if (offline) return Promise.reject(new TypeError("Network request failed"));
  return Promise.resolve(answer(url, init));
}
