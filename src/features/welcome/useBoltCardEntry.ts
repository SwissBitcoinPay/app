import { useState } from "react";

import { readsCards } from "@/features/card/useReadsCards";
import type { SettingsPatch } from "@/lib/settings/merchant";

/**
 * The welcome screen's two ways to create an account, each with its usage (no usage step:
 * src/features/onboarding/steps.ts). "Create my account": a merchant's, on to the split. "A
 * BoltCard": a card holder's, on to the card's pairing, only on a device that programs cards:
 * elsewhere the app's stores (BoltCardAppSheet.tsx). "Back" from either leads to the screen that
 * asked.
 */
export const MERCHANT_SIGN_UP: SettingsPatch = { usage: "merchant", signUp: "split" };
export const BOLTCARD_SIGN_UP: SettingsPatch = { usage: "card", signUp: "card" };

/**
 * "A BoltCard": the welcome screen's "Manage my BoltCard" and the migration's "A card"
 * (src/app/migration/choice.tsx). On a device that programs cards, `create` makes the card
 * holder's account (BOLTCARD_SIGN_UP: the passkey, then the card's pairing); elsewhere (the web
 * app, an iPad), the app on the phone, where the account is created, never an account here: the
 * panel of BoltCardAppSheet.tsx, which the screen draws with `sheet`. `start` resolves once one or
 * the other started; it never rejects.
 */
export function useBoltCardEntry(create: (signUp: SettingsPatch) => void): {
  start: () => Promise<void>;
  sheet: { visible: boolean; onClose: () => void };
} {
  const [visible, setVisible] = useState(false);
  return {
    // Known at once after the first ask (the web app: at once); never rejects.
    start: () =>
      readsCards().then((reads) => {
        if (reads) create(BOLTCARD_SIGN_UP);
        else setVisible(true);
      }),
    sheet: { visible, onClose: () => setVisible(false) }
  };
}
