import { useTranslation } from "react-i18next";

import { Text } from "@/components/ui/Text";
import { useActivityFormat } from "@/features/activity/format";
import { knownReservedSats } from "@/features/fees/available";
import { usePosProfile } from "@/features/terminal/pos";
import { withCurrency } from "@/lib/locale/currency";
import { makeStyles, sans, type } from "@/theme";

import { satsText } from "./parts";

/**
 * Why an amount above what the main balance may send (`over`) is refused: the share that waits for
 * its sale is set aside. Nothing without such a share, nor under it.
 */
export function ReservedNote({ over }: { over: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const format = useActivityFormat();
  const sats = over ? knownReservedSats() : 0n;
  if (sats === 0n) return null;
  const figure = format.fiatFigure(sats);
  return (
    <Text style={styles.note} testID="reserved-note">
      {t("sell.waiting.limit", {
        amount:
          figure === null
            ? satsText(sats, languageTag)
            : withCurrency(figure, format.currency, languageTag)
      })}
    </Text>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  note: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.4,
    color: colors.text.secondary
  }
}));
