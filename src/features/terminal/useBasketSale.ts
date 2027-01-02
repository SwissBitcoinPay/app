import { useIsFocused } from "expo-router";
import { useEffect, useRef } from "react";

import type { Article } from "@/lib/catalog/article";
import { secureRandomBytes } from "@/lib/random";
import { currentRelays } from "@/lib/relays/current";
import { fiatToSats } from "@/lib/terminal/amount";
import { basketTotal, saleLines, unitPrice, type BasketTotal } from "@/lib/terminal/basket";

import { usePos } from "./pos";
import { useTakingsSuspended } from "./suspension";

/**
 * The basket's sale ("Items", the scan and the basket), in the till's unit (pos.tsx): its total
 * at the rates shown, and `charge`, which fixes the sale as "Charge" of the keypad does: the total
 * at the points of this instant (an article in another currency converted at the same hour's), its
 * sats rounded up, the note, a key of its own. `charge` returns false when no amount can be fixed
 * now (no rate, an empty basket, the screen not shown, a sale already being fixed by this screen),
 * and while the takings are suspended or that is not known yet (`suspended`, suspension.tsx).
 */
export function useBasketSale() {
  const pos = usePos();
  const { profile, unit, unitRate, basket, catalog, rateOf, currentRateOf, note, setSale } = pos;
  // In sats for sats and BTC (saleDigits): BTC's 8 decimals are sats.
  const to = { currency: unit.currency, digits: unit.saleDigits };
  const total: BasketTotal = basketTotal(basket, catalog.articles, to, rateOf, unit.max);
  const sats =
    total.status === "ok" && total.minor > 0 && unitRate.rate !== undefined
      ? fiatToSats(total.minor, to.digits, unitRate.rate)
      : null;
  const suspended = useTakingsSuspended(profile);
  const canCharge = sats !== null && sats > 0n && suspended === false;
  const focused = useIsFocused();
  // A ref: a double tap must not fix a second sale before the navigation renders again.
  const charging = useRef(false);
  useEffect(() => {
    if (focused) charging.current = false;
  }, [focused]);

  const charge = (): boolean => {
    if (!canCharge || !focused || charging.current) return false;
    // Never fixed with another hour's point (requireFreshRate): the shown one may have ended since.
    const fixed = basketTotal(basket, catalog.articles, to, currentRateOf, unit.max);
    const current = currentRateOf(unit.currency);
    if (fixed.status !== "ok" || fixed.minor <= 0 || current === undefined) return false;
    const fixedSats = fiatToSats(fixed.minor, to.digits, current);
    if (fixedSats <= 0n) return false;
    charging.current = true;
    setSale({
      minor: fixed.minor,
      currency: unit.currency,
      digits: to.digits,
      unit: unit.code,
      sats: fixedSats,
      note,
      tappedAt: Date.now(),
      key: secureRandomBytes(32),
      relays: currentRelays(),
      basket,
      lines: saleLines(basket, catalog.articles, to, currentRateOf)
    });
    return true;
  };

  /** One unit of `article` in the till's unit (sats for sats and BTC), at the rates shown. */
  const priceOf = (article: Article): number | undefined => unitPrice(article, to, rateOf);

  return { total, sats, canCharge, suspended, charge, priceOf };
}
