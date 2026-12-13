import { CardPaymentSheet } from "./CardPaymentSheet";
import { CardMoneyProvider } from "./payment-money";
import { useCardPaidNotices } from "./paid-notice";
import { useAppFrontMarker } from "./useAppFrontMarker";
import { useCardWakes } from "./useCardWakes";

/**
 * The payments of this device's cards (src/features/card/payments.ts): their wake packets taken
 * as they reach the phone, the one being paid shown over the app. Mounted once, for every profile
 * shown (src/app/(app)/_layout.tsx), an employee's included: the cards are the device's account's
 * (`walletId`), their amounts in its currency (`currency`), in till mode too. Each payment that
 * leaves is told by a notification (paid-notice.ts). Same API on the web, where cards are not
 * paid: CardPayments.web.tsx.
 */
export function CardPayments({ walletId, currency }: { walletId: string; currency: string }) {
  useCardWakes(walletId);
  useAppFrontMarker();
  useCardPaidNotices();
  return (
    <CardMoneyProvider currency={currency}>
      <CardPaymentSheet />
    </CardMoneyProvider>
  );
}
