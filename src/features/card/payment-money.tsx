import { createContext, useContext, useState, type ReactNode } from "react";

import { useRate } from "@/features/terminal/useRate";
import { formatSignedFiat, satsToFiatMinor } from "@/features/wallet/model";
import { withCurrency } from "@/lib/locale/currency";
import { getDeviceLocale } from "@/lib/locale/device";
import { currencyDigits } from "@/lib/terminal/amount";

/**
 * The money of the device's account, for its cards' payments (CardPaymentSheet.tsx): its currency
 * at the current rate, whatever profile shows (an employer's point of sale counts in its own
 * currency), and the device's locale.
 */
type CardMoney = { languageTag: string; fiat: (sats: bigint) => string | null };

const CardMoneyContext = createContext<CardMoney | null>(null);

export function CardMoneyProvider({
  currency,
  children
}: {
  currency: string;
  children: ReactNode;
}) {
  const rate = useRate(currency).rate;
  const digits = currencyDigits(currency);
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const fiat = (sats: bigint): string | null =>
    rate === undefined
      ? null
      : withCurrency(
          formatSignedFiat(satsToFiatMinor(sats, digits, rate), digits, languageTag, ""),
          currency,
          languageTag,
          ""
        );
  return (
    <CardMoneyContext.Provider value={{ languageTag, fiat }}>{children}</CardMoneyContext.Provider>
  );
}

/** The account's money (CardMoneyProvider), for the card payments' sheet. */
export function useCardMoney(): CardMoney {
  const money = useContext(CardMoneyContext);
  if (!money) throw new Error("useCardMoney needs a CardMoneyProvider");
  return money;
}
