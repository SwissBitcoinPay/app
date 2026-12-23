import { qrLevel, type QrLevel, type QrMark } from "@/components/ui/qr-modules";
import { paymentUri } from "@/lib/onchain/bip21";

import type { ChargeState } from "./useCharge";

/**
 * Which code an open sale shows: both networks in one (`both`), or one alone, for the wallets that
 * do not read the unified one. It changes what the code holds only: the sale's invoice, its address
 * and what is watched for its payment stay the same.
 */
export type CodeKind = "lightning" | "both" | "onchain";

type OpenRequest = Pick<Extract<ChargeState, { phase: "open" }>, "address" | "invoice" | "sats">;

/** Whether the sale has a code to choose: it is payable over both networks. */
export function hasCodeChoice({ address, invoice }: OpenRequest): boolean {
  return address !== null && invoice !== null;
}

/**
 * The one network the code shown carries, by choice or because the sale has no other (`kind` then
 * changes nothing); null for both.
 */
export function codeMark(open: OpenRequest, kind: CodeKind): QrMark | null {
  if (!hasCodeChoice(open)) return open.address !== null ? "bitcoin" : "lightning";
  return kind === "both" ? null : kind === "onchain" ? "bitcoin" : "lightning";
}

/**
 * The code of an open sale: both networks in one BIP-21 URI, the Lightning invoice alone, or the
 * address and its amount alone. Null when the sale has neither (never so: useSale).
 */
export function codeUri(open: OpenRequest, kind: CodeKind): string | null {
  const { address, invoice, sats } = open;
  const only = codeMark(open, kind);
  if (address !== null && only !== "lightning") {
    return paymentUri({ address, sats, invoice: only === null ? invoice?.pr : undefined });
  }
  return invoice ? `lightning:${invoice.pr}` : null;
}

/** The codes an open sale has to choose from, as drawn; none for a sale without a choice. */
export function saleCodes(open: OpenRequest): { value: string; level: QrLevel }[] {
  if (!hasCodeChoice(open)) return [];
  return (["lightning", "both", "onchain"] as const).flatMap((kind) => {
    const value = codeUri(open, kind);
    return value === null ? [] : [{ value, level: qrLevel(codeMark(open, kind)) }];
  });
}
