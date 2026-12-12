import { createContext, useContext, useEffect, useState, type RefObject } from "react";
import { useReducedMotion } from "react-native-reanimated";

/** What scrolls a screen's content: a ScrollView, KeyboardAwareScrollView's included. */
type Scrollable = { scrollTo: (options: { y: number; animated: boolean }) => void };

/**
 * The scroll view of the content shown (StepScreen's, "Sell"'s page body SellBody), for what
 * appears at its top while the merchant is further down.
 */
export const ContentScrollContext = createContext<RefObject<Scrollable | null> | null>(null);

/**
 * The content scrolled back to its top as the component that calls it appears: what a button at
 * the bottom of a long form leads to and is said above it ("Change number" of an IBAN another Mt
 * Pelerin profile has) is never out of sight. Once, as it appears; without the scroll's animation
 * under Reduce Motion. Nothing outside such a scroll view.
 */
export function useScrollToContentTop(): void {
  const scroll = useContext(ContentScrollContext);
  const reduceMotion = useReducedMotion();
  // As it appeared: a change of the setting afterwards scrolls nothing.
  const [animated] = useState(!reduceMotion);
  useEffect(() => {
    scroll?.current?.scrollTo({ y: 0, animated });
  }, [scroll, animated]);
}
