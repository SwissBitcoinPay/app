import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Animated, {
  FadeIn,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming
} from "react-native-reanimated";

import { Button } from "@/components/ui/Button";
import { SHEET_EASING } from "@/components/ui/easing";
import { ListRow } from "@/components/ui/ListRow";
import { StatusPill } from "@/components/ui/StatusPill";
import { Text } from "@/components/ui/Text";
import { usePosProfile } from "@/features/terminal/pos";
import { formatDate, formatDateCapitalized } from "@/lib/locale/date";
import { decimalToInteger } from "@/lib/mtpelerin/decimal";
import { orderOutcome } from "@/lib/mtpelerin/sale";
import type { MtpOrder } from "@/lib/mtpelerin/types";
import { makeStyles, motion, sans } from "@/theme";

import { OUTCOME_PILL } from "./OrderPage";
import { Card, Failure, SellBody, Waiting, busyText, decimalText, satsText } from "./parts";
import { useSellNav } from "./SellSheet";
import { useSales } from "./useOrders";

// "Show more": its button fades out, then the next sales fade in where it was, nothing moving
// under the finger. The panels' fades (Sheet's pages): kept with Reduce Motion.
const FADE_OUT = {
  duration: motion.sheetPageOut,
  easing: SHEET_EASING.out,
  reduceMotion: ReduceMotion.Never
};
const ARRIVAL = FadeIn.duration(motion.sheetPageIn)
  .delay(motion.sheetPageInDelay)
  .easing(SHEET_EASING.in)
  .reduceMotion(ReduceMotion.Never);

/*
 * "Your sales", a page of "Sell"'s panel: this year's sales from the
 * merchant's Lightning wallet, newest first, by month, each with what Mt Pelerin says of it
 * (sale.ts), and the wallet while Mt Pelerin tells no funds of it (its invoice paid or being paid).
 * The latest ones, then the next ones with "Show more" (useSales). A sale opens its progress
 * (OrderPage).
 */
export function HistoryPage() {
  const styles = useStyles();
  const { t } = useTranslation();
  const { flow, push } = useSellNav();
  const { languageTag } = usePosProfile();
  const button = useSharedValue(1);
  const buttonStyle = useAnimatedStyle(() => ({ opacity: button.get() }));
  const hideButton = async () => {
    button.set(withTiming(0, FADE_OUT));
    await new Promise<void>((resolve) => setTimeout(resolve, motion.sheetPageOut));
  };
  const { list, state, read } = useSales(flow);
  // Back once the next sales took its place: the button under them comes in with them.
  useEffect(() => button.set(1), [button, list]);

  if (list === null || list.sales.length === 0) {
    return (
      <SellBody testID="sell-history">
        {state === "failed" ? (
          <Failure failure={{ kind: "offline", retry: () => read() }} />
        ) : list === null ? (
          <Waiting label={busyText(t, "reading")} />
        ) : (
          <Text style={styles.empty} testID="sell-history-empty">
            {t("sell.history.empty")}
          </Text>
        )}
      </SellBody>
    );
  }
  const { sales, shown, more, payments, readAt } = list;
  // The first sales show with the page; those of "Show more" fade in, a new month as a whole.
  const arrives = (index: number) => shown > 0 && index >= shown;
  return (
    <SellBody testID="sell-history">
      {byMonth(sales).map(({ month, first, orders }) => (
        <Animated.View
          key={month}
          entering={arrives(first) ? ARRIVAL : undefined}
          style={styles.month}
        >
          <Text style={styles.monthTitle}>
            {formatDateCapitalized(new Date(orders[0]!.createdAt * 1000), languageTag, {
              month: "long",
              year: "numeric"
            })}
          </Text>
          <Card>
            {orders.map((order, index) => {
              const outcome = orderOutcome(
                order,
                Math.floor(readAt / 1000),
                order.paymentHash === null ? null : (payments.get(order.paymentHash) ?? null)
              );
              const sats = decimalToInteger(order.sourceAmount);
              const amount =
                decimalText(order.destAmount, order.destCurrency, languageTag, "down") ?? "—";
              const day = formatDate(new Date(order.createdAt * 1000), languageTag, {
                day: "numeric",
                month: "short"
              });
              return (
                <Animated.View
                  key={order.id}
                  entering={arrives(first + index) && !arrives(first) ? ARRIVAL : undefined}
                >
                  <ListRow
                    inset={0}
                    onPress={() => push({ name: "order", orderId: order.id })}
                    testID={`sell-sale-${order.id}`}
                  >
                    <View style={[styles.row, index > 0 && styles.divided]}>
                      <View style={styles.texts}>
                        <Text style={styles.amount}>{amount}</Text>
                        <Text style={styles.sub}>
                          {sats === null ? day : `${day} · ${satsText(sats, languageTag)}`}
                        </Text>
                      </View>
                      <StatusPill
                        state={OUTCOME_PILL[outcome]}
                        label={t(`sell.order.outcomes.${outcome}`)}
                        size="sm"
                      />
                    </View>
                  </ListRow>
                </Animated.View>
              );
            })}
          </Card>
        </Animated.View>
      ))}
      {state === "failed" ? (
        <Failure failure={{ kind: "offline", retry: () => read() }} />
      ) : more ? (
        <Animated.View
          key={sales.length}
          entering={shown > 0 ? ARRIVAL : undefined}
          style={styles.more}
        >
          <Animated.View style={buttonStyle}>
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              loading={state === "reading"}
              onPress={() => read(hideButton)}
              testID="sell-history-more"
            >
              {t("activity.showMore")}
            </Button>
          </Animated.View>
        </Animated.View>
      ) : null}
    </SellBody>
  );
}

/**
 * `orders` (newest first) by their month, in the device's time zone; `first`: the index of its
 * first one among them all.
 */
function byMonth(orders: readonly MtpOrder[]) {
  const months: { month: string; first: number; orders: MtpOrder[] }[] = [];
  for (const [index, order] of orders.entries()) {
    const date = new Date(order.createdAt * 1000);
    const month = `${date.getFullYear()}-${date.getMonth()}`;
    const last = months[months.length - 1];
    if (last?.month === month) last.orders.push(order);
    else months.push({ month, first: index, orders: [order] });
  }
  return months;
}

const useStyles = makeStyles(({ colors }) => ({
  more: { alignSelf: "center" },
  empty: { ...sans(500), fontSize: 14, color: colors.text.secondary },
  month: { gap: 10 },
  monthTitle: { ...sans(700), fontSize: 15, color: colors.text.secondary },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: colors.border.subtle },
  texts: { flex: 1, gap: 3 },
  amount: { ...sans(700), fontSize: 15, color: colors.text.primary },
  sub: { ...sans(500), fontSize: 12.5, color: colors.text.secondary }
}));
