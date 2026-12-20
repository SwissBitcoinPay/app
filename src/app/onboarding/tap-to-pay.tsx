import { Redirect } from "expo-router";

import { getAccountSettings } from "@/features/account/session";
import { accountRoutes } from "@/features/onboarding/steps";
import { BankCardSignUpStep } from "@/features/tap-to-pay/BankCardSignUpStep";

/**
 * The sign-up's last step on a phone that can take bank cards, after the setup screen
 * (useAccountSetup): BankCardSignUpStep. Only for an account whose sign-up is done: opened
 * otherwise (a link), it leads to the step the sign-up stopped at, as the setup screen does.
 */
export default function BankCardStepScreen() {
  const settings = getAccountSettings();
  if (settings && settings.signUp !== "done") {
    return <Redirect href={accountRoutes(settings).at(-1) ?? "/"} />;
  }
  return <BankCardSignUpStep />;
}
