import {
  PROMOTION_HANDLE_MAX_LENGTH,
  PROMOTION_NAME_MAX_LENGTH,
  PROMOTION_WEBSITE_MAX_LENGTH
} from "@/config/promotion";
import { parseDomain } from "@/lib/domain-proof/domain";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { oneLine } from "@/lib/text";

/*
 * The form of "Promote my business for free" (PromotionSettings.tsx): what the merchant tells
 * sattle.me to announce its business, written into a mail it sends itself (mail-text.ts). Only the
 * name and one link at least (its website, its X or Instagram account) are needed: the mail's
 * sender shows that it speaks for the business, and the rest (its type, its town) is found from
 * its links. Kept in the screen's state only: nothing is saved.
 *
 * Every value goes into a line of the mail: one line each (oneLine), so that a field can never
 * write another line of it.
 */

/** The form as typed. */
export type PromotionForm = {
  name: string;
  /** A website, with or without its scheme. */
  website: string;
  /** An X account: `@name`, `name` or its profile's link. */
  x: string;
  /** An Instagram account: `@name`, `name` or its profile's link. */
  instagram: string;
};

/** What the mail says: the form checked, each value on one line; null when not given. */
export type Promotion = {
  name: string;
  /** With its scheme: `https://` added when typed without one. */
  website: string | null;
  /** The handle alone, without `@`. */
  x: string | null;
  /** The handle alone, without `@`. */
  instagram: string | null;
};

/** A field that can be wrong, and `links`: none of the three links given. */
export type PromotionField = "name" | "website" | "x" | "instagram" | "links";

export type PromotionError =
  "nameMissing" | "tooLong" | "websiteInvalid" | "xInvalid" | "instagramInvalid" | "linkMissing";

export type PromotionErrors = Partial<Record<PromotionField, PromotionError>>;

/**
 * The form as it opens: what the app knows already. The business's name, and its verified domain
 * as its website, shown as the domain alone (the mail gives it with `https://`).
 */
export function initialPromotionForm(
  settings: Pick<MerchantSettings, "businessName" | "domain">
): PromotionForm {
  return {
    name: settings.businessName,
    website: settings.domain ? settings.domain.name : "",
    x: "",
    instagram: ""
  };
}

/** A scheme before a website's host (`https://`). */
const SCHEME = /^([a-z][a-z0-9+.-]*):\/\//i;

/**
 * A website as the mail gives it: http(s) only (`https://` when typed without a scheme), its host
 * a domain name as the verified domain takes it (in lower case, never an IP address nor
 * `localhost`), then its port, path and query as typed. Null when it is not one: anything else
 * than a domain before its path, a user's name in it (`user@host`), a space.
 */
export function normalizeWebsite(input: string): string | null {
  const text = oneLine(input);
  if (text === "" || /\s/.test(text)) return null;
  const scheme = SCHEME.exec(text);
  const protocol = scheme ? scheme[1]!.toLowerCase() : "https";
  if (protocol !== "http" && protocol !== "https") return null;
  const rest = scheme ? text.slice(scheme[0].length) : text;
  const end = rest.search(/[/?#]/);
  const authority = end === -1 ? rest : rest.slice(0, end);
  const path = end === -1 ? "" : rest.slice(end);
  if (authority.includes("@")) return null;
  const port = /:[0-9]{1,5}$/.exec(authority);
  const host = parseDomain(port ? authority.slice(0, port.index) : authority);
  if (host === null) return null;
  // A path of "/" alone says nothing more than the host.
  return `${protocol}://${host}${port ? port[0] : ""}${path === "/" ? "" : path}`;
}

/** The networks whose accounts the form takes, their handles and the hosts of their profiles. */
const NETWORKS = {
  x: { handle: /^[A-Za-z0-9_]{1,15}$/, hosts: ["x.com", "twitter.com"] },
  instagram: { handle: /^[A-Za-z0-9._]{1,30}$/, hosts: ["instagram.com"] }
} as const;

export type PromotionNetwork = keyof typeof NETWORKS;

/** A profile's link: its host (`www.`, `mobile.`, `m.` dropped), then the handle, as its path. */
const PROFILE_LINK =
  /^(?:https?:\/\/)?(?:www\.|mobile\.|m\.)?([a-z.]+)\/@?([^/?#]+)\/?(?:[?#].*)?$/i;

/**
 * An account's handle, without `@`, typed as `@name`, `name` or its profile's link on that
 * network; null when it is none of them (another network's link, a handle it refuses).
 */
export function normalizeHandle(input: string, network: PromotionNetwork): string | null {
  const { handle, hosts } = NETWORKS[network];
  let text = oneLine(input);
  if (text.startsWith("@")) {
    text = text.slice(1);
  } else {
    const link = PROFILE_LINK.exec(text);
    if (link) {
      if (!(hosts as readonly string[]).includes(link[1]!.toLowerCase())) return null;
      text = link[2]!;
    }
  }
  return handle.test(text) ? text : null;
}

/**
 * The form checked: its errors, by field (none: it can be sent), and what the mail says once it
 * has none. The name is needed (60 characters at most), and one link at least among the website,
 * X and Instagram; a link typed must be one, no longer than its longest length.
 */
export function validatePromotionForm(form: PromotionForm): {
  errors: PromotionErrors;
  promotion: Promotion | null;
} {
  const errors: PromotionErrors = {};
  const name = oneLine(form.name);
  if (name === "") errors.name = "nameMissing";
  else if (name.length > PROMOTION_NAME_MAX_LENGTH) errors.name = "tooLong";

  const typed = {
    website: oneLine(form.website),
    x: oneLine(form.x),
    instagram: oneLine(form.instagram)
  };
  let website: string | null = null;
  if (typed.website.length > PROMOTION_WEBSITE_MAX_LENGTH) errors.website = "tooLong";
  else if (typed.website !== "") {
    website = normalizeWebsite(typed.website);
    if (website === null) errors.website = "websiteInvalid";
  }
  const handles = { x: null as string | null, instagram: null as string | null };
  for (const network of ["x", "instagram"] as const) {
    if (typed[network] === "") continue;
    handles[network] =
      typed[network].length > PROMOTION_HANDLE_MAX_LENGTH
        ? null
        : normalizeHandle(typed[network], network);
    if (handles[network] === null) errors[network] = `${network}Invalid`;
  }
  if (typed.website === "" && typed.x === "" && typed.instagram === "") {
    errors.links = "linkMissing";
  }

  if (Object.keys(errors).length > 0) return { errors, promotion: null };
  return {
    errors,
    promotion: {
      name,
      website,
      x: handles.x,
      instagram: handles.instagram
    }
  };
}

/**
 * The domain of the business's own mail address, as the form suggests it ("contact@<domain>"): its
 * website's host, without `www.`; null without a website, or a wrong one.
 */
export function senderDomain(website: string): string | null {
  const normalized = normalizeWebsite(website);
  if (normalized === null) return null;
  const host = /^https?:\/\/([^/:?#]+)/.exec(normalized)![1]!;
  const bare = host.replace(/^www\./, "");
  return bare.includes(".") ? bare : host;
}
