import { isReferenceCurrency } from "@/config/payout-currencies";
import { BTC_UNIT, SATS_UNIT } from "@/lib/terminal/pos-unit";

/*
 * The point of sale's currency on this device ("Currency of the till"): what its keypad, articles,
 * scan and basket count in, when it is not the account's reference currency, and the currencies
 * chosen last. Each device of the business picks its own; nothing goes to the account, whose
 * reference currency does not change. "Log out" forgets it (device-wipe.ts).
 */

/**
 * Storage key, on the device only. Never rename it: installed apps keep the choice there. One per
 * profile slot (src/lib/profiles/slots.ts: `slotKey`).
 */
export const POS_CURRENCY_STORE_KEY = "terminal-pos-currency";

/** Format of the stored record. A change of format needs a new version. */
const VERSION = 1;

/** How many currencies chosen last are kept, the newest first. */
export const RECENT_UNITS = 3;

export type PosCurrencyChoice = {
  /**
   * The unit chosen: a reference currency's code, "SAT" or "BTC" (pos-unit.ts); null for the
   * account's reference currency, followed when it changes.
   */
  currency: string | null;
  /** The fiat currencies chosen last on this device, the newest first, at most RECENT_UNITS. */
  recent: readonly string[];
};

/** Nothing chosen on this device: the reference currency, no recent one. */
export const NO_POS_CURRENCY: PosCurrencyChoice = { currency: null, recent: [] };

/** A unit the till can count in: a reference currency, sats or bitcoin. */
export function isPosUnitCode(code: unknown): code is string {
  return (
    typeof code === "string" &&
    (code === SATS_UNIT || code === BTC_UNIT || isReferenceCurrency(code))
  );
}

export function serializePosCurrency(choice: PosCurrencyChoice): string {
  return JSON.stringify({ version: VERSION, currency: choice.currency, recent: choice.recent });
}

/**
 * A stored record, null when absent, damaged or of another version (a newer app's: never written
 * over without the user's choice). An unknown unit (a currency no longer offered) reads as none,
 * the reference currency; the recent ones keep only known, distinct fiat currencies.
 */
export function parseStoredPosCurrency(stored: string | null): PosCurrencyChoice | null {
  if (stored === null) return null;
  try {
    const value = JSON.parse(stored) as { version?: unknown; currency?: unknown; recent?: unknown };
    if (value === null || typeof value !== "object" || value.version !== VERSION) return null;
    const recent: string[] = [];
    for (const code of Array.isArray(value.recent) ? (value.recent as unknown[]) : []) {
      if (recent.length === RECENT_UNITS) break;
      if (typeof code === "string" && isReferenceCurrency(code) && !recent.includes(code)) {
        recent.push(code);
      }
    }
    return { currency: isPosUnitCode(value.currency) ? value.currency : null, recent };
  } catch {
    return null;
  }
}

/**
 * The choice after `code` is picked: none when it is the reference currency (the till follows it
 * again), and a fiat currency other than the reference first among the recent ones.
 */
export function choosePosUnit(
  choice: PosCurrencyChoice,
  code: string,
  reference: string
): PosCurrencyChoice {
  const fiat = code !== SATS_UNIT && code !== BTC_UNIT && code !== reference;
  return {
    currency: code === reference ? null : code,
    recent: fiat
      ? [code, ...choice.recent.filter((kept) => kept !== code)].slice(0, RECENT_UNITS)
      : choice.recent
  };
}
