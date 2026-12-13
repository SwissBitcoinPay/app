import { useCallback, useEffect, useRef, useState } from "react";

import { getAccountWalletId } from "@/features/account/session";
import type { LegacySession } from "@/lib/legacy-v2/server";

import { checkBankRelease, type BankTransfer } from "./bank-release";
import { isFreezeOwed } from "./freeze";
import { holdLegacySession } from "./legacy-session";

/**
 * Where the release of the v2 IBAN stands on the bank step (bank-release.ts), as it shows:
 * - `idle`: nothing asked, or the IBAN free (the registration at Mt Pelerin goes on);
 * - `checking`: the v2 server asked ("Checking your old account…", the form greyed);
 * - `busy`: still `pending` after a minute ("try again in a few minutes");
 * - `failed`: no answer (`blocked`: the network refused);
 * - `password`: no session of the v2 account: its e-mail and password asked, in a panel;
 * - `transferring`: its balance wired, the IBAN free later: "Start in bitcoin";
 * - `support`: only support can go on: "Contact support", and "Start in bitcoin".
 */
export type BankStepRelease =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "busy" }
  | { phase: "failed"; blocked: boolean }
  | { phase: "password" }
  | { phase: "transferring"; transfer: BankTransfer }
  | { phase: "support" };

/**
 * The release of the v2 IBAN before the bank step registers it at Mt Pelerin: only for an account
 * this device migrated whose v2 account is not frozen yet (isFreezeOwed), never for another
 * sign-up (nothing asked). `release` resolves true when the registration may go on, false when it
 * stops there (`state` says why). `withSession`: the session the panel's password opened, held
 * for the freeze and the copy of the history after it.
 */
export function useBankStepRelease(): {
  state: BankStepRelease;
  release: () => Promise<boolean>;
  withSession: (session: LegacySession) => void;
  closePassword: () => void;
} {
  const [state, setState] = useState<BankStepRelease>({ phase: "idle" });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const release = useCallback(async (): Promise<boolean> => {
    const walletId = getAccountWalletId();
    if (!walletId || !(await isFreezeOwed(walletId))) return true;
    if (!mounted.current) return false;
    setState({ phase: "checking" });
    const answer = await checkBankRelease({ live: () => mounted.current });
    if (!mounted.current) return false;
    switch (answer.kind) {
      case "free":
        setState({ phase: "idle" });
        return true;
      case "transferring":
        setState({ phase: "transferring", transfer: answer.transfer });
        return false;
      case "pending":
        setState({ phase: "busy" });
        return false;
      case "support":
        setState({ phase: "support" });
        return false;
      case "noSession":
        setState({ phase: "password" });
        return false;
      case "failed":
        setState({ phase: "failed", blocked: answer.blocked });
        return false;
    }
  }, []);

  const withSession = useCallback((session: LegacySession) => {
    holdLegacySession(session);
    setState({ phase: "idle" });
  }, []);

  const closePassword = useCallback(() => {
    setState((current) => (current.phase === "password" ? { phase: "idle" } : current));
  }, []);

  return { state, release, withSession, closePassword };
}
