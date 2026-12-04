import { useEffect, useEffectEvent, useRef, useState } from "react";

import { FOLLOW_FOR_MS, FOLLOW_INTERVAL_MS } from "@/config/wallet";
import { WalletError, WithdrawError, type WithdrawErrorCode } from "@/lib/breez/errors";
import type { Wallet, WalletPayment, WithdrawSource } from "@/lib/breez/types";
import { isWithdrawReceipt } from "@/lib/breez/withdraw-input";
import { logFailure } from "@/lib/log/log";

import { parseSats, satsText } from "./amount";

/** How many of the newest payments are read at each look for the withdrawal's payment. */
const FOLLOW_PAGE = 20;

/** Why the amount typed cannot be asked (an instruction under the field). */
export type WithdrawAmountIssue =
  { kind: "invalid" } | { kind: "belowMin"; sats: bigint } | { kind: "aboveMax"; sats: bigint };

/**
 * Where the withdrawal stands: `confirm`, the form (`notSent`: the last attempt asked nothing of
 * the service, said above the button); `requesting`, the SDK at work; `pending`, the service took
 * the request for `askedSats` and its payment is looked for (`following` until FOLLOW_FOR_MS);
 * `failed`, the
 * service refused, the SDK refused its callback, or its answer is not known: never asked again
 * from here (the code is scanned again, a `k1` already given is never given twice).
 */
export type WithdrawPhase =
  | { phase: "confirm"; notSent: boolean }
  | { phase: "requesting" }
  | { phase: "pending"; paymentHash: string; askedSats: bigint; following: boolean }
  | {
      phase: "failed";
      code: Exclude<WithdrawErrorCode, "notSent">;
      /** With `refused`: the service's reason, cleaned; null without one. */
      reason: string | null;
    };

/**
 * "Send" once an LNURL-withdraw is read (useSend's `withdraw`): the amount to receive, in sats,
 * the service's maximum first (none to type when it asks one amount only), then the request, no
 * passkey (nothing leaves the wallet). The payment counts once the wallet received it, completed,
 * for the invoice given to the service (isWithdrawReceipt): then `onReceived` with what it
 * credited. Without it when the SDK returns, its payment is looked for every FOLLOW_INTERVAL_MS
 * for FOLLOW_FOR_MS among the newest payments.
 */
export function useWithdraw({
  source,
  withdrawLnurl,
  listPaymentsPage,
  onReceived
}: {
  source: WithdrawSource;
  withdrawLnurl: Wallet["withdrawLnurl"];
  listPaymentsPage?: Wallet["listPaymentsPage"];
  /** The payment came: what it credited, in sats. */
  onReceived: (sats: bigint) => void;
}) {
  const fixed = source.minSats === source.maxSats;
  const [amountText, setAmountText] = useState(() => satsText(source.maxSats));
  const [state, setState] = useState<WithdrawPhase>({ phase: "confirm", notSent: false });
  // A double tap must not ask twice.
  const busy = useRef(false);
  const alive = useRef(true);
  // Told once: the request's answer and its following may both find the payment.
  const told = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const typed = parseSats(amountText);
  const amountSats = fixed ? source.maxSats : typed !== null && typed > 0n ? typed : null;
  let amountIssue: WithdrawAmountIssue | null = null;
  if (amountSats === null) amountIssue = { kind: "invalid" };
  else if (amountSats < source.minSats) amountIssue = { kind: "belowMin", sats: source.minSats };
  else if (amountSats > source.maxSats) amountIssue = { kind: "aboveMax", sats: source.maxSats };

  const received = (payment: WalletPayment, asked: bigint) => {
    if (told.current) return;
    told.current = true;
    // What the wallet credited is what is said, whatever was asked.
    if (payment.amountSats !== asked) logFailure("The withdrawal paid another amount");
    onReceived(payment.amountSats);
  };
  // From the following: its interval is never started again for a new `onReceived`.
  const found = useEffectEvent(received);

  const canRequest = state.phase === "confirm" && amountIssue === null && amountSats !== null;

  const request = async () => {
    if (busy.current || !canRequest || amountSats === null) return;
    busy.current = true;
    setState({ phase: "requesting" });
    try {
      let result: Awaited<ReturnType<Wallet["withdrawLnurl"]>>;
      try {
        result = await withdrawLnurl(source, amountSats);
      } catch (error) {
        // Its messages may repeat what was scanned, or the service's reason.
        logFailure("Requesting the withdrawal failed", error, false);
        if (!alive.current) return;
        const code = withdrawCodeOf(error);
        if (code === "notSent") {
          setState({ phase: "confirm", notSent: true });
        } else {
          setState({
            phase: "failed",
            code,
            reason: error instanceof WithdrawError ? error.reason : null
          });
        }
        return;
      }
      if (!alive.current) return;
      if (result.received) {
        received(result.received, amountSats);
        return;
      }
      setState({
        phase: "pending",
        paymentHash: result.paymentHash,
        askedSats: amountSats,
        following: true
      });
    } finally {
      busy.current = false;
    }
  };

  // The service took the request: its payment is looked for a while.
  const following = state.phase === "pending" && state.following ? state : null;
  const pendingHash = following?.paymentHash ?? null;
  const askedSats = following?.askedSats ?? null;
  useEffect(() => {
    if (pendingHash === null || askedSats === null) return;
    let stopped = false;
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > FOLLOW_FOR_MS) {
        clearInterval(timer);
        if (!stopped) {
          setState({ phase: "pending", paymentHash: pendingHash, askedSats, following: false });
        }
        return;
      }
      if (!listPaymentsPage) return;
      listPaymentsPage({ limit: FOLLOW_PAGE }).then(
        ({ payments }) => {
          if (stopped) return;
          const payment = payments.find((p) => isWithdrawReceipt(p, pendingHash));
          if (payment) found(payment, askedSats);
        },
        (error: unknown) => {
          logFailure("Following the withdrawal failed", error, false);
        }
      );
    }, FOLLOW_INTERVAL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [pendingHash, askedSats, listPaymentsPage]);

  return {
    source,
    /** The service asks one amount only: shown, no field. */
    fixed,
    amountText,
    setAmountText: state.phase === "confirm" ? setAmountText : undefined,
    amountSats,
    amountIssue,
    state,
    canRequest,
    request
  };
}

export type WithdrawState = ReturnType<typeof useWithdraw>;

/**
 * What a failed request tells: WithdrawError's code; the wallet closed before anything was asked
 * (wallet.use's `notConnected`), `notSent`; anything else, `uncertain`: never a claim.
 */
function withdrawCodeOf(error: unknown): WithdrawErrorCode {
  if (error instanceof WithdrawError) return error.code;
  if (error instanceof WalletError && error.code === "notConnected") return "notSent";
  return "uncertain";
}
