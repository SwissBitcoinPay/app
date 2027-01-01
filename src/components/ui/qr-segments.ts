import { decodeBech32 } from "@/lib/lightning/bech32";
import { isSegwitAddress } from "@/lib/onchain/address";

/** A part of a QR code's text, and the mode the code stores it in. */
export type QrSegment = { data: string; mode: "Byte" | "Alphanumeric" };

/** A payment URI's parts: `lightning:<invoice>`, or `bitcoin:<address>` and its parameters. */
const LIGHTNING_URI = /^(lightning:)(.*)$/s;
const BITCOIN_URI = /^(bitcoin:)([^?]*)(.*)$/s;
/** The `lightning` parameter: what comes before its value, its value, what comes after. */
const LIGHTNING_PARAMETER = /^(\?(?:.*?&)?lightning=)([^&]*)(.*)$/s;

function isInvoice(text: string): boolean {
  return decodeBech32(text)?.hrp.startsWith("lnbc") ?? false;
}

/**
 * `value` as the segments its QR code stores. A payment URI's segwit address and BOLT11 invoice are
 * put in uppercase, which their formats allow (BIP-173, BOLT11): the alphanumeric mode stores them
 * in 5.5 bits per character instead of 8, hence a code of fewer, larger modules. The scheme and the
 * parameters stay as they are, in bytes: `?`, `=` and `&` have no alphanumeric form. Anything else
 * (a base58 address, a link, a text already in uppercase) is one segment of bytes, unchanged.
 */
export function qrSegments(value: string): QrSegment[] {
  const segments: QrSegment[] = [];
  const add = (data: string, compact = false) => {
    const last = segments.at(-1);
    if (data === "") return;
    if (compact && data === data.toLowerCase()) {
      segments.push({ data: data.toUpperCase(), mode: "Alphanumeric" });
    } else if (last?.mode === "Byte") {
      last.data += data;
    } else {
      segments.push({ data, mode: "Byte" });
    }
  };

  const lightning = LIGHTNING_URI.exec(value);
  const bitcoin = BITCOIN_URI.exec(value);
  if (lightning) {
    const [, scheme, invoice] = lightning;
    add(scheme);
    add(invoice, isInvoice(invoice));
  } else if (bitcoin) {
    const [, scheme, address, query] = bitcoin;
    add(scheme);
    add(address, isSegwitAddress(address));
    const parameter = LIGHTNING_PARAMETER.exec(query);
    if (parameter) {
      const [, before, invoice, after] = parameter;
      add(before);
      add(invoice, isInvoice(invoice));
      add(after);
    } else {
      add(query);
    }
  } else {
    add(value);
  }
  return segments;
}
