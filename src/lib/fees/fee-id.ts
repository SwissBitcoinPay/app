import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { FEE_MAX_DAY } from "@/config/fees";
import type { WalletPayment } from "@/lib/breez/types";
import { secureRandomBytes } from "@/lib/random";
import { feeIdBytes } from "@/lib/team/keys";
import { uuidV4 } from "@/lib/uuid";

/*
 * The ids of the transfers the app makes by itself, given as their idempotency keys: a Spark
 * transfer's key is its id at the Spark operators and in the wallet's history, the same on both
 * sides (spark-sdk 0.32.0). Each is recognised from the id alone, with the account's fee key
 * (deriveFeeKey), on any device and at any time:
 * - the fees owed up to a day: the same id on every device, so that one transfer leaves; it names
 *   that day and its number, and nothing shows it;
 * - a transfer between the account's own wallets (a card's return), which never pays any fee.
 *
 * A UUID v4 (uuid.ts sets its version and variant bits, in the bytes 6 and 8): 6 bytes that say
 * what it is, then 10 bytes derived from them and the key.
 *
 * IRREVERSIBLE: the layout and the `info` strings (vectors in fee-id.test.ts). Changed, the
 * transfers made before would show in the histories, and their days be paid again.
 */

const HEAD_BYTES = 6;

/** The UUID of `head` (6 bytes) sealed by `name`. */
function sealedId(key: Uint8Array, head: Uint8Array, name: string): string {
  const bytes = new Uint8Array(16);
  bytes.set(head);
  bytes.set(feeIdBytes(key, name).subarray(0, 16 - HEAD_BYTES), HEAD_BYTES);
  return uuidV4(bytes);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** The first 6 bytes of a UUID v4 (any case), null for anything else. */
function headOf(id: string): Uint8Array | null {
  const uuid = id.toLowerCase();
  return UUID.test(uuid) ? hexToBytes(uuid.replace("-", "").slice(0, 2 * HEAD_BYTES)) : null;
}

/** The id of the transfer number `seq` (from 0) of the fees up to `day`, from the wallet `walletId`. */
export function feeTransferId(key: Uint8Array, walletId: string, day: number, seq: number): string {
  if (!Number.isInteger(day) || day < 0 || day > FEE_MAX_DAY) throw new RangeError("A fee's day");
  if (!Number.isInteger(seq) || seq < 0 || seq > 0xffff) throw new RangeError("A fee's number");
  const head = new Uint8Array(HEAD_BYTES);
  const view = new DataView(head.buffer);
  view.setUint32(0, day);
  view.setUint16(4, seq);
  return sealedId(key, head, `fee/transfer/v1/${walletId.toLowerCase()}/${day}/${seq}`);
}

/** The day and the number the head of `id` reads as a transfer of fees, sealed by any key or none. */
export function feeTransferHead(id: string): { day: number; seq: number } | null {
  const head = headOf(id);
  if (head === null) return null;
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const day = view.getUint32(0);
  return day > FEE_MAX_DAY ? null : { day, seq: view.getUint16(4) };
}

/**
 * Up to which day the payment `payment` of the wallet `walletId` sent the fees, null for any other
 * payment.
 */
export function feeTransferOf(
  key: Uint8Array,
  walletId: string,
  { id, direction, network }: Pick<WalletPayment, "id" | "direction" | "network">
): { day: number; seq: number } | null {
  if (direction !== "send" || network !== "spark") return null;
  const head = feeTransferHead(id);
  if (head === null) return null;
  return feeTransferId(key, walletId, head.day, head.seq) === id.toLowerCase() ? head : null;
}

/** The id of a transfer between the account's own wallets, `nonce` 6 random bytes. */
export function internalTransferId(
  key: Uint8Array,
  nonce: Uint8Array = secureRandomBytes(HEAD_BYTES)
): string {
  if (nonce.length !== HEAD_BYTES) throw new RangeError("An internal transfer's nonce");
  return sealedId(key, nonce, `fee/internal/v1/${bytesToHex(nonce)}`);
}

/** Whether the payment `id` is a transfer between the account's own wallets (internalTransferId). */
export function isInternalTransferId(key: Uint8Array, id: string): boolean {
  const head = headOf(id);
  return head !== null && internalTransferId(key, head) === id.toLowerCase();
}

/**
 * The id of the payment of a split's sale made without the passkey (src/features/sell/auto-sale.ts):
 * the same on every device for the receipts up to `checkpoint`, so that one payment leaves. `seq`:
 * the next one once a payment failed under the one before.
 */
export function splitSaleTransferId(
  key: Uint8Array,
  walletId: string,
  checkpoint: number,
  seq: number
): string {
  const name = `split-sale/transfer/v1/${walletId.toLowerCase()}/${checkpoint}/${seq}`;
  return uuidV4(feeIdBytes(key, name).slice(0, 16));
}
