import { useTranslation } from "react-i18next";

import { Callout } from "@/components/ui/Callout";
import { getFeeAddress } from "@/config/fees";
import { hasMainWallet } from "@/features/account/main-wallet";
import { feeRateText, feeStarted, feeStartText } from "@/features/fees/terms";
import { getDeviceLocale } from "@/lib/locale/device";

/**
 * sattle.me's fee on what a card receives from another wallet, told before a card is added
 * (`adding`: a merchant's top-ups from the main balance are free, said too) and wherever one is
 * topped up from outside. Nothing in a build that takes no fee.
 */
export function CardFeeNotice({ adding = false }: { adding?: boolean }) {
  const { t } = useTranslation();
  const { languageTag } = getDeviceLocale();
  if (getFeeAddress() === null) return null;
  const scope = feeStarted("card")
    ? t("cards.fee.scope")
    : t("cards.fee.scopeFrom", { date: feeStartText("card", languageTag) });
  return (
    <Callout
      tone="warning"
      icon="coins"
      title={t("cards.fee.title", { fee: feeRateText("card", languageTag) })}
      testID="card-fee-notice"
    >
      {adding && hasMainWallet() ? `${scope} ${t("cards.fee.freeFromBalance")}` : scope}
    </Callout>
  );
}
