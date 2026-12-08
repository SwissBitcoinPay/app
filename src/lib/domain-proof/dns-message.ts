/*
 * The DNS wire format (RFC 1035) of a TXT query and of its answer, as RFC 8484 resolvers
 * (DNS over HTTPS) take and give it: every resolver speaks it, unlike the JSON some of them serve.
 * The query has the ID 0 (RFC 8484 §4.1: one query, one answer) and asks for recursion. Its answer
 * comes from a third party: every byte is checked, and anything out of its form is no answer.
 */

/** RR types and class used. */
const TYPE_CNAME = 5;
const TYPE_TXT = 16;
const CLASS_IN = 1;

/** Response codes: no error, and the name does not exist (NXDOMAIN, an answer without records). */
const RCODE_OK = 0;
const RCODE_NXDOMAIN = 3;

/** Largest answer read: a TXT proof is about a hundred bytes, a resolver's answer far below this. */
export const MAX_DNS_MESSAGE_BYTES = 16_384;
/** Longest name (RFC 1035 §3.1, its length octets included) and label. */
const MAX_NAME_LENGTH = 255;
const MAX_LABEL_LENGTH = 63;
/** Compression pointers followed in one name at most: a loop of pointers ends there. */
const MAX_POINTERS = 32;
/** Records read in a section at most. */
const MAX_RECORDS = 64;
/** CNAMEs followed from the name asked at most. */
const MAX_ALIASES = 8;

/** The DNS message of a TXT query of `name` (labels of ASCII, dots between them). */
export function encodeTxtQuery(name: string): Uint8Array {
  const labels = name.split(".");
  if (labels.some((label) => label.length === 0 || label.length > MAX_LABEL_LENGTH)) {
    throw new Error("Invalid DNS name");
  }
  const length = labels.reduce((sum, label) => sum + label.length + 1, 1);
  if (length > MAX_NAME_LENGTH) throw new Error("Invalid DNS name");
  const bytes = new Uint8Array(12 + length + 4);
  // Header: ID 0, RD set, one question.
  bytes.set([0, 0, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
  let at = 12;
  for (const label of labels) {
    bytes[at++] = label.length;
    for (let i = 0; i < label.length; i++) {
      const code = label.charCodeAt(i);
      if (code > 0x7e || code < 0x21) throw new Error("Invalid DNS name");
      bytes[at++] = code;
    }
  }
  bytes[at++] = 0;
  bytes.set([0, TYPE_TXT, 0, CLASS_IN], at);
  return bytes;
}

/** Latin-1 text of `bytes`: DNS names and TXT strings are bytes, the app's are ASCII. */
function latin1(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return text;
}

/** A name read at `offset`: its text in lower case and where what follows it starts. */
function readName(bytes: Uint8Array, offset: number): { name: string; next: number } | null {
  const labels: string[] = [];
  let at = offset;
  let next = -1;
  let length = 1;
  let pointers = 0;
  for (;;) {
    if (at >= bytes.length) return null;
    const byte = bytes[at];
    if (byte === 0) {
      at += 1;
      break;
    }
    const kind = byte & 0xc0;
    if (kind === 0xc0) {
      if (at + 1 >= bytes.length || ++pointers > MAX_POINTERS) return null;
      const target = ((byte & 0x3f) << 8) | bytes[at + 1];
      // A pointer leads back to a name written before it (RFC 1035 §4.1.4).
      if (target >= at) return null;
      if (next === -1) next = at + 2;
      at = target;
      continue;
    }
    // 0x40 and 0x80: label types that are not used (RFC 6891 §5).
    if (kind !== 0) return null;
    length += byte + 1;
    if (length > MAX_NAME_LENGTH || at + 1 + byte > bytes.length) return null;
    labels.push(latin1(bytes.subarray(at + 1, at + 1 + byte)).toLowerCase());
    at += 1 + byte;
  }
  return { name: labels.join("."), next: next === -1 ? at : next };
}

function uint16(bytes: Uint8Array, at: number): number {
  return (bytes[at] << 8) | bytes[at + 1];
}

/** The strings of a TXT record's data, concatenated (RFC 7208 §3.3); null when malformed. */
function readTxt(bytes: Uint8Array, start: number, end: number): string | null {
  const parts: Uint8Array[] = [];
  let at = start;
  while (at < end) {
    const length = bytes[at];
    if (at + 1 + length > end) return null;
    parts.push(bytes.subarray(at + 1, at + 1 + length));
    at += 1 + length;
  }
  const whole = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    whole.set(part, offset);
    offset += part.length;
  }
  return latin1(whole);
}

/**
 * The TXT records of `name` (lower case) in `bytes`, the answer to encodeTxtQuery(name): each one's
 * strings concatenated, those of the names its CNAMEs lead to included. An empty list when the
 * name has none or does not exist (NXDOMAIN). Null for anything else: a message out of its form or
 * cut short, a truncated answer (TC), an error of the resolver, an answer to another question.
 */
export function parseTxtAnswers(bytes: Uint8Array, name: string): string[] | null {
  if (bytes.length < 12 || bytes.length > MAX_DNS_MESSAGE_BYTES) return null;
  const flags = uint16(bytes, 2);
  const response = (flags & 0x8000) !== 0;
  const opcode = (flags >> 11) & 0x0f;
  const truncated = (flags & 0x0200) !== 0;
  const rcode = flags & 0x000f;
  if (uint16(bytes, 0) !== 0 || !response || opcode !== 0 || truncated) return null;
  if (rcode !== RCODE_OK && rcode !== RCODE_NXDOMAIN) return null;
  if (uint16(bytes, 4) !== 1) return null;
  const answers = uint16(bytes, 6);
  if (answers > MAX_RECORDS) return null;
  const question = readName(bytes, 12);
  if (!question || question.next + 4 > bytes.length) return null;
  if (
    question.name !== name.toLowerCase() ||
    uint16(bytes, question.next) !== TYPE_TXT ||
    uint16(bytes, question.next + 2) !== CLASS_IN
  ) {
    return null;
  }
  if (rcode === RCODE_NXDOMAIN) return [];
  const aliases = new Map<string, string>();
  const texts: { owner: string; text: string }[] = [];
  let at = question.next + 4;
  for (let i = 0; i < answers; i++) {
    const owner = readName(bytes, at);
    if (!owner || owner.next + 10 > bytes.length) return null;
    const type = uint16(bytes, owner.next);
    const klass = uint16(bytes, owner.next + 2);
    const dataLength = uint16(bytes, owner.next + 8);
    const start = owner.next + 10;
    const end = start + dataLength;
    if (end > bytes.length) return null;
    if (klass === CLASS_IN && type === TYPE_CNAME) {
      const target = readName(bytes, start);
      if (!target || target.next !== end) return null;
      aliases.set(owner.name, target.name);
    } else if (klass === CLASS_IN && type === TYPE_TXT) {
      const text = readTxt(bytes, start, end);
      if (text === null) return null;
      texts.push({ owner: owner.name, text });
    }
    at = end;
  }
  // The name asked and the names its aliases lead to.
  const names = new Set([name.toLowerCase()]);
  let current = name.toLowerCase();
  for (let i = 0; i < MAX_ALIASES; i++) {
    const target = aliases.get(current);
    if (target === undefined || names.has(target)) break;
    names.add(target);
    current = target;
  }
  return texts.filter(({ owner }) => names.has(owner)).map(({ text }) => text);
}
