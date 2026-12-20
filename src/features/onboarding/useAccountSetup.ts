import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect, useState } from "react";
import { BackHandler } from "react-native";

import { getAccountSettings, getAccountWalletId } from "@/features/account/session";
import { addCardHref } from "@/features/card/add-card-href";
import { migrationCreated } from "@/features/migration/flow";
import { freezeWithHeldSession } from "@/features/migration/late-freeze";
import { prepareThisDevice } from "@/features/terminal/activate";
import { logFailure } from "@/lib/log/log";
import type { MerchantSettings } from "@/lib/settings/merchant";

import { useOnboarding } from "./state";
import { accountHome, bankCardStepDue } from "./steps";

/** The last preparation started: the next one waits for it to end. */
let preparation: Promise<unknown> = Promise.resolve();

/**
 * Prepares this device for the open account (prepareThisDevice: a merchant's point of sale, a card
 * holder's device without a wallet), once the previous
 * preparation ended, whatever its outcome: two never run at once (the setup screen left on the web
 * while one runs, then opened again), and each reads the settings as they are when it starts.
 */
function prepareTerminal(): Promise<unknown> {
  const run = preparation
    .catch(() => undefined)
    .then(() => {
      const settings = getAccountSettings();
      if (!settings) throw new Error("No account is open");
      return prepareThisDevice(settings);
    });
  preparation = run;
  return run;
}

/**
 * Where the sign-up ends once this device is prepared: the account's home; a card holder's sign-up
 * ended with the card paired: on to their cards, its "Top up" open when asked (`recharge`, its
 * card's id: CardsScreen.tsx). A merchant who holds cards too ("Both" of
 * src/app/migration/choice.tsx), whose migration is no longer in memory (the app closed at a
 * step): "Add a card", as the migration's last screen leads to. A v2 owner's migration
 * (`migrated`) ends on its last screen (src/app/migration/done.tsx).
 */
export function signUpEnd(
  settings: Pick<MerchantSettings, "usage" | "withCards"> | null,
  { migrated, recharge }: { migrated: boolean; recharge?: string }
): Href {
  const usage = settings?.usage ?? null;
  if (migrated) return "/migration/done";
  if (usage === "card" && recharge) {
    return {
      pathname: "/cards",
      params: { added: recharge, open: "recharge", at: String(Date.now()) }
    };
  }
  if (usage !== "card" && settings?.withCards) return addCardHref();
  return accountHome({ usage });
}

/**
 * The setup screen after "Start accepting payments" or the card step
 * (src/app/onboarding/setup.tsx):
 * prepares this device as soon as it shows (a merchant's point of sale: its Lightning address, its
 * on-chain addresses, activateTerminal; a card holder's device: prepareCardHolder), then opens it in place of the whole history: "back" must not lead into the
 * steps again (signUpEnd). A merchant's sign-up due to end on the bank card step
 * (bankCardStepDue) goes there first, in place of the setup screen: the step leaves the sign-up
 * itself. Only for an account whose sign-up is done (the screen leads elsewhere otherwise).
 *
 * Until it fails, the screen cannot be left from the app: the header's back button is greyed,
 * iOS's swipe off (`gestureEnabled` of the screen) and Android's back button held. A failure shows
 * until `retry`; the header's back button then leads to the last step. A screen left meanwhile (the
 * browser's back button) leads nowhere: its preparation goes on, the next one waits for it.
 */
export function useAccountSetup(): { failed: boolean; retry: () => void } {
  const router = useRouter();
  const { setupFailed, setSetupFailed } = useOnboarding();
  const [attempt, setAttempt] = useState(0);
  // The card step's "Top up the card" (src/app/onboarding/card.tsx): its card's id.
  const { recharge } = useLocalSearchParams<{ recharge?: string }>();

  useEffect(() => {
    if (getAccountSettings()?.signUp !== "done") return;
    let active = true;
    prepareTerminal().then(
      () => {
        if (!active) return;
        const settings = getAccountSettings();
        const migrated = migrationCreated(getAccountWalletId());
        // A v2 owner's migration ends on its last screen (signUpEnd). Else, one whose bank step
        // asked the v2 password after a restart of the app: its v2 account frozen and its history
        // copied with that session, in the background.
        if (!migrated) void freezeWithHeldSession();
        if (bankCardStepDue(settings, migrated)) {
          router.replace("/onboarding/tap-to-pay");
          return;
        }
        router.dismissTo("/");
        router.replace(signUpEnd(settings, { migrated, recharge }));
      },
      (error: unknown) => {
        logFailure("Preparing the point of sale failed", error);
        if (active) setSetupFailed(true);
      }
    );
    return () => {
      active = false;
    };
  }, [attempt, recharge, router, setSetupFailed]);

  // A step finished again after a failure starts afresh.
  useEffect(() => () => setSetupFailed(false), [setSetupFailed]);

  useEffect(() => {
    if (setupFailed) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, [setupFailed]);

  return {
    failed: setupFailed,
    retry: () => {
      setSetupFailed(false);
      setAttempt((count) => count + 1);
    }
  };
}
