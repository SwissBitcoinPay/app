import { isDomain } from "@/lib/domain-proof/domain";
import { httpsUrlOrigin } from "@/lib/https-url";

/*
 * The contact a business gives its customers ("Contact for your customers" of "Settings ›
 * Identity"): an email address, a website, or both, each on its own. Copied from the account's
 * settings to its devices, the employees' channels and the payment links, whose page shows it.
 *
 * Saved and published in one spelling only, ASCII: whatever reads one accepts that spelling alone
 * and repairs nothing. A link is anyone's to forge: nothing but an address `mailto:` takes as a
 * single recipient, and an https URL whose host is shown.
 */

/** Longest email address, and longest website. */
export const SUPPORT_CONTACT_MAX_LENGTH = 200;

/** Before the `@`: 1 to 64 characters that mean nothing in a `mailto:`, no dot at an end nor two. */
const LOCAL_PART = /^(?=.{1,64}$)[A-Za-z0-9_+-]+(?:\.[A-Za-z0-9_+-]+)*$/;

/** The contact as the settings, the devices and the links carry it: absent when none. */
export type SupportContactFields = {
  /** `local@domain`, the domain as isDomain takes it. */
  supportEmail?: string;
  /** An https URL (httpsUrlOrigin). */
  supportWebsite?: string;
};

/** The contact as a payer's page shows it, one of the two at least. */
export type SupportContact = {
  email: string | null;
  /** `host`: what is shown of it, with its port when it names one. */
  website: { url: string; host: string } | null;
};

/** An email address in its one spelling; null for anything else. */
export function parseSupportEmail(value: unknown): string | null {
  if (typeof value !== "string" || value.length > SUPPORT_CONTACT_MAX_LENGTH) return null;
  const at = value.indexOf("@");
  if (at === -1 || !LOCAL_PART.test(value.slice(0, at))) return null;
  return isDomain(value.slice(at + 1)) ? value : null;
}

/** A website in its one spelling, with what is shown of it; null for anything else. */
export function parseSupportWebsite(value: unknown): { url: string; host: string } | null {
  if (typeof value !== "string" || value.length > SUPPORT_CONTACT_MAX_LENGTH) return null;
  const origin = httpsUrlOrigin(value);
  if (!origin) return null;
  const { host, port } = origin;
  return { url: value, host: port === 443 ? host : `${host}:${port}` };
}

/** What a page shows of the two values read: one not valid leaves the other; null without any. */
export function supportContactOf(email: unknown, website: unknown): SupportContact | null {
  const contact = { email: parseSupportEmail(email), website: parseSupportWebsite(website) };
  return contact.email === null && contact.website === null ? null : contact;
}

/** The contact's fields of a record read or written: each only when valid. */
export function supportContactFields(record: {
  supportEmail?: unknown;
  supportWebsite?: unknown;
}): SupportContactFields {
  const email = parseSupportEmail(record.supportEmail);
  const website = parseSupportWebsite(record.supportWebsite);
  return {
    ...(email !== null ? { supportEmail: email } : {}),
    ...(website !== null ? { supportWebsite: website.url } : {})
  };
}

/** Whether two records hold the same contact. */
export function sameSupportContact(a: SupportContactFields, b: SupportContactFields): boolean {
  return a.supportEmail === b.supportEmail && a.supportWebsite === b.supportWebsite;
}

/**
 * The email address typed, as saved: trimmed, without a `mailto:`, its domain in lower case; ""
 * when emptied, null when it is not one.
 */
export function normalizeSupportEmail(typed: string): string | null {
  const text = typed.trim().replace(/^mailto:/i, "");
  if (text === "") return "";
  const domain = text.indexOf("@") + 1;
  return parseSupportEmail(text.slice(0, domain) + text.slice(domain).toLowerCase());
}

/**
 * The website typed, as saved: trimmed, `https://` added when it names no scheme, its host in lower
 * case; "" when emptied, null when it is not one (another scheme, an email address included).
 */
export function normalizeSupportWebsite(typed: string): string | null {
  const text = typed.trim();
  if (text === "") return "";
  const address = text.replace(/^https:\/\//i, "");
  const host = /^[^/?#]*/.exec(address)![0];
  // "http://…" and the like leave no valid host here: refused.
  return (
    parseSupportWebsite(`https://${host.toLowerCase()}${address.slice(host.length)}`)?.url ?? null
  );
}
