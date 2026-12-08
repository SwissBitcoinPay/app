/**
 * A domain name as the proof of a domain takes it (src/lib/domain-proof/): lower case ASCII,
 * labels of letters, digits and hyphens (1 to 63, no hyphen at either end), at least two of them,
 * the last of letters or an IDN's `xn--` form, 253 characters at most. Never `localhost`, a name
 * under it, nor an IP address. A domain with accents is typed and shown in its `xn--` form: its
 * Unicode form is never shown, so that no look-alike passes for another. A subdomain is a domain
 * of its own (`shop.example.ch` is not `example.ch`).
 */

const MAX_DOMAIN_LENGTH = 253;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TOP_LEVEL = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;
/** A scheme before the domain (`https://`), dropped. */
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//;

/**
 * The domain typed or pasted in `input`, as the proof takes it: trimmed, in lower case, without a
 * scheme, a port, a path, a query nor the final dot of a fully qualified name; null when it is
 * not one.
 */
export function parseDomain(input: string): string | null {
  let text = input.trim().toLowerCase().replace(SCHEME, "");
  const end = text.search(/[/?#]/);
  if (end !== -1) text = text.slice(0, end);
  text = text.replace(/:[0-9]{1,5}$/, "");
  if (text.endsWith(".")) text = text.slice(0, -1);
  if (text.length === 0 || text.length > MAX_DOMAIN_LENGTH) return null;
  const labels = text.split(".");
  if (labels.length < 2 || !labels.every((label) => LABEL.test(label))) return null;
  if (!TOP_LEVEL.test(labels[labels.length - 1])) return null;
  if (labels[labels.length - 1] === "localhost") return null;
  return text;
}

/** Whether `value` is a domain as parseDomain gives it. */
export function isDomain(value: unknown): value is string {
  return typeof value === "string" && parseDomain(value) === value;
}
