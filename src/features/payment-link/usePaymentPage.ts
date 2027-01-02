import { useEffect, useRef, useState } from "react";

import { useSaleProof, type DomainProofState } from "@/features/domain-proof/useVerifiedDomain";
import { isTakingsSuspended } from "@/features/recovery-check/policy";
import { payRequestOf } from "@/features/terminal/invoice";
import { useRate, type RateState } from "@/features/terminal/useRate";
import { nowUnix } from "@/lib/clock";
import { supportContactOf } from "@/lib/contact/support-contact";
import { sendableSats } from "@/lib/lightning/lnurl";
import { logFailure } from "@/lib/log/log";
import { parseImageView } from "@/lib/media/image";
import {
  fetchPage,
  parsePageFragment,
  type ActivePage,
  type PageLookup,
  type RemovedPage
} from "@/lib/payment-link/page";

import type { LinkContact } from "./ContactLinks";
import type { LinkLogo } from "./link-logo";
import { makePageSale, type PageSaleResult, type SendableSats } from "./page-sale";

export type PaymentPageState =
  | { phase: "loading" | "notFound" | "newer" | "unreachable" }
  /**
   * Its owner removed it, or its business takes no payment for now (the channels' suspendedFrom).
   */
  | { phase: "removed"; page: RemovedPage }
  | { phase: "suspended"; page: ActivePage }
  | { phase: "open"; page: ActivePage };

function stateOf(lookup: PageLookup): PaymentPageState {
  if (lookup.status === "removed") return { phase: "removed", page: lookup.page };
  if (lookup.status !== "found") return { phase: lookup.status };
  const { page } = lookup;
  const suspended = isTakingsSuspended(page.suspendedFrom ?? null, nowUnix());
  return { phase: suspended ? "suspended" : "open", page };
}

/**
 * The payer's side of a payment page (src/lib/payment-link/page.ts): its record, read once from the
 * relays its URL's fragment names (`fragment`: the page is keyed by it, src/app/pay.tsx), what an
 * amount is judged with (the hour's rate, the bounds of the merchant's Lightning address), the
 * proof of the merchant's domain, and `pay`, which makes the customer's sale.
 */
export function usePaymentPage(fragment: string): {
  state: PaymentPageState;
  logo: LinkLogo | null;
  /** How to reach the business, once the page is read; null before, and without any. */
  contact: LinkContact | null;
  proof: DomainProofState;
  rate: RateState;
  /** Null until the merchant's Lightning address told them: an amount is then judged by `pay`. */
  limits: SendableSats | null;
  retry: () => void;
  /** Null when a sale is being made already, which answers for both. */
  pay: (minor: number, message: string) => Promise<PageSaleResult | null>;
} {
  const [link] = useState(() => parsePageFragment(fragment));
  const [read, setRead] = useState<{
    state: PaymentPageState;
    /** The relays the page was found on: where its sales go. */
    relays: readonly string[] | null;
  }>({ state: { phase: link.status === "page" ? "loading" : "notFound" }, relays: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (link.status !== "page") return;
    let alive = true;
    void fetchPage(link.ref).then((result) => {
      if (alive) {
        setRead({ state: stateOf(result), relays: "relays" in result ? result.relays : null });
      }
    });
    return () => {
      alive = false;
    };
  }, [link, attempt]);

  const { state, relays } = read;
  const page = "page" in state ? state.page : null;
  const open = state.phase === "open" ? state.page : null;

  const proof = useSaleProof(
    fragment,
    page && relays
      ? {
          owner: page.linkOwner,
          lightningAddress: page.lightningAddress,
          onchainAddress: null,
          relays
        }
      : null,
    page === null && state.phase !== "loading"
  );
  const rate = useRate(open?.currency ?? null);

  const [limits, setLimits] = useState<SendableSats | null>(null);
  const address = open?.lightningAddress ?? null;
  useEffect(() => {
    if (address === null) return;
    let alive = true;
    payRequestOf(address).then(
      (request) => {
        if (alive) setLimits(sendableSats(request));
      },
      // "Pay" asks again.
      (error: unknown) => logFailure("Reading the merchant's Lightning address failed", error)
    );
    return () => {
      alive = false;
    };
  }, [address]);

  // A ref: two taps must make one sale, before any render.
  const paying = useRef(false);
  const pay = async (minor: number, message: string): Promise<PageSaleResult | null> => {
    if (link.status !== "page" || !open || !relays || paying.current) return null;
    // Never fixed from another hour's point: the shown one may have ended since.
    const current = rate.current();
    if (current === undefined) return { status: "failed" };
    paying.current = true;
    const result = await makePageSale(link.ref, open, relays, { minor, message, rate: current });
    if (result.status === "tooLow" || result.status === "tooHigh") setLimits(result.limits);
    // Once made, the sale is the page's: no other one.
    if (result.status !== "made") paying.current = false;
    return result;
  };

  const logo = page ? parseImageView(page.logo) : null;
  const contact = page ? supportContactOf(page.supportEmail, page.supportWebsite) : null;
  return {
    state,
    logo:
      page && logo && relays
        ? {
            logo,
            logoOnDark: parseImageView(page.logoOnDark),
            relays,
            name: page.businessName
          }
        : null,
    contact: page && contact ? { ...contact, businessName: page.businessName } : null,
    proof,
    rate,
    limits,
    retry: () => {
      setRead({ state: { phase: "loading" }, relays: null });
      setAttempt((n) => n + 1);
    },
    pay
  };
}
