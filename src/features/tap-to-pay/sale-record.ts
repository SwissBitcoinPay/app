import { bytesToHex } from "@noble/hashes/utils.js";

import { publishUntilHeld, recordSigner } from "@/features/team/member";
import type { Sale } from "@/features/terminal/pos";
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
  /** The PaymentIntent's id (`pi_…`), and the card's brand and last 4 digits as the SDK told them. */
  stripe: { paymentIntent: string; brand: string | null; last4: string | null };
};

/**
 * Records a sale paid by bank card (Stripe's Tap to Pay), once Stripe confirmed its payment in live
 * mode (its caller never records a test payment: it moved no money), as the device's bitcoin sales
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
        ...bankCardDetailsOf(stripe.brand, stripe.last4)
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
