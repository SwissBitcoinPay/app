/**
 * A host as in a relay address (SPEC.md §9, src/lib/relays/list.ts): lower case, a top-level label
 * of letters; its length and `localhost` are checked by isHost.
 */
export const HOST = "[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.[a-z]{2,}";
const MAX_HOST_LENGTH = 253;
/** `localhost` or a name under it: the machine itself (RFC 6761), never a host here (SPEC.md §9). */
const LOCALHOST = /(?:^|\.)localhost$/;
/** Every character of a redirect URL: RFC 3986's, and `%` with two hex digits. */
export const URL_CHARACTERS = /^(?:[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=]|%[0-9A-Fa-f]{2})+$/;
export const HTTPS_URL = new RegExp(`^https://(${HOST})(?::([0-9]{1,5}))?(?:[/?#].*)?$`);
/** The longest https URL read here, a redirect URL's too. */
export const MAX_URL_LENGTH = 2048;

export function isPort(port: string | undefined): boolean {
  return port === undefined || (Number(port) >= 1 && Number(port) <= 65535);
}

/** A host HOST matched: at most MAX_HOST_LENGTH characters, not `localhost` nor a name under it. */
export function isHost(host: string): boolean {
  return host.length <= MAX_HOST_LENGTH && !LOCALHOST.test(host);
}

/**
 * The host and port (443 when absent) of an https URL as SPEC.md §15 says: rule 1 of a redirect
 * URL (redirectShown), so no upper case in the scheme or the host, no user name, no IP address, no
 * `localhost` nor a name under it, nothing repaired. Null for anything else. What a checkout
 * record's and a rest record's verify URL must be; LUD-21's own rule (isHttpsUrl of
 * src/lib/lightning/lnurl.ts) stays the one of the app's other links and records.
 */
export function httpsUrlOrigin(value: unknown): { host: string; port: number } | null {
  if (typeof value !== "string" || value.length > MAX_URL_LENGTH || !URL_CHARACTERS.test(value)) {
    return null;
  }
  const match = HTTPS_URL.exec(value);
  if (!match || !isHost(match[1]) || !isPort(match[2])) return null;
  return { host: match[1], port: match[2] === undefined ? 443 : Number(match[2]) };
}
