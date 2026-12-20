import { bytesToHex } from "@noble/hashes/utils.js";

import { publishUntilHeld, recordSigner } from "@/features/team/member";
import type { Sale } from "@/features/terminal/pos";
import { getAppInfo } from "@/lib/app-info";
import { logFailure } from "@/lib/log/log";
import { deriveSaleKeys } from "@/lib/registry/registry";
import {
  bankCardDetailsOf,
  bankCardSaleEvent,
  parseBankCardSale,
  type MemberBankCardSale
} from "@/lib/team/member-records";
import type { TerminalProfile } from "@/lib/terminal/model";

/** What the charge screen knows of a card payment Stripe confirmed (BankCardPayment). */
export type BankCardSaleInput = {
  profile: TerminalProfile;
  /** The sale charged (pos.tsx): its key, its amount as typed, its note. */
  sale: Pick<Sale, "key" | "minor" | "digits" | "currency" | "note">;
  /** Unix seconds: when Stripe confirmed the payment. */
  paidAt: number;
  /**
   * The PaymentIntent's id (`pi_…`), the card's brand and last 4 digits as the SDK told them, and
   * whether Stripe made it in live mode.
   */
  stripe: { paymentIntent: string; brand: string | null; last4: string | null; livemode: boolean };
};

/**
 * Whether this build treats a test key's payments, simulated by Stripe (no money moved), as live
 * ones: recorded in the history, with no test banner or notice. The staging app only, where the
 * whole flow is tested as a merchant sees it. Their records are marked `test` only to link them to
 * the dashboard's test data (BankCardPaymentRef): the history shows them as real ones.
 */
export function testBankCardSalesRecorded(): boolean {
  return getAppInfo().variant === "staging";
}

/**
 * Whether a card payment Stripe confirmed enters the history (recordBankCardSale): a live key's
 * once Stripe tells it was made in live mode, a test key's in the staging app only.
 */
export function bankCardSaleRecorded({
  test,
  livemode
}: {
  test: boolean;
  livemode: boolean;
}): boolean {
  return test ? testBankCardSalesRecorded() : livemode;
}

/**
 * Records a sale paid by bank card (Stripe's Tap to Pay), once Stripe confirmed its payment
 * (bankCardSaleRecorded: a test key's in the staging app only), as the device's bitcoin sales
 * are (member.ts): signed by this device's keys for the account (an employee's, or one of the
 * owner's devices': recordSigner), readable by the device and the owner only, published until a
 * majority of the relays took it (publishUntilHeld), as the history reads a majority
 * (src/features/activity/load.ts). Its money is in Stripe: this record is all the history has of
 * it, outside the balance, its totals and "Export" (src/features/activity/model.ts). Its sale's
 * registry identity hides the invoices its point of sale showed before the card paid it. A device
 * without the keys to sign it records nothing, as for its other sales. The same payment recorded
 * again (a payment resumed after the app was closed) is the same record. Resolves once a majority
 * took it, or once its tries ran out (logged): its caller need not wait for it. Never rejects.
 */
export async function recordBankCardSale({
  profile,
  sale,
  paidAt,
  stripe
}: BankCardSaleInput): Promise<void> {
  try {
    const record: MemberBankCardSale = {
      version: 1,
      sale: deriveSaleKeys(sale.key).nostr.publicKey,
      saleKey: bytesToHex(sale.key),
      fiat: { minor: sale.minor, digits: sale.digits, currency: sale.currency },
      note: sale.note.trim(),
      paidAt,
      // A brand or last digits no reader takes are left out, never the record with them.
      stripe: {
        paymentIntent: stripe.paymentIntent,
        ...bankCardDetailsOf(stripe.brand, stripe.last4),
        ...(stripe.livemode ? {} : { test: true as const })
      }
    };
    // Never one its readers refuse (a sale in sats, a PaymentIntent's id unknown): it would be lost.
    if (parseBankCardSale(record) === null) {
      logFailure("A card payment's record was not valid");
      return;
    }
    const signer = await recordSigner(profile);
    if (!signer) return;
    await publishUntilHeld(profile, signer.keys, bankCardSaleEvent(signer.keys, record));
  } catch (error) {
    logFailure("Recording the card payment failed", error);
  }
}
