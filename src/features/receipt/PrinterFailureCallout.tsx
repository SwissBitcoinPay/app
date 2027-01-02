import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { openBluetoothSettings } from "@/lib/receipt/bluetooth";
import type { PrinterFailure } from "@/lib/receipt/native";
import { openSystemSettings } from "@/lib/system-ui";

import type { ReceiptPrinter } from "./printer-format";

/**
 * Why a receipt did not print, and what to do. Android's settings are opened from it when they hold
 * the way out; else `action`, when its caller has one.
 */
export function PrinterFailureCallout({
  failure,
  printer,
  paid = false,
  action
}: {
  failure: PrinterFailure;
  printer: ReceiptPrinter;
  /** On a sale just paid: says it still is. */
  paid?: boolean;
  action?: ReactNode;
}) {
  const { t } = useTranslation();
  const text =
    failure === "unreachable" && printer.kind === "network"
      ? t("receipts.failures.unreachable.network")
      : t(`receipts.failures.${failure}.text`);
  const settings =
    failure === "bluetoothOff"
      ? openBluetoothSettings
      : failure === "bluetoothDenied"
        ? openSystemSettings
        : null;
  return (
    <Callout
      tone="error"
      title={t(`receipts.failures.${failure}.title`)}
      action={
        settings ? (
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={() => void settings()}
            testID="printer-settings"
          >
            {t("receipts.openSettings")}
          </Button>
        ) : (
          action
        )
      }
      alert
      testID="printer-failure"
    >
      {paid ? `${text} ${t("receipts.stillPaid")}` : text}
    </Callout>
  );
}
