/*
 * The files of a read-only NFC Forum Type 4 tag that holds one URI (Type 4 Tag 1.0 and 2.0, NDEF
 * 1.0, RTD URI 1.0): what the phone answers a reader with while it offers an invoice
 * (modules/invoice-tag, phone-tap.ts).
 */

/** An NDEF file's length field and its message: what a reader's 15-bit offsets reach. */
const MAX_MESSAGE_BYTES = 0x7ffd;
/**
 * The most a reader asks for in one read (MLe), the value most tags give. An invoice takes about
 * ten reads: a greater one makes the contact shorter, where every reader follows it.
 */
const MAX_READ_BYTES = 0x3b;

/** An NDEF message of one URI record, its URI in full (no abbreviated prefix). */
export function uriMessage(uri: string): Uint8Array {
  if (!/^[\x21-\x7e]+$/.test(uri)) throw new Error("Not a URI in printable ASCII");
  const payload = [0x00, ...Array.from(uri, (character) => character.charCodeAt(0))];
  const size = payload.length;
  // One record, the message's first and last (MB, ME), of a well-known type (TNF 1), "U": its
  // payload's length on one byte (SR), or four.
  const header =
    size <= 0xff
      ? [0xd1, 0x01, size, 0x55]
      : [0xc1, 0x01, size >>> 24, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff, 0x55];
  if (header.length + size > MAX_MESSAGE_BYTES) throw new Error("URI too long for a tag");
  return Uint8Array.from([...header, ...payload]);
}

/** The NDEF file of `message`: its length on 2 bytes, then itself. */
export function ndefFile(message: Uint8Array): Uint8Array {
  return Uint8Array.from([message.length >>> 8, message.length & 0xff, ...message]);
}

/**
 * The capability container: version 2.0, the most a reader reads (MLe) and writes (MLc) at once,
 * then the NDEF file (E104), its size, read by anyone and written by no one.
 */
export function capabilityContainer(ndefFileLength: number): Uint8Array {
  return Uint8Array.of(
    ...[0x00, 0x0f, 0x20, 0x00, MAX_READ_BYTES, 0x00, 0x34],
    ...[0x04, 0x06, 0xe1, 0x04, ndefFileLength >>> 8, ndefFileLength & 0xff, 0x00, 0xff]
  );
}

/** The tag of `uri`: its capability container and its NDEF file. */
export function invoiceTag(uri: string): { cc: Uint8Array; ndef: Uint8Array } {
  const ndef = ndefFile(uriMessage(uri));
  return { cc: capabilityContainer(ndef.length), ndef };
}
