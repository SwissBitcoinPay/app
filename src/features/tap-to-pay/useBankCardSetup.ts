import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { StackActions, TabActions } from "expo-router/react-navigation";
import { useEffect, useRef } from "react";

import { useUnlocked } from "@/features/navigation/lock";
import { useShellUnlock } from "@/features/navigation/unlock-context";
import { usePosProfile } from "@/features/terminal/pos";
import { isMemberProfile } from "@/lib/terminal/model";

/** "Bank card" of the settings, opened from a sale: its back button returns to that sale. */
export const BANK_CARD_FROM_SALE = "/settings/bank-card?from=sale";

/**
 * "Tap to Pay on iPhone" pressed on the owner's iPhone without a Stripe link: "Bank card" of the
 * settings opens over the sale, which stays as it is under it. The account closed (till mode), its
 * passkey first (the shell's prompt): the screen opens once the shell shows the account open (the
 * screens it guards included, Stack.Protected), not as the prompt resolves. Refused or dismissed,
 * `refused` (the latest given) and nothing opens; another prompt already open, nothing.
 */
export function useBankCardSetup(refused: () => void): () => void {
  const router = useRouter();
  const { profile } = usePosProfile();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  const shell = useShellUnlock();
  const latestRefused = useRef(refused);
  const asked = useRef(false);
  useEffect(() => {
    latestRefused.current = refused;
    if (!unlocked || !asked.current) return;
    asked.current = false;
    router.push(BANK_CARD_FROM_SALE);
  });
  return () => {
    if (unlocked) {
      router.push(BANK_CARD_FROM_SALE);
      return;
    }
    if (shell === null) {
      refused();
      return;
    }
    if (shell.unlocking) return;
    asked.current = true;
    void shell.unlock(null).then((opened) => {
      if (opened) return;
      asked.current = false;
      latestRefused.current();
    });
  };
}

/**
 * The back button of "Bank card" opened from a sale (BANK_CARD_FROM_SALE): the point of sale's tab
 * as it was left, the sale included, and "Bank card" off the settings' stack, whatever "Settings"
 * showed before (`router.back()` would show its first screen once opened in the session). Any other
 * origin, undefined: the settings' own back.
 */
export function useBackToSale(): (() => void) | undefined {
  const { from } = useLocalSearchParams<{ from?: string | string[] }>();
  const navigation = useNavigation();
  if (from !== "sale") return undefined;
  return () => {
    const stack = navigation.getState();
    navigation.getParent()?.dispatch(TabActions.jumpTo("pos"));
    navigation.dispatch(
      (stack?.index ?? 0) > 0 ? StackActions.pop() : StackActions.replace("index")
    );
  };
}
