import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Animated, { ZoomIn } from "react-native-reanimated";

import { Button } from "@/components/ui/Button";
import { CODE_CHANGE_EASING } from "@/components/ui/easing";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import type { Receipt } from "@/lib/receipt/model";
import { makeStyles, motion, space, useTheme } from "@/theme";

import { takeAutoPrint, useReceiptPrinter, type PrintState, type ReceiptPage } from "./print";
import { PrinterFailureCallout } from "./PrinterFailureCallout";

/** How long "Receipt printed" shows before the button offers to print again. */
export const PRINTED_MS = 2000;

/**
 * Prints `receipt` on this device's printer: nothing without one. The button alone tells how it
 * goes, and the reason it failed shows over it. The system's dialog tells nothing of what came of
 * it: the button is then as it was.
 */
export function PrintReceiptButton({
  receipt,
  page,
  label,
  rise = false,
  paidSale,
  onHold
}: {
  receipt: Receipt;
  /** The sale's page, whose code the receipt carries. */
  page?: ReceiptPage;
  label: string;
  /** Its labels move up as they change (LabelSwap). */
  rise?: boolean;
  /**
   * The sale just paid, its "Charge" (Sale.tappedAt), and whether its screen is the one in sight:
   * its receipt comes out by itself then, once, when this device prints so.
   */
  paidSale?: { tappedAt: number; focused: boolean };
  /** Whether the screen must stay: while it prints, and once it failed. */
  onHold?: (held: boolean) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const { printer, auto, print } = useReceiptPrinter();
  const [state, setState] = useState<PrintState>({ phase: "idle" });

  const start = async () => {
    setState({ phase: "printing" });
    onHold?.(true);
    const result = await print(receipt, page);
    if (result.status === "failed") setState({ phase: "failed", failure: result.failure });
    else {
      setState({ phase: result.status === "printed" ? "printed" : "idle" });
      onHold?.(false);
    }
  };

  const printAlone = useEffectEvent(() => {
    if (paidSale && takeAutoPrint(paidSale.tappedAt)) void start();
  });
  const alone = auto && paidSale?.focused === true;
  useEffect(() => {
    if (!alone) return;
    const timer = setTimeout(() => printAlone());
    return () => clearTimeout(timer);
  }, [alone]);

  const { phase } = state;
  useEffect(() => {
    if (phase !== "printed") return;
    const timer = setTimeout(() => setState({ phase: "idle" }), PRINTED_MS);
    return () => clearTimeout(timer);
  }, [phase]);

  if (printer.kind === "none") return null;
  const says = {
    idle: label,
    printing: t("receipts.printing"),
    printed: t("receipts.printed"),
    failed: t("receipts.retry")
  }[phase];
  return (
    <View style={styles.box}>
      {state.phase === "failed" ? (
        <PrinterFailureCallout
          failure={state.failure}
          printer={printer}
          paid={paidSale !== undefined}
        />
      ) : null}
      <Button
        variant="secondary"
        size="md"
        icon={phase === "failed" ? "arrow-rotate-right" : "print"}
        leading={
          phase === "printing"
            ? () => <Spinner size={16} />
            : phase === "printed"
              ? () => (
                  <Animated.View
                    entering={ZoomIn.duration(motion.labelCheck)
                      .delay(motion.labelInDelay)
                      .easing(CODE_CHANGE_EASING)
                      .withInitialValues({ transform: [{ scale: 0.5 }] })}
                  >
                    <Icon name="check" size={14} color={colors.success.fg} />
                  </Animated.View>
                )
              : undefined
        }
        swap={{ id: phase, rise }}
        disabled={phase === "printing"}
        onPress={() => void start()}
        testID="print-receipt"
      >
        {says}
      </Button>
    </View>
  );
}

const useStyles = makeStyles(() => ({ box: { gap: space[5] } }));
