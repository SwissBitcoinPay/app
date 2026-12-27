import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import type { WalletPayment } from "@/lib/breez/types";
import type { PaymentFee } from "@/lib/fees/fee-of";
import { epochSealFor } from "@/lib/nostr/epochs";
import type { NostrEvent } from "@/lib/nostr/event";
import { NewerRecordError, sealRecord } from "@/lib/nostr/record";
import type { WalletSendKeys } from "@/lib/team/keys";
import type { WalletRecordType } from "@/lib/wallet-sends/record";

/*
 * sattle.me's fee on a payment the account's wallet received (src/lib/fees/fee-of.ts), as the
 * owner's app publishes it for the assistants allowed to export the transactions, which cannot work
 * it out: under the keys of the sendings (src/lib/wallet-sends/record.ts), which their grant opens
 * already.
 *
 * One sealed record per payment and part, written once it is decided, never again: "kept", the fee
 * on the share kept in bitcoin, 0 included; "released", the one on the share to convert once kept in
 * bitcoin instead, when it is charged. At an opaque address of both, dated by the payment.
 *
 * IRREVERSIBLE: the type, the address and the format (WALLET_FEE_VERSION; vectors in
 * wallet-fees.test.ts): a change needs a new version, which older readers read as newer.
 */

export const WALLET_FEE_TYPE = "wallet-fee";

/** 1: the first format. */
export const WALLET_FEE_VERSION = 1;

/** As the sendings' records (record.ts): they all look alike. */
const BLOCK = 256;

const MAX_ID_LENGTH = 200;
const SATS = /^(0|[1-9][0-9]{0,15})$/;

const PARTS = ["kept", "released"] as const;

export type WalletFee = {
  /** The wallet's id of the payment (WalletPayment.id). */
  payment: string;
  /** When it was received (Unix seconds, WalletPayment.timestamp). */
  at: number;
  part: (typeof PARTS)[number];
  feeSats: bigint;
  /** As a sending's: the payment hash, else the transaction id, else the wallet's id. */
  reference: string;
};

/**
 * What of `fee`, sattle.me's on `payment`, is decided and published; none for one not subject to
 * it.
 */
export function walletFeesOf(
  payment: WalletPayment,
  fee: PaymentFee | "unknown" | null
): WalletFee[] {
  if (fee === null || fee === "unknown") return [];
  const kept: WalletFee = {
    payment: payment.id,
    at: payment.timestamp,
    part: "kept",
    feeSats: fee.keptSats,
    reference: payment.paymentHash ?? payment.txId ?? payment.id
  };
  const { releasedSats } = fee;
  return releasedSats === "unknown" || releasedSats === 0n
    ? [kept]
    : [kept, { ...kept, part: "released", feeSats: releasedSats }];
}

/** The opaque `d` tag of the record of `part` of payment `id`'s fee. */
export function walletFeeAddress(
  keys: WalletSendKeys,
  { part, payment }: Pick<WalletFee, "part" | "payment">
): string {
  const name = `${WALLET_FEE_TYPE}/${part}/${payment}`;
  return bytesToHex(hmac(sha256, keys.addressKey, utf8ToBytes(name)));
}

const isId = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;

/** A record's value checked whole; null otherwise. Throws NewerRecordError for a newer version. */
export function parseWalletFee(value: unknown): WalletFee | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.version === "number" && v.version > WALLET_FEE_VERSION) {
    throw new NewerRecordError();
  }
  if (
    v.version !== WALLET_FEE_VERSION ||
    !isId(v.payment) ||
    typeof v.at !== "number" ||
    !Number.isSafeInteger(v.at) ||
    v.at < 0 ||
    !PARTS.includes(v.part as WalletFee["part"]) ||
    typeof v.feeSats !== "string" ||
    !SATS.test(v.feeSats) ||
    !isId(v.reference)
  ) {
    return null;
  }
  return {
    payment: v.payment,
    at: v.at,
    part: v.part as WalletFee["part"],
    feeSats: BigInt(v.feeSats),
    reference: v.reference
  };
}

/** How the fees' records are read (walletRecordsOf). */
export const WALLET_FEE_RECORDS: WalletRecordType<WalletFee> = {
  type: WALLET_FEE_TYPE,
  parse: parseWalletFee,
  addressOf: walletFeeAddress
};

/** The signed record of a payment's fee, dated by the payment. */
export function walletFeeEvent(keys: WalletSendKeys, fee: WalletFee): NostrEvent {
  return sealRecord({
    type: WALLET_FEE_TYPE,
    value: {
      version: WALLET_FEE_VERSION,
      payment: fee.payment,
      at: fee.at,
      part: fee.part,
      feeSats: fee.feeSats.toString(),
      reference: fee.reference
    },
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: walletFeeAddress(keys, fee),
    createdAt: fee.at,
    block: BLOCK,
    epoch: epochSealFor(keys.encryptionKey)
  });
}
