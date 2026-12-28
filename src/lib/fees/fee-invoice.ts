import { hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { bytesToWords, decodeBech32m, encodeBech32m, wordsToBytes } from "@/lib/lightning/bech32";

/**
 * What sattle.me's wallet reads on each transfer of fees, to tell them from its other receipts: in
 * French whatever the app's language, 120 bytes at most (the Spark operators' limit).
 */
export const FEE_NOTE = "Frais sattle.me";

/** A Spark address's bytes: a protobuf message whose only field is a 33-byte public key. */
const ADDRESS_LENGTH = 35;
const PUBLIC_KEY_FIELD = [0x0a, 33];

/**
 * The Spark invoice of `address` that carries FEE_NOTE, for the transfer `id` (feeTransferId): a
 * transfer to an address takes no note (spark-sdk 0.32.0). Null when `address` is not a plain one.
 *
 * Made here, for a wallet whose key this one does not hold: an invoice's signature is optional, for
 * the SDK and for the Spark operators (ParseSparkInvoice, buildonspark/spark). It names no amount,
 * and its id is the transfer's: every device and every attempt give the very same one, as the
 * operators ask of an id, and pay it once.
 */
export function feeInvoice(address: string, id: string): string | null {
  const decoded = decodeBech32m(address);
  if (!decoded) return null;
  const receiver = wordsToBytes(decoded.words);
  if (
    receiver.length !== ADDRESS_LENGTH ||
    PUBLIC_KEY_FIELD.some((byte, i) => receiver[i] !== byte)
  ) {
    return null;
  }
  const note = utf8ToBytes(FEE_NOTE);
  // SparkInvoiceFields (spark.proto), in the only order the operators take: version 1, the id, the
  // memo, then the payment, in sats.
  const fields = [
    ...[0x08, 1],
    ...[0x12, 16, ...hexToBytes(id.replaceAll("-", ""))],
    ...[0x2a, note.length, ...note],
    ...[0x22, 0]
  ];
  return encodeBech32m(decoded.hrp, bytesToWords([...receiver, 0x12, fields.length, ...fields]));
}
