import type { TFunction } from "i18next";

import { logFailure } from "@/lib/log/log";
import { StripeApiError } from "@/lib/tap-to-pay/stripe-api";

/** What Stripe's refusal of the key or of a location means for the merchant. */
export function stripeErrorMessage(error: unknown, t: TFunction): string {
  if (!(error instanceof StripeApiError)) return t("bankCard.settings.keyStep.network");
  switch (error.code) {
    case "unknownKey":
      return t("bankCard.settings.keyStep.unknownKey");
    case "permission":
      return t("bankCard.settings.keyStep.permission", {
        permission: error.permission ?? "rak_terminal_connection_token_write"
      });
    case "locationUnknown":
      return t("bankCard.failure.locationUnknown.owner");
    case "refused":
      return t("bankCard.settings.keyStep.refused", { reason: error.reason ?? "" });
    default:
      return t("bankCard.settings.keyStep.network");
  }
}

/** A Stripe answer the merchant can do nothing about is the app's failure: logged. */
export function logStripeFailure(event: string, error: unknown): void {
  if (
    !(error instanceof StripeApiError) ||
    error.code === "network" ||
    error.code === "invalidResponse"
  ) {
    logFailure(event, error);
  }
}
