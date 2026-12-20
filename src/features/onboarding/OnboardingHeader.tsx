import { useSegments } from "expo-router";
import { useState } from "react";

import { StepHeader } from "@/components/layout/StepHeader";
import { getAccountSettings, getAccountWalletId } from "@/features/account/session";
import { migrationCreated } from "@/features/migration/flow";

import { useOnboarding } from "./state";
import {
  bankCardStep,
  bankCardStepDue,
  isOnboardingRoute,
  onboardingStep,
  setupStep,
  type OnboardingRoute
} from "./steps";
import { useBack } from "./useBack";

/**
 * The step header of the sign-up, drawn once by the onboarding layout above its stack: it follows
 * the current route instead of being part of each step, so it stays in place and its dots animate
 * when the step changes.
 */
export function OnboardingHeader() {
  const segments: readonly string[] = useSegments();
  const { usage, bitcoinPercent, setupFailed, backBlocked } = useOnboarding();
  const segment = segments[0] === "onboarding" ? segments[1] : undefined;
  const route: OnboardingRoute | "setup" | "tap-to-pay" | null =
    isOnboardingRoute(segment) || segment === "setup" || segment === "tap-to-pay" ? segment : null;
  // Leaving the sign-up (back to the welcome screen, on to the point of sale), the route is no
  // longer a step while the steps slide out of sight: the header keeps the last one, the setup
  // screen's and the bank card step's included.
  const [lastRoute, setLastRoute] = useState<OnboardingRoute | "setup" | "tap-to-pay">(
    route ?? "split"
  );
  if (route && route !== lastRoute) setLastRoute(route);
  const shown = route ?? lastRoute;
  // The bank card step's dot, last of the path, when the sign-up ends on it.
  const bankCard = bankCardStepDue(getAccountSettings(), migrationCreated(getAccountWalletId()));
  // The setup screen after the last step: its dots stay those of the last step; "back" waits for
  // the point of sale's preparation, and leads to that step once it failed. The bank card step
  // after it: "back" greyed, the account done.
  const setup = shown === "setup";
  const step =
    shown === "tap-to-pay"
      ? bankCardStep(bitcoinPercent)
      : setup
        ? setupStep({ usage, bitcoinPercent, bankCard })
        : onboardingStep(shown, { usage, bitcoinPercent, bankCard });
  const back = useBack(step.backFallback);

  return (
    <StepHeader
      steps={step.steps}
      onBack={back}
      backDisabled={(setup && !setupFailed) || shown === "tap-to-pay" || backBlocked}
    />
  );
}
