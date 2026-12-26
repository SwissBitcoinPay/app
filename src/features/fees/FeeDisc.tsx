import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { isPayoutCurrency } from "@/config/payout-currencies";
import { currencyColors, palette, radius } from "@/theme";

/**
 * Before a fee, what it is on: the share kept in bitcoin (orange, `currency` null) or the one
 * converted, in its currency's colour, as the split's bar.
 */
export function FeeDisc({ currency, size }: { currency: string | null; size: number }) {
  const fill =
    currency !== null && isPayoutCurrency(currency) ? currencyColors[currency].fill : palette.stone;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius.pill,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: currency === null ? palette.orange : fill
      }}
    >
      {currency === null ? (
        <Icon name="bitcoin" size={size / 2} color={palette.white} />
      ) : (
        <Icon name="landmark" size={size * 0.42} color={palette.white} />
      )}
    </View>
  );
}
