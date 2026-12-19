/* Same API as pay-receivers.ts. Cards never receive through the web app: nothing is kept. */

import type { PayReceiver, PayReceivers } from "./pay-receivers";

export const CARD_PAY_RECEIVERS_KEY = "card-pay-receivers";

export async function loadPayReceivers(_walletId: string): Promise<PayReceivers | null> {
  return null;
}

export async function keepPayReceiver(_walletId: string, _entry: PayReceiver): Promise<void> {}
