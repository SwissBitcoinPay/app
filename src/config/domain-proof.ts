/*
 * The proof of a merchant's domain (src/lib/domain-proof/): a DNS TXT record the owner creates at
 * `_sattleme.<domain>`, read by each payer's device itself from public DNS-over-HTTPS resolvers
 * (RFC 8484), never through a server of sattle.me.
 *
 * Each resolver is a third party: it gets the device's IP address and the domain asked, and so
 * which business the payer pays. Three exactly, never more, of three operators in three countries:
 * one lying or down is never enough to show a badge, nor to hide it (DNS_CONFIRMATIONS). The
 * payer's page is a web page: a resolver counts only if it lets one read its answers (CORS,
 * `Access-Control-Allow-Origin`) over HTTP/2 and HTTP/3. One list for every platform, so that a
 * domain verified in the owner's app is verified on the payers' pages too.
 */

/**
 * The resolvers asked, in order, each its RFC 8484 endpoint (GET, `?dns=`): Cloudflare
 * (1.1.1.1, United States), DNS.SB (xTom GmbH, Germany) and Control D's free unfiltered resolver
 * (Canada). Replacing one is changing its line.
 */
export const DNS_RESOLVERS: readonly string[] = [
  "https://cloudflare-dns.com/dns-query",
  "https://doh.dns.sb/dns-query",
  "https://freedns.controld.com/p0"
];

/**
 * How many resolvers must agree: on the record (the domain is verified) or on its absence (the
 * proof is not there). Fewer agreeing, the answer is unknown.
 */
export const DNS_CONFIRMATIONS = 2;

/** Per resolver, its answer included. */
export const DNS_TIMEOUT_MS = 5_000;

/** Per relay, connection included: the claim and the vouchers of a domain (records.ts). */
export const DOMAIN_PROOF_TIMEOUT_MS = 8_000;

/**
 * How much longer the payer's page waits for the proof of the merchant's domain than for the
 * invoice itself, its loading scene showing meanwhile: past it, the invoice shows without the
 * badge, which never shows later on that page.
 */
export const PAYER_DOMAIN_WAIT_MS = 2_000;

/**
 * The point of sale reads the proof of its business's domain at launch and back in the foreground,
 * at most once in this.
 */
export const DEVICE_DOMAIN_REFRESH_MS = 60 * 60 * 1000;

/** The point of sale shows the badge only while its last proof is this recent at most. */
export const DEVICE_DOMAIN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
