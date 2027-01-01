import { carriesSparkAddress, decodeBolt11 } from "@/lib/lightning/bolt11";
import { addressHrp } from "@/lib/onchain/address";

import type { BreezNetwork } from "./config";
import { SendError, WalletError } from "./errors";
import { checkNotExpired, invoiceSats } from "./send-input";
import type { SendDestination, WalletPayment } from "./types";

/*
 * How the app reads what the Breez SDK gives (a payment, a Lightning invoice, a signature),
 * whichever build of the SDK gave it: the React Native one (wallet.ts), the web one (a signature,
 * wallet.web.ts) or the Swift one, in the iOS extension's engine (src/lib/engine/wallet.ts). Each maps its build's objects into these views; the reading
 * itself is one, here.
 */

/** A payment of the SDK (`Payment`, spark-sdk 0.32.0), its enums as names. */
export type SdkPaymentView = {
  id: string;
  type: "send" | "receive";
  status: "completed" | "failed" | "pending";
  amount: bigint;
  fees: bigint;
  /** Unix seconds. */
  timestamp: bigint;
  method: "lightning" | "spark" | "token" | "deposit" | "withdraw" | "unknown";
  details?:
    | {
        tag: "lightning";
        description?: string;
        /** Its BOLT11 invoice. */
        invoice?: string;
        /** `lnurlPayInfo.lnAddress`. */
        lnAddress?: string;
        /** `lnurlReceiveMetadata.senderComment`. */
        senderComment?: string;
        /** `htlcDetails`. */
        paymentHash: string;
        preimage?: string;
      }
    | { tag: "spark"; /** `invoiceDetails.description`. */ invoiceDescription?: string }
    | { tag: "deposit" | "withdraw"; txId: string }
    | { tag: "token" }
    | { tag: "other" };
};

/** A Lightning invoice the SDK parsed (`Bolt11InvoiceDetails`). */
export type SdkBolt11View = {
  bolt11: string;
  /** Its Bitcoin network (`BitcoinNetwork`): "other" for any but these. */
  network: "bitcoin" | "regtest" | "other";
  amountMsat?: bigint;
  timestamp: bigint;
  expiry: bigint;
  description?: string;
};

/** A `u64` timestamp in seconds as a number: exact up to the year 285 616. */
export function sdkSeconds(timestamp: bigint): number {
  const seconds = Number(timestamp);
  if (!Number.isSafeInteger(seconds)) throw new WalletError("requestFailed", "Invalid timestamp");
  return seconds;
}

/** A preimage as the SDK gives it: 32 bytes in hex, lowercase; undefined otherwise. */
export function preimageOf(value: string | undefined): string | undefined {
  return value !== undefined && /^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : undefined;
}

/** Whether `hex` is an ECDSA signature in DER: a sequence of two integers (r, s) of 1 to 33 bytes. */
function isDerSignature(hex: string): boolean {
  if (!/^(?:[0-9a-f]{2}){8,72}$/.test(hex)) return false;
  const size = hex.length / 2;
  const byte = (at: number) => parseInt(hex.slice(at * 2, at * 2 + 2), 16);
  const r = byte(3);
  const s = 4 + r;
  return (
    byte(0) === 0x30 &&
    byte(1) === size - 2 &&
    byte(2) === 0x02 &&
    r >= 1 &&
    r <= 33 &&
    byte(s) === 0x02 &&
    byte(s + 1) >= 1 &&
    byte(s + 1) <= 33 &&
    s + 2 + byte(s + 1) === size
  );
}

/**
 * The SDK's signature of a message (`signMessage`, `compact: false`, spark-sdk 0.32.0: ECDSA over
 * the message's SHA-256 by the identity key, DER in hex), lowercase; checked to be by the wallet
 * `walletId` and DER in shape. Anything else is never sent as the wallet's: WalletError.
 */
export function readMessageSignature(
  signed: { pubkey: string; signature: string },
  walletId: string
): string {
  const signature = signed.signature.toLowerCase();
  if (signed.pubkey.toLowerCase() !== walletId.toLowerCase() || !isDerSignature(signature)) {
    throw new WalletError("requestFailed", "Unexpected signature");
  }
  return signature;
}

/** Throws `otherNetwork` unless `network` is the Bitcoin network of `build` (config.ts). */
export function checkSdkNetwork(network: SdkBolt11View["network"], build: BreezNetwork): void {
  const expected = build === "mainnet" ? "bitcoin" : "regtest";
  if (network !== expected) throw new SendError("otherNetwork", "Another Bitcoin network");
}

/** `payment` as the app reads it; null for a token's (the app moves sats only). */
export function walletPaymentOf(payment: SdkPaymentView): WalletPayment | null {
  const { details } = payment;
  if (payment.method === "token" || details?.tag === "token") return null;
  const read: WalletPayment = {
    id: payment.id,
    direction: payment.type === "send" ? "send" : "receive",
    status: payment.status,
    amountSats: payment.amount,
    feeSats: payment.fees,
    timestamp: sdkSeconds(payment.timestamp),
    network:
      payment.method === "deposit" || payment.method === "withdraw"
        ? "bitcoin"
        : payment.method === "spark"
          ? "spark"
          : payment.method === "lightning"
            ? "lightning"
            : "unknown"
  };
  // A transfer the SDK cannot tell (WalletPayment.network): nothing of its details is proven.
  if (read.network === "unknown") return read;
  const lightning = details?.tag === "lightning" ? details : undefined;
  // Lowercase, as every reader matches it (witnesses, payment links, the owner's copy): a txid in
  // another case would match none.
  const txId =
    details?.tag === "withdraw" || details?.tag === "deposit"
      ? details.txId.toLowerCase()
      : undefined;
  const description =
    lightning?.description ?? (details?.tag === "spark" ? details.invoiceDescription : undefined);
  return {
    ...read,
    description: description || undefined,
    descriptionHash: invoiceDescriptionHash(lightning?.invoice),
    lightningAddress: lightning?.lnAddress || undefined,
    senderComment: lightning?.senderComment || undefined,
    paymentHash: lightning?.paymentHash,
    preimage: preimageOf(lightning?.preimage),
    txId
  };
}

/**
 * Throws unless `invoice`, which the wallet just made, is a BOLT11 invoice of the network of
 * `build` for exactly `amountSats` (hard rule 3): a payer pays what it shows; and, when asked,
 * payable for exactly `expirySecs` (the SDK only logs another expiry, spark-sdk 0.32.0: this check
 * is the one that refuses it): its holder is told until when. Asked with `descriptionHash`: that
 * very hash (a payer's wallet refuses another, LUD-06), and no Spark address, which would name the
 * wallet to its payer.
 */
export function checkReceivedInvoice(
  invoice: string,
  build: BreezNetwork,
  amountSats: bigint,
  expirySecs: number | undefined,
  descriptionHash: string | null
): void {
  const decoded = decodeBolt11(invoice);
  if (
    !decoded ||
    decoded.network !== addressHrp(build) ||
    decoded.amountMsat !== amountSats * 1000n ||
    (expirySecs !== undefined && decoded.expirySeconds !== expirySecs) ||
    (descriptionHash !== null &&
      (decoded.descriptionHash !== descriptionHash || carriesSparkAddress(invoice)))
  ) {
    throw new WalletError("requestFailed", "The wallet made an unexpected invoice");
  }
}

/** The description hash of the BOLT11 invoice `invoice`, lowercase hex; undefined when none. */
export function invoiceDescriptionHash(invoice: string | undefined): string | undefined {
  return (invoice && decodeBolt11(invoice)?.descriptionHash) || undefined;
}

/**
 * `invoice` as a destination of a payment: of the network of `build`, not expired, its amount in
 * whole sats (or none). SendError otherwise. In lowercase: the SDK keeps the case it read (it gives
 * addresses in lowercase, spark-sdk 0.32.0), and the app's own QR codes hold it in uppercase.
 */
export function bolt11Destination(invoice: SdkBolt11View, build: BreezNetwork): SendDestination {
  checkSdkNetwork(invoice.network, build);
  const expiresAt = sdkSeconds(invoice.timestamp + invoice.expiry);
  checkNotExpired(expiresAt);
  return {
    kind: "bolt11",
    request: invoice.bolt11.toLowerCase(),
    amountSats: invoice.amountMsat === undefined ? null : invoiceSats(invoice.amountMsat),
    description: invoice.description || undefined,
    expiresAt
  };
}
