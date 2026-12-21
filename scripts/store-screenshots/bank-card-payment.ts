/**
 * A sale's bank card payment (src/features/tap-to-pay/useBankCardPayment.ts) in the store
 * screenshots' web build only (./metro.config.js swaps it in): the app's own module, whose hook
 * offers a card when the page asks for one. The web app has no Stripe link nor card reader; a page
 * that sets BANK_CARD to "android" before the app loads gets Android's "Visa / Mastercard" button
 * on the charge screen, for a sale in the currency Stripe takes in Switzerland. Pressing it shows
 * the card being read; the page then calls BANK_CARD_PAY, and the sale is paid by a Visa card
 * ending in 4242 (Stripe's test card), as Stripe would answer. Nothing is charged nor recorded.
 * Without that ask, the app's own answer: nothing of bank cards on the web.
 */
import { useEffect, useState } from "react";

import { cardBrandsOf } from "../../src/config/tap-to-pay";
import * as App from "../../src/features/tap-to-pay/useBankCardPayment";

export {
  UNRESOLVED_RETRY_MS,
  bankCardDevice,
  bankCardOfferOf
} from "../../src/features/tap-to-pay/useBankCardPayment";
export type {
  BankCardDevice,
  BankCardNotOffered,
  BankCardOffer,
  BankCardState
} from "../../src/features/tap-to-pay/useBankCardPayment";

/** Where a page asks for a card offer, and the phone whose screen shows it. */
export const BANK_CARD = "__sattleStoreScreenshotsBankCard";
/** Where a page finds how to end the card's reading, the sale paid. */
export const BANK_CARD_PAY = "__sattleStoreScreenshotsBankCardPay";

/** The country of the fictitious business's Stripe link. */
const COUNTRY = "CH";

/** The card's last digits and brand, on the receipt as on the paid screen. */
const CARD = { brand: "visa", last4: "4242" };

export const useBankCardPayment: typeof App.useBankCardPayment = (input) => {
  const payment = App.useBankCardPayment(input);
  const scope = globalThis as Record<string, unknown>;
  const asked = scope[BANK_CARD] === "android";
  const [state, setState] = useState<App.BankCardState>({ phase: "idle" });
  useEffect(() => {
    if (!asked) return;
    scope[BANK_CARD_PAY] = () =>
      setState({
        phase: "paid",
        payment: {
          paymentIntentId: "pi_storeScreenshots",
          ...CARD,
          livemode: true,
          receipt: {
            ...CARD,
            applicationName: null,
            aid: null,
            authorizationCode: null,
            authorizationResponseCode: null,
            accountType: null,
            cvm: null,
            receiptUrl: null
          }
        },
        paidAt: new Date(),
        test: false
      });
    return () => {
      delete scope[BANK_CARD_PAY];
    };
  }, [asked, scope]);
  if (!asked) return payment;
  return {
    ...payment,
    offer: { kind: "offered", brands: cardBrandsOf(COUNTRY), country: COUNTRY, test: false },
    state,
    device: "android",
    start: () => setState({ phase: "reading" })
  };
};
