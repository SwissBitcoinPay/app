import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Callout } from "@/components/ui/Callout";
import { isTakingsSuspended, takingsSuspendedFrom } from "@/features/recovery-check/policy";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import { nowUnix } from "@/lib/clock";
import { isMemberProfile, type TerminalProfile } from "@/lib/terminal/model";

import { usePosOptions } from "./options";

/*
 * The takings suspended: from the deadline of its owner's check of the 12 words on
 * (src/features/recovery-check/policy.ts takingsSuspendedFrom), the business's account takes no
 * new payment. Its points of sale (the owner's, till mode included, and its employees') open no
 * sale: "Charge" is off and says why, no Lightning invoice is asked, no on-chain address taken,
 * nothing declared. Nor is an invoice sent ("New invoice"), nor a payment received into the
 * wallet ("Receive", a card topped up from another wallet). What was created before stays payable
 * (a sale open, an invoice or a payment link sent), followed and settled as ever; payments sent are
 * never refused. Each device reads the deadline it was given ahead (its point of sale's options,
 * options.ts: from the account's settings on the owner's devices, from its channel on an
 * employee's), and stops at that time on its own: no write of the owner is needed then. A check of
 * the words gives a later one, which the device takes as it reads the settings or its channel
 * again.
 */

/** How often a screen reads the clock again before the deadline: as the check's banner. */
const TICK_MS = 60_000;

/**
 * Whether the takings are suspended now, for a deadline `suspendedFrom` (null: none; undefined:
 * not read yet, so undefined), the clock read again each minute until it comes.
 */
function useSuspendedNow(suspendedFrom: number | null | undefined): boolean | undefined {
  // The clock read again as the deadline comes or moves (a check of the words): a time read
  // before would say "suspended" for a check just done.
  const [clock, setClock] = useState(() => ({ suspendedFrom, now: nowUnix() }));
  if (clock.suspendedFrom !== suspendedFrom) setClock({ suspendedFrom, now: nowUnix() });
  const { now } = clock;
  const waiting = typeof suspendedFrom === "number" && now < suspendedFrom;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setClock({ suspendedFrom, now: nowUnix() }), TICK_MS);
    return () => clearInterval(timer);
  }, [waiting, suspendedFrom]);
  if (suspendedFrom === undefined) return undefined;
  return isTakingsSuspended(suspendedFrom, now);
}

/**
 * Whether `profile`'s point of sale takes no new payment now (its options' deadline):
 * undefined while its options are read, which neither charges nor says it is suspended.
 */
export function useTakingsSuspended(profile: TerminalProfile): boolean | undefined {
  const options = usePosOptions(profile);
  return useSuspendedNow(options === undefined ? undefined : options.suspendedFrom);
}

/**
 * Whether the open account takes no new payment now, from its settings (the wallet's screens,
 * which need it open): false without an open account.
 */
export function useAccountTakingsSuspended(): boolean {
  const settings = useAccountSettings();
  const suspended = useSuspendedNow(
    settings !== null && settings.signUp === "done"
      ? takingsSuspendedFrom(settings.recoveryCheck)
      : null
  );
  return suspended === true;
}

/**
 * Why "Charge" is off: the owner is told to check the 12 words, an employee that the owner must.
 * Null unless `suspended`.
 */
export function TakingsSuspendedCallout({
  profile,
  suspended
}: {
  profile: TerminalProfile;
  suspended: boolean | undefined;
}) {
  const { t } = useTranslation();
  if (suspended !== true) return null;
  return (
    <Callout tone="error" testID="takings-suspended">
      {t(isMemberProfile(profile) ? "pos.suspended.member" : "pos.suspended.owner")}
    </Callout>
  );
}
