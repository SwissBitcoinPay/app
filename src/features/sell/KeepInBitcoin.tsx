import { useTranslation } from "react-i18next";

import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useActivityFormat } from "@/features/activity/format";
import { usePosProfile } from "@/features/terminal/pos";
import { withCurrency } from "@/lib/locale/currency";
import { formatPercent } from "@/lib/locale/format";

import { satsText } from "./parts";
import type { WaitingShare } from "./split-release";

/**
 * "Keep in bitcoin?": what waits for its sale joins the balance, and sattle.me's fee on it, said
 * when there is one. `everything`: as the split goes to 100 % bitcoin ("Settings").
 */
export function KeepInBitcoin({
  share: { dueSats, feeSats },
  everything = false,
  ...dialog
}: {
  visible: boolean;
  working: boolean;
  share: Pick<WaitingShare, "dueSats" | "feeSats">;
  everything?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const format = useActivityFormat();
  const worth = (sats: bigint) => {
    const figure = format.fiatFigure(sats);
    return figure === null ? null : withCurrency(figure, format.currency, languageTag);
  };
  const amount = worth(dueSats) ?? satsText(dueSats, languageTag);
  const feeWorth = worth(feeSats);
  const feeInSats = satsText(feeSats, languageTag);
  const body = everything
    ? t("sell.waiting.keepAllBody", { amount, percent: formatPercent(100, languageTag) })
    : t("sell.waiting.keepBody", { amount });
  const fee =
    feeSats > 0n
      ? t("sell.waiting.fee", {
          fee: feeWorth === null ? feeInSats : `${feeWorth} (${feeInSats})`
        })
      : null;
  return (
    <ConfirmDialog
      {...dialog}
      title={t("sell.waiting.keepTitle")}
      body={fee === null ? body : `${body} ${fee}`}
      confirmLabel={t(everything ? "sell.waiting.keepAll" : "sell.waiting.keep")}
      tone="primary"
      cancelLabel={t("common.cancel")}
      testID="keep-in-bitcoin"
      confirmTestID="keep-in-bitcoin-confirm"
    />
  );
}
