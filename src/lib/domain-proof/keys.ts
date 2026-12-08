import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { deriveKey } from "@/lib/nostr/keys";
import { tweakOfHash, tweakedPublicKey, tweakedSecretKey } from "@/lib/payment-link/owner-key";

/*
 * The keys of the proof of a domain. Everything derives from the business's link owner key P
 * (deriveLinkOwner, src/lib/team/keys.ts): every payment link carries its public half (`owner`),
 * only the owner holds its secret. So a payer's page that holds a link derives what it needs from
 * the link alone, and the proof covers every sale of the business, an employee's and an
 * assistant's included, with nothing to change on their side.
 *
 * - The DNS record holds a fingerprint of P (dnsFingerprint): the relays never see P, they cannot
 *   tie an author of theirs to a domain.
 * - The claim ("this account is the domain's, its Lightning address is this one") and the vouchers
 *   ("this on-chain address is the business's") are signed by Q = P + t·G, t = SHA-256(prefix, P)
 *   (owner-key.ts, a prefix of its own): anyone with P checks them, only the owner signs them.
 * - Their addresses (`d` tags) and encryption keys derive from P (HKDF, `deriveKey`): a relay,
 *   which knows Q only, reads none of them. A voucher's derive from its address too, so that a
 *   payer opens the voucher of its own sale's address only.
 *
 * IRREVERSIBLE: the prefixes, the salt and the `info` strings (vectors in domain-proof.test.ts).
 * Every DNS record created and every record published derives from them.
 */

const DNS_PREFIX = utf8ToBytes("sattle.me/domain-proof/dns/v1");
const AUTHOR_PREFIX = utf8ToBytes("sattle.me/domain-proof/author/v1");
const SALT = "sattle.me/domain-proof";
const HEX_32 = /^[0-9a-f]{64}$/;

/** The name of the TXT record of the proof of `domain`. */
export const DNS_RECORD_PREFIX = "_sattleme.";
/** What the value of the TXT record starts with, its fingerprint after it. */
export const DNS_VALUE_PREFIX = "sattleme-domain-verification=";

function ownerBytes(owner: string): Uint8Array {
  if (!HEX_32.test(owner)) throw new Error("Invalid owner key");
  return hexToBytes(owner);
}

function authorTweak(owner: string): bigint {
  return tweakOfHash(sha256(concatBytes(AUTHOR_PREFIX, ownerBytes(owner))));
}

/** The author of the claim and vouchers of the owner key `owner` (x-only, hex): Q, hex. */
export function domainProofAuthor(owner: string): string {
  return tweakedPublicKey(owner, authorTweak);
}

/** The secret of domainProofAuthor, from the link owner key's secret: the owner's only. */
export function domainProofAuthorSecret(ownerSecret: Uint8Array): Uint8Array {
  return tweakedSecretKey(ownerSecret, authorTweak);
}

/** The fingerprint of `owner` the DNS record holds: hex SHA-256 of a prefix and P. */
export function dnsFingerprint(owner: string): string {
  return bytesToHex(sha256(concatBytes(DNS_PREFIX, ownerBytes(owner))));
}

/** The TXT record the owner of `owner` creates to prove `domain` (a domain of domain.ts). */
export function dnsRecordOf(domain: string, owner: string): { name: string; value: string } {
  return {
    name: `${DNS_RECORD_PREFIX}${domain}`,
    value: `${DNS_VALUE_PREFIX}${dnsFingerprint(owner)}`
  };
}

/** The `d` tag of the claim of `owner`. */
export function claimAddress(owner: string): string {
  return bytesToHex(deriveKey(ownerBytes(owner), SALT, "claim/address/v1"));
}

/** The encryption key of the claim of `owner` (NIP-44 conversation key). */
export function claimEncryptionKey(owner: string): Uint8Array {
  return deriveKey(ownerBytes(owner), SALT, "claim/encryption-key/v1");
}

/** The `d` tag of the voucher of the on-chain address `address` (lower case) of `owner`. */
export function voucherAddress(owner: string, address: string): string {
  return bytesToHex(deriveKey(ownerBytes(owner), SALT, `voucher/address/v1/${address}`));
}

/** The encryption key of the voucher of `address` (lower case) of `owner`. */
export function voucherEncryptionKey(owner: string, address: string): Uint8Array {
  return deriveKey(ownerBytes(owner), SALT, `voucher/encryption-key/v1/${address}`);
}
