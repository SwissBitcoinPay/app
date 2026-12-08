import { DNS_CONFIRMATIONS, DNS_RESOLVERS, DNS_TIMEOUT_MS } from "@/config/domain-proof";
import { bytesToBase64Url } from "@/lib/base64";
import { getWithTimeout } from "@/lib/http";

import { MAX_DNS_MESSAGE_BYTES, encodeTxtQuery, parseTxtAnswers } from "./dns-message";
import { dnsRecordOf } from "./keys";

/*
 * The DNS record of the proof of a domain, as public DNS-over-HTTPS resolvers give it
 * (src/config/domain-proof.ts): asked of each one in parallel, by GET (RFC 8484 §4.1), the
 * query in the URL. A GET with no header but `Accept` is a simple request: a browser sends it
 * without a preflight, and reads the answer of a resolver that allows it (CORS).
 */

/** The type of a DNS message (RFC 8484 §6). */
const DNS_MESSAGE_TYPE = "application/dns-message";

/** What the resolvers say of the proof of a domain. */
export type DnsCheck =
  /** At least DNS_CONFIRMATIONS of them give the record's value. */
  | "verified"
  /** At least DNS_CONFIRMATIONS of them answered without it. */
  | "absent"
  /** Fewer agree either way: down, offline, lying, or a record not everywhere yet. */
  | "unknown";

export type DnsOptions = {
  resolvers?: readonly string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

/**
 * The TXT records of `name` (lower case) that `resolver` (an RFC 8484 endpoint) gives, each one's
 * strings concatenated; null when it gives no answer that checks out (an error, a timeout, a
 * redirection, a message out of its form). Never rejects.
 */
export async function lookupTxt(
  resolver: string,
  name: string,
  { fetchImpl = fetch, timeoutMs = DNS_TIMEOUT_MS }: Omit<DnsOptions, "resolvers"> = {}
): Promise<string[] | null> {
  try {
    const query = bytesToBase64Url(encodeTxtQuery(name));
    const url = `${resolver}${resolver.includes("?") ? "&" : "?"}dns=${query}`;
    return await getWithTimeout(
      url,
      fetchImpl,
      timeoutMs,
      async (response) => {
        if (response.status !== 200) return null;
        const length = Number(response.headers.get("content-length") ?? 0);
        if (length > MAX_DNS_MESSAGE_BYTES) return null;
        const bytes = new Uint8Array(await response.arrayBuffer());
        return parseTxtAnswers(bytes, name);
      },
      { noRedirect: true, accept: DNS_MESSAGE_TYPE }
    );
  } catch {
    return null;
  }
}

/**
 * What the resolvers say of the proof of `domain` for the owner key `owner` (dnsRecordOf): each
 * one asked in parallel, the answer known as soon as DNS_CONFIRMATIONS of them agree, or can no
 * longer. Never rejects.
 */
export function checkDns(
  domain: string,
  owner: string,
  { resolvers = DNS_RESOLVERS, ...options }: DnsOptions = {}
): Promise<DnsCheck> {
  const { name, value } = dnsRecordOf(domain, owner);
  return new Promise((resolve) => {
    let found = 0;
    let absent = 0;
    let silent = 0;
    const settle = () => {
      const left = resolvers.length - found - absent - silent;
      if (found >= DNS_CONFIRMATIONS) resolve("verified");
      else if (absent >= DNS_CONFIRMATIONS) resolve("absent");
      else if (found + left < DNS_CONFIRMATIONS && absent + left < DNS_CONFIRMATIONS) {
        resolve("unknown");
      }
    };
    settle();
    for (const resolver of resolvers) {
      void lookupTxt(resolver, name, options).then((texts) => {
        if (texts === null) silent += 1;
        else if (texts.some((text) => text.trim() === value)) found += 1;
        else absent += 1;
        settle();
      });
    }
  });
}
