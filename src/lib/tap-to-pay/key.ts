/*
 * The Stripe key that takes bank cards: a restricted key (`rk_live_…`, `rk_test_…`) the merchant
 * creates with three permissions only (STRIPE_KEY_CREATION_URL). A secret key (`sk_…`) can do
 * anything on the account and a publishable one (`pk_…`) cannot open a reader: both are refused.
 * The key is never logged nor shown whole.
 */

const RESTRICTED_KEY = /^rk_(live|test)_[A-Za-z0-9]{8,240}$/;

export type StripeKeyMode = "live" | "test";

export type KeyCheck =
  { key: string; mode: StripeKeyMode } | { error: "empty" | "secret" | "publishable" | "invalid" };

/** The key typed or pasted, trimmed, or why it is not one the app takes. */
export function checkStripeKey(input: string): KeyCheck {
  const key = input.trim();
  if (key === "") return { error: "empty" };
  if (/^sk_(live|test)_/.test(key)) return { error: "secret" };
  if (/^pk_(live|test)_/.test(key)) return { error: "publishable" };
  const match = RESTRICTED_KEY.exec(key);
  if (!match) return { error: "invalid" };
  return { key, mode: match[1] as StripeKeyMode };
}

/** Whether `key` is one the app takes (checkStripeKey), exactly as saved. */
export function isStripeKey(key: unknown): key is string {
  return typeof key === "string" && RESTRICTED_KEY.test(key);
}

/** A test key's payments are simulated: no real money, in the staging app's history only. */
export function isTestKey(key: string): boolean {
  return key.startsWith("rk_test_");
}

/** The key as the settings show it: its kind, then its last 4 characters ("rk_live_…7Qx2"). */
export function maskStripeKey(key: string): string {
  const prefix = isTestKey(key) ? "rk_test_" : "rk_live_";
  return `${prefix}…${key.slice(-4)}`;
}
