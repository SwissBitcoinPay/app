import { CARD_WAKE_MAX_MS } from "@/config/card";
import { currentCardPayment } from "@/features/card/payments";
import { logFailure } from "@/lib/log/log";
import type { ProfileNotice } from "@/lib/profiles/registry-format";
import { updateDeviceProfiles } from "@/lib/profiles/registry";
import { within } from "@/lib/within";

import { reloadApp } from "./reload";

/*
 * The app reloading itself in the slot its profiles name (src/lib/profiles/): always on the start
 * (`/`), whatever screen showed, so that the launch takes the step noted for the slot
 * (src/app/index.tsx). The reload is noted first (`relaunchAt`): the link the app's process was
 * opened with, which a native reload hands over again, is not taken again
 * (src/app/+native-intent.ts, AppShell).
 */

/** Settles once no card payment runs (its answer to the point of sale included), or late. */
async function cardPaymentsSettled(): Promise<void> {
  const payment = currentCardPayment();
  if (!payment) return;
  await within(payment.done(), CARD_WAKE_MAX_MS).catch(() => undefined);
}

/**
 * Reloads the app on the start, once no card payment runs any more (a payment cut short would
 * leave its point of sale without an answer). `notice`: told once by the run that follows
 * (src/features/profiles/ProfileNotice.tsx). Resolves once the reload is asked.
 */
export async function relaunchApp(reason: string, notice?: ProfileNotice): Promise<void> {
  await cardPaymentsSettled();
  try {
    await updateDeviceProfiles((current) => ({
      ...current,
      relaunchAt: Date.now(),
      notice: notice ?? current.notice
    }));
  } catch (error) {
    // Reloaded all the same: a launch link, if any, may then be taken again.
    logFailure("Noting the app's reload failed", error);
  }
  await reloadApp(reason);
}
