import { DNS_RESOLVERS } from "@/config/domain-proof";

/**
 * The public DNS-over-HTTPS resolvers of the proof of a domain (src/config/domain-proof.ts) as the
 * app asks them (src/lib/domain-proof/dns.ts, RFC 8484 GET with `?dns=`), in memory: each resolver
 * holds the TXT records a test gives it (`setTxt`), and answers in the DNS wire format (RFC 1035),
 * built here without the app's own parser: ID 0, QR, RD and RA set, the question echoed, one TXT
 * record per value named by a pointer to the question's name, NXDOMAIN for a name it holds nothing
 * of. A resolver `setResolverDown` answers HTTP 503. Reset before each test (jest.after-env.ts).
 */

export const dnsResolvers = {
  /** The URLs asked, in order. */
  requests: [] as string[]
};

/** By resolver, the TXT values of each name (lower case). */
const records = new Map<string, Map<string, string[]>>();
const down = new Set<string>();

export function resetDnsResolvers(): void {
  records.clear();
  down.clear();
  dnsResolvers.requests.length = 0;
}

/**
 * The TXT records of `name` on `resolvers` (all of them when not said): each value whole, cut into
 * strings of 255 bytes at most in the answer. An empty list removes them.
 */
export function setTxt(
  name: string,
  values: string[],
  resolvers: readonly string[] = DNS_RESOLVERS
): void {
  for (const resolver of resolvers) {
    const names = records.get(resolver) ?? new Map<string, string[]>();
    if (values.length === 0) names.delete(name.toLowerCase());
    else names.set(name.toLowerCase(), [...values]);
    records.set(resolver, names);
  }
}

/** `resolver` answers HTTP 503 (or again as usual, `isDown` false). */
export function setResolverDown(resolver: string, isDown = true): void {
  if (isDown) down.add(resolver);
  else down.delete(resolver);
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Unpadded base64url to bytes; null for a character outside the alphabet. */
function fromBase64Url(text: string): Uint8Array | null {
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const value = ALPHABET.indexOf(char);
    if (value === -1) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
    }
  }
  return new Uint8Array(out);
}

/** The question of a query: its name's labels (no compression in a query) and where it ends. */
function questionOf(query: Uint8Array): { name: string; end: number } | null {
  const labels: string[] = [];
  let at = 12;
  while (at < query.length && query[at] !== 0) {
    const length = query[at];
    if (length > 63 || at + 1 + length > query.length) return null;
    labels.push(String.fromCharCode(...query.subarray(at + 1, at + 1 + length)));
    at += 1 + length;
  }
  // The terminating 0, then QTYPE and QCLASS.
  if (at + 5 > query.length) return null;
  return { name: labels.join(".").toLowerCase(), end: at + 5 };
}

/** A TXT value as its record's data: strings of 255 bytes at most, each after its length. */
function txtData(value: string): number[] {
  const bytes = [...value].map((char) => char.charCodeAt(0) & 0xff);
  const data: number[] = [];
  for (let start = 0; start === 0 || start < bytes.length; start += 255) {
    const part = bytes.slice(start, start + 255);
    data.push(part.length, ...part);
  }
  return data;
}

/** The answer of `resolver` to `query`: the question echoed, and the TXT records of its name. */
function answerOf(resolver: string, query: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const question = questionOf(query);
  if (!question) return null;
  const values = records.get(resolver)?.get(question.name) ?? null;
  const rcode = values === null ? 3 : 0;
  const count = values?.length ?? 0;
  const message = [
    // ID 0; QR, RD, RA and the rcode; one question, `count` answers.
    0,
    0,
    0x81,
    0x80 | rcode,
    0,
    1,
    count >> 8,
    count & 0xff,
    0,
    0,
    0,
    0,
    ...query.subarray(12, question.end)
  ];
  for (const value of values ?? []) {
    const data = txtData(value);
    // The question's name (pointer to offset 12), TXT, IN, a TTL of 300 s, the data.
    message.push(0xc0, 0x0c, 0, 16, 0, 1, 0, 0, 0x01, 0x2c, data.length >> 8, data.length & 0xff);
    message.push(...data);
  }
  return new Uint8Array(message);
}

/** The answer of a resolver to `input`, or null for a URL that is not one of DNS_RESOLVERS. */
export function tryFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> | null {
  const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const resolver = DNS_RESOLVERS.find(
    (endpoint) => href.startsWith(`${endpoint}?dns=`) || href.startsWith(`${endpoint}&dns=`)
  );
  if (resolver === undefined) return null;
  dnsResolvers.requests.push(href);
  if (init?.signal?.aborted) return Promise.reject(new Error("Aborted"));
  if (down.has(resolver)) return Promise.resolve(new Response("", { status: 503 }));
  const query = fromBase64Url(new URL(href).searchParams.get("dns") ?? "");
  const answer = query ? answerOf(resolver, query) : null;
  if (!answer) return Promise.resolve(new Response("", { status: 400 }));
  return Promise.resolve(
    new Response(answer, {
      status: 200,
      headers: {
        "Content-Type": "application/dns-message",
        "Content-Length": String(answer.length)
      }
    })
  );
}
