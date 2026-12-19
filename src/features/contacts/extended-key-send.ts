import { FOLLOW_FOR_MS, FOLLOW_INTERVAL_MS } from "@/config/wallet";
import { readWalletPayments } from "@/features/wallet/payments-history";
import type { WalletPayment } from "@/lib/breez/types";
import { getWalletPayment } from "@/lib/breez/wallet";
import type { ContactTarget } from "@/lib/contacts/record";
import { logFailure } from "@/lib/log/log";
import { extendedKeyAddress } from "@/lib/onchain/extended-key";

import { advanceContactIndex } from "./contacts";

/*
 * A payment to a contact's extended key: each one to an address the wallet never paid. The
 * contact's `nextIndex` (contacts.ts) only moves once a payment's transaction left (the wallet gives
 * its txid), so that a failed payment leaves its address to the next one. Its write may be missed
 * (relays out of reach, the app closed): before each payment, the wallet's own history, the same on
 * every device of the owner's, catches it up (catchUp). No relay is asked before a payment leaves.
 */

/** Before the contact's last count, the wallet's history read: payments a device made late. */
const CATCH_UP_MARGIN_SECONDS = 24 * 60 * 60;

/**
 * The addresses this app is paying, left but not counted yet: never paid twice from here, whatever
 * the contact's count says meanwhile. An address whose payment failed is given back.
 */
const paying = new Set<string>();

/** For the tests. */
export function resetExtendedKeySends(): void {
  paying.clear();
}

type ExtendedKeyTarget = Extract<ContactTarget, { kind: "extendedKey" }>;

/** The address to pay now for `target`, and its index. */
export type KeyRecipient = { index: number; address: string };

/** The wallet's withdrawals that did not fail since `since`, by the address they paid. */
function paidAddresses(payments: readonly WalletPayment[]): Set<string> {
  return new Set(
    payments.flatMap((payment) =>
      payment.direction === "send" &&
      payment.network === "bitcoin" &&
      payment.status !== "failed" &&
      payment.destinationAddress
        ? [payment.destinationAddress]
        : []
    )
  );
}

/**
 * The address of `target` to pay now: from its `nextIndex`, the first that no withdrawal of the
 * wallet paid since its last count (less CATCH_UP_MARGIN_SECONDS) and that no payment of this app
 * is on its way to. Rejects when the wallet's history cannot be read.
 */
export async function catchUp(target: ExtendedKeyTarget): Promise<KeyRecipient> {
  const paid = paidAddresses(
    await readWalletPayments(Math.max(0, target.indexedAt - CATCH_UP_MARGIN_SECONDS))
  );
  let index = target.nextIndex;
  let address = extendedKeyAddress(target.key, target.script, index);
  while (paid.has(address) || paying.has(address)) {
    index += 1;
    address = extendedKeyAddress(target.key, target.script, index);
  }
  return { index, address };
}

/** A payment to `recipient` is about to leave: its address is no longer offered. */
export function notePaying(recipient: KeyRecipient): void {
  paying.add(recipient.address);
}

/**
 * The payment `paymentId` (null: sendPrepared failed) left to `recipient` of contact `contactId`:
 * followed until the wallet gives its transaction (then the contact's count moves past it) or tells
 * it failed (its address given back), for FOLLOW_FOR_MS at most. Never rejects.
 */
export function followKeyPayment(
  contactId: string,
  recipient: KeyRecipient,
  paymentId: string | null
): void {
  if (paymentId === null) {
    paying.delete(recipient.address);
    return;
  }
  const started = Date.now();
  const check = async () => {
    let payment: WalletPayment | null = null;
    try {
      payment = await getWalletPayment(paymentId);
    } catch (error) {
      logFailure("Following a payment to a contact's key failed", error);
    }
    if (payment?.status === "failed") {
      paying.delete(recipient.address);
      return;
    }
    if (payment?.txId) {
      await advanceContactIndex(contactId, recipient.index).catch((error: unknown) => {
        // The next payment's catch-up counts it again, on any device.
        logFailure("Counting a contact's address paid failed", error);
      });
      return;
    }
    if (Date.now() - started < FOLLOW_FOR_MS) setTimeout(() => void check(), FOLLOW_INTERVAL_MS);
  };
  void check();
}
