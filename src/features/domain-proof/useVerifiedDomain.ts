import { useEffect, useState } from "react";

import { PAYER_DOMAIN_WAIT_MS } from "@/config/domain-proof";
import { verifySale, type SaleToVerify } from "@/lib/domain-proof/verify";

/*
 * The payer's page of a payment link and the proof of the merchant's domain
 * (src/lib/domain-proof/verify.ts): read by the payer's device as soon as the sale is read, once,
 * alongside the invoice. The page waits for it PAYER_DOMAIN_WAIT_MS longer than for the invoice at
 * most (useDomainGate), its loading scene showing meanwhile; then the domain shows with the
 * invoice, or never on that page: it never appears after the invoice did. No retry: a proof not
 * read in time is no badge.
 */

/** Where the proof of a sale's domain stands. */
export type DomainProofState =
  | { status: "pending" }
  /** Read: the domain proven, or null (none, not proven, not readable). */
  | { status: "settled"; domain: string | null };

const PENDING: DomainProofState = { status: "pending" };

/**
 * The proof of the domain of `sale` (null while it is not read; `settled` with null once there is
 * none to read: a link not found, invalid), read once per `key` (the link), with the first sale
 * read for it.
 */
export function useSaleProof(
  key: string,
  sale: SaleToVerify | null,
  none: boolean
): DomainProofState {
  const [proof, setProof] = useState<{ key: string; state: DomainProofState } | null>(null);
  // The sale the proof is read for: the first one read for the key.
  const [target, setTarget] = useState<{ key: string; sale: SaleToVerify } | null>(null);
  if (sale !== null && target?.key !== key) setTarget({ key, sale });
  useEffect(() => {
    if (target === null) return;
    let alive = true;
    void verifySale(target.sale).then((result) => {
      if (!alive) return;
      setProof({
        key: target.key,
        state: {
          status: "settled",
          domain: result.status === "verified" ? result.domain : null
        }
      });
    });
    return () => {
      alive = false;
    };
  }, [target]);
  if (proof?.key === key) return proof.state;
  if (target?.key !== key && none) return { status: "settled", domain: null };
  return PENDING;
}

/**
 * Whether the page holds its loading scene for the proof (`hold`), and the domain it shows. While
 * a screen that can show the domain is `ready` (the invoice, its details), the page waits for the
 * proof PAYER_DOMAIN_WAIT_MS at most; the domain is then fixed for good: the proven one, or none.
 * Once another screen showed first (one without the domain), the page never waits for it.
 */
export function useDomainGate(
  ready: boolean,
  shows: boolean,
  proof: DomainProofState
): { hold: boolean; domain: string | null } {
  // undefined until fixed.
  const [fixed, setFixed] = useState<string | null | undefined>(undefined);
  const [armed, setArmed] = useState(false);
  const [expired, setExpired] = useState(false);
  const [shownWithout, setShownWithout] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setExpired(true), PAYER_DOMAIN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [armed]);
  let decided = fixed;
  if (decided === undefined && ready) {
    if (!shows) {
      if (!shownWithout) setShownWithout(true);
    } else if (proof.status === "settled") {
      decided = proof.domain;
    } else if (shownWithout || expired) {
      decided = null;
    } else if (!armed) {
      setArmed(true);
    }
    if (decided !== undefined) setFixed(decided);
  }
  return {
    hold: decided === undefined && ready && shows && !shownWithout,
    domain: decided ?? null
  };
}
