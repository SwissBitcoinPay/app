import { getAccountWalletId } from "@/features/account/session";
import { toUnlockFailure } from "@/features/account/usePasskeyAccount";
import { confirmAccountPasskey, isAccountWalletOpen } from "@/features/account/wallet-access";
import { readAccountBalances, readSendableSats, RESERVED_READ_MS } from "@/features/fees/available";
import type { SendQuote } from "@/lib/breez/types";
import { readWalletPayments } from "@/features/wallet/payments-history";
import { parseSendInput, prepareSend, sendPrepared, signWalletMessage } from "@/lib/breez/wallet";
import { salePayments } from "@/lib/mtpelerin/sale";
import { addressProofMessage } from "@/lib/mtpelerin/verification-code";
import { randomUuid } from "@/lib/random";

import type { SellPayer } from "./flow";

/*
 * Mt Pelerin's invoices paid from the account's own wallet (each sale's), as
 * "Send" pays (src/features/wallet/send/useSend.ts): the invoice read by the SDK and prepared
 * (its fees), the balance read now, the passkey asked again (confirmAccountPasskey: before each
 * payment sent, AGENTS.md), then sent once per invoice (its idempotency key). The invoice was
 * checked before (invoice.ts, sale.ts: this network, exactly the amount agreed, not expired); the
 * SDK's reading is checked again here, and anything else is never paid. The same wallet signs the
 * proof of the merchant's Lightning address (walletProver). The wallet is connected while "Wallet"
 * shows, "Sell"'s panel over it (SellSheet.tsx).
 *
 * The split's sale pays from the balance less the fees owed, the share that waits for it included;
 * any other sale from what may be sent only (src/features/fees/available.ts). Made automatically
 * (auto-sale.ts), it asks no passkey: an exception to "before each payment sent" (AGENTS.md). The
 * merchant chose it with the passkey (`saleMode`), the account was opened with it, and it pays only
 * the sale of the split's share to the bank account of the settings, whose change asks for the
 * passkey too.
 */

/** The account's wallet as a sale uses it. */
export type SaleWallet =
  /** "Wallet"'s connection (`openWallet` makes it), the passkey asked. */
  | { openWallet: () => Promise<void>; splitSale?: boolean }
  /**
   * The automatic sale's: the connection made for it, while `own()`, no passkey asked; the payment's
   * idempotency key is `saleId()` (splitSaleTransferId), the same on every device.
   */
  | { own: () => boolean; saleId: () => string };

/** The wallet did not open for the payment (`openWallet` failed, or the screen was left). */
export class PaymentWalletClosedError extends Error {
  constructor() {
    super("The wallet is not open for Mt Pelerin's payment");
    this.name = "PaymentWalletClosedError";
  }
}

/** The SDK's reading of the invoice is not the Lightning invoice checked: nothing is paid. */
export class UnexpectedInvoiceError extends Error {
  constructor() {
    super("The invoice is not the one checked");
    this.name = "UnexpectedInvoiceError";
  }
}

/**
 * Resolves once the account's wallet is open, `openWallet` connecting it when it is not; rejects
 * when an automatic sale's connection is no longer its own.
 */
function walletReady(wallet: SaleWallet): () => Promise<void> {
  if ("own" in wallet) {
    return () =>
      wallet.own() ? Promise.resolve() : Promise.reject(new PaymentWalletClosedError());
  }
  const { openWallet } = wallet;
  /**
   * The connection under way, awaited by every call meanwhile: `openWallet` (useAccountWallet's
   * `open`) returns at once while one runs, before the wallet is open.
   */
  let opening: Promise<void> | null = null;

  return async () => {
    if (!isAccountWalletOpen()) {
      opening ??= openWallet().finally(() => {
        opening = null;
      });
      await opening;
    }
    if (!isAccountWalletOpen()) throw new PaymentWalletClosedError();
  };
}

/** The payer of the account's wallet (SaleWallet). */
export function walletPayer(wallet: SaleWallet): SellPayer {
  /** Each invoice's quote and idempotency key: a retry of its payment leaves at most once. */
  const prepared = new Map<string, { quote: SendQuote; key: string }>();
  const ready = walletReady(wallet);
  const automatic = "own" in wallet;
  const available = async (): Promise<bigint> => {
    if (!automatic && !wallet.splitSale) return readSendableSats(false);
    return (await readAccountBalances(false, { waitMs: RESERVED_READ_MS })).balanceSats;
  };

  return {
    async quote(invoice) {
      await ready();
      const destination = await parseSendInput(invoice.pr);
      if (destination.kind !== "bolt11" || destination.amountSats !== invoice.amountSats) {
        throw new UnexpectedInvoiceError();
      }
      const quote = await prepareSend(destination, null);
      if (quote.amountSats !== invoice.amountSats || quote.fees.onchain) {
        throw new UnexpectedInvoiceError();
      }
      // The same invoice prepared again keeps its key: its payment may have left already.
      const key = prepared.get(invoice.pr)?.key ?? randomUuid();
      prepared.set(invoice.pr, { quote, key });
      return { amountSats: quote.amountSats, feeSats: quote.fees.feeSats };
    },
    async covers(quote) {
      await ready();
      return (await available()) >= quote.amountSats + quote.feeSats;
    },
    async balance() {
      await ready();
      return available();
    },
    async paidSince(since) {
      await ready();
      return salePayments(await readWalletPayments(since));
    },
    async confirm() {
      if (automatic) return true;
      try {
        await confirmAccountPasskey();
        return true;
      } catch (error) {
        // Its prompt dismissed: nothing left, the same confirmation stays.
        if (toUnlockFailure(error) === null) return false;
        throw error;
      }
    },
    async pay(quote) {
      const entry = prepared.get(quote.invoice.pr);
      if (!entry) throw new UnexpectedInvoiceError();
      await ready();
      const sent = await sendPrepared(entry.quote, {
        speed: "medium",
        idempotencyKey: automatic ? wallet.saleId() : entry.key
      });
      if (sent.status === "failed") throw new Error("Mt Pelerin's payment failed");
    }
  };
}

/**
 * "Sell"'s proof of the Lightning address (flow.ts `proveAddress`): the account's wallet's
 * signature of `code`'s message, connected as for the payer. Another wallet
 * connected meanwhile signs nothing (Wallet.signMessage).
 */
export function walletProver(wallet: SaleWallet): (code: string) => Promise<string> {
  const ready = walletReady(wallet);
  return async (code) => {
    const message = addressProofMessage(code);
    await ready();
    const walletId = getAccountWalletId();
    if (!walletId) throw new PaymentWalletClosedError();
    return signWalletMessage(walletId, message);
  };
}
