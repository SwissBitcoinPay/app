import { hexToBytes } from "@noble/hashes/utils.js";

import { acceptsOnchain, isOnchainAvailable } from "@/config/onchain";
import { getPaymentLinkOrigin } from "@/config/payment-links";
import { forgetPayRequest, invoiceNetwork, payRequestOf } from "@/features/terminal/invoice";
import { satsToFiatMinor } from "@/features/wallet/model";
import { nowUnix } from "@/lib/clock";
import { supportContactFields } from "@/lib/contact/support-contact";
import { sendableSats } from "@/lib/lightning/lnurl";
import { logFailure } from "@/lib/log/log";
import {
  createPaymentLink,
  paymentLinkFragment,
  parsePaymentLinkFragment,
  publishPaymentLink
} from "@/lib/payment-link/link";
import {
  derivePageKeys,
  pageSaleAuthor,
  type ActivePage,
  type PageRef
} from "@/lib/payment-link/page";
import {
  PAYMENT_LINK_VERSION,
  V3_SALE_SECONDS,
  parsePaymentLinkPayload,
  type PaymentLinkPayload
} from "@/lib/payment-link/payload";
import { secureRandomBytes } from "@/lib/random";
import { deriveSaleKeys, saleRegistry, takerTag } from "@/lib/registry/registry";
import { fiatToSats } from "@/lib/terminal/amount";

import { leasePageAddress } from "./page-lease";

/*
 * The sale a payment page's customer makes (src/lib/payment-link/page.ts): an ordinary link of
 * version 3, under a key drawn on the customer's device. From then on the page follows it as any
 * payment link (useSharedInvoice).
 */

/** What the merchant's Lightning address accepts, in sats. */
export type SendableSats = { min: bigint; max: bigint };

/** The least amount of `digits`, in minor units, that asks `min` sats or more at `rate`. */
export function leastMinor(min: bigint, digits: number, rate: number): number {
  // Asked rounded up to the sat: the first amount over `min` - 1 sats asks `min`.
  return min > 0n ? Number(satsToFiatMinor(min - 1n, digits, rate, "down")) + 1 : 0;
}

/** The most `digits`, in minor units, that asks `max` sats or less at `rate`. */
export function mostMinor(max: bigint, digits: number, rate: number): number {
  return Number(satsToFiatMinor(max, digits, rate, "down"));
}

/** `text` as a sale's note: one line, without the characters no one can read. */
export function cleanMessage(text: string): string {
  return text.replace(/\p{Cc}+/gu, " ").trim();
}

export type PageSaleResult =
  /** The fragment of the sale's link, which a majority of the relays hold. */
  | { status: "made"; fragment: `#${string}` }
  /**
   * Under the least the merchant's Lightning address accepts, or above the most with no on-chain
   * address free: `limits` are what it accepts.
   */
  | { status: "tooLow" | "tooHigh"; limits: SendableSats }
  /** A service or a majority of the relays did not answer: nothing was made. */
  | { status: "failed" };

/**
 * Makes the sale of `minor` at `rate` on the page `ref` names, read on `relays`, with the
 * customer's `message`. Never rejects.
 */
export async function makePageSale(
  ref: PageRef,
  page: ActivePage,
  relays: readonly string[],
  { minor, message, rate }: { minor: number; message: string; rate: number }
): Promise<PageSaleResult> {
  try {
    const sats = fiatToSats(minor, page.digits, rate);
    const request = payRequestOf(page.lightningAddress);
    const limits = sendableSats(await request);
    if (sats < limits.min) {
      // Read again next time: the service may have changed its bounds.
      forgetPayRequest(page.lightningAddress, request);
      return { status: "tooLow", limits };
    }
    const saleKey = secureRandomBytes(32);
    const startsAt = nowUnix();
    const endsAt = startsAt + V3_SALE_SECONDS;
    const fiat = { minor, digits: page.digits, currency: page.currency };
    const note = cleanMessage(message);
    const taker = takerTag(
      derivePageKeys(ref.key).takerKey,
      deriveSaleKeys(saleKey).nostr.publicKey
    );
    const registry = {
      ...saleRegistry(
        {
          key: hexToBytes(page.registryKey),
          reader: page.registryReader,
          owner: page.linkOwner,
          ...(page.registryEpoch ? { readerEpoch: page.registryEpoch } : {})
        },
        saleKey,
        relays,
        taker
      ),
      relays
    };
    const lease =
      isOnchainAvailable() && acceptsOnchain(sats)
        ? await leasePageAddress(
            ref,
            page,
            registry,
            { fiat, note },
            { sats, createdAt: startsAt, expiresAt: endsAt }
          )
        : null;
    if (sats > limits.max && !lease) {
      forgetPayRequest(page.lightningAddress, request);
      return { status: "tooHigh", limits };
    }
    try {
      const payload: PaymentLinkPayload = {
        version: PAYMENT_LINK_VERSION,
        businessName: page.businessName,
        lightningAddress: page.lightningAddress,
        fiat,
        note,
        onchainAddress: lease?.address ?? null,
        ...(lease ? { onchainTag: lease.tag } : {}),
        endsAt,
        registryKey: page.registryKey,
        registryReader: page.registryReader,
        ...(page.registryEpoch ? { registryEpoch: page.registryEpoch } : {}),
        owner: page.linkOwner,
        taker,
        ...(page.bitcoinNode ? { bitcoinNode: page.bitcoinNode } : {}),
        ...(page.logo ? { logo: page.logo } : {}),
        ...(page.logoOnDark ? { logoOnDark: page.logoOnDark } : {}),
        ...supportContactFields(page)
      };
      if (!parsePaymentLinkPayload(payload, invoiceNetwork())) {
        throw new Error("The sale's payload is not valid");
      }
      const author = pageSaleAuthor(saleKey);
      const link = createPaymentLink(
        payload,
        getPaymentLinkOrigin() ?? "",
        startsAt,
        saleKey,
        relays,
        author
      );
      await publishPaymentLink(link);
      return { status: "made", fragment: paymentLinkFragment(link.id, saleKey, relays) };
    } catch (error) {
      // Its code was never shown: nobody can pay the address for this sale.
      void lease?.withdraw();
      throw error;
    }
  } catch (error) {
    logFailure("Making a payment page's sale failed", error);
    return { status: "failed" };
  }
}

/** Whether `fragment` is the link of a sale made on a payment page (pageSaleAuthor). */
export function isPageSale(fragment: string): boolean {
  const link = parsePaymentLinkFragment(fragment);
  return link !== null && pageSaleAuthor(link.key).publicKey === link.author;
}
