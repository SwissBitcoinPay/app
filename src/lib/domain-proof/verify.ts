import { checkDns, type DnsOptions } from "./dns";
import { hasVoucher, readClaim, type ReadOptions } from "./records";

/*
 * Whether the payer's page of a sale shows the merchant's domain (verifySale): each link checked
 * on its own, by the payer's device, from the link alone. The chain of the proof:
 * 1. the link names the business's link owner key (`owner`); the claim of its author (records.ts)
 *    names the domain and the Lightning address the link must name, so that a link a third party
 *    made with the business's key but its own address gets nothing;
 * 2. a link with an on-chain address needs the owner's voucher of that address;
 * 3. the domain's TXT record holds the fingerprint of `owner` (keys.ts), as DNS_CONFIRMATIONS of the
 *    resolvers give it (dns.ts).
 * All true: the domain. Anything else: nothing, never a warning.
 */

/** What the proof of a sale's domain gives. */
export type SaleProof =
  | { status: "verified"; domain: string }
  /** No domain, a removed one, another Lightning address, an address not vouched for, no record. */
  | { status: "unverified" }
  /** The relays or the resolvers could not tell. */
  | { status: "unknown" };

export type SaleToVerify = {
  /** The link owner key the sale's link names (x-only, hex). */
  owner: string;
  /** The Lightning address it names. */
  lightningAddress: string;
  /** Its on-chain address (lower case), null for a Lightning only sale. */
  onchainAddress: string | null;
  /** The relays its link names. */
  relays: readonly string[];
};

/** The proof of the domain of `sale` (see above). Never rejects. */
export async function verifySale(
  { owner, lightningAddress, onchainAddress, relays }: SaleToVerify,
  { dns, relay }: { dns?: DnsOptions; relay?: ReadOptions } = {}
): Promise<SaleProof> {
  // The voucher is looked for alongside the claim.
  const vouched =
    onchainAddress === null
      ? Promise.resolve("found" as const)
      : hasVoucher(owner, onchainAddress, relays, relay);
  const read = await readClaim(owner, relays, relay);
  if (read.status === "unknown" || read.newer) return { status: "unknown" };
  const { claim } = read;
  if (claim === null || claim.domain === null || claim.lightningAddress !== lightningAddress) {
    return { status: "unverified" };
  }
  const [voucher, record] = await Promise.all([vouched, checkDns(claim.domain, owner, dns)]);
  if (voucher === "absent" || record === "absent") return { status: "unverified" };
  if (voucher === "unknown" || record === "unknown") return { status: "unknown" };
  return { status: "verified", domain: claim.domain };
}
