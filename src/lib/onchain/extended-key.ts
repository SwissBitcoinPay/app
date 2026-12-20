import { HDKey } from "@scure/bip32";
import { NETWORK, p2pkh, p2sh, p2tr, p2wpkh } from "@scure/btc-signer";

/*
 * A wallet's extended public key (an xpub, ypub or zpub of the main network), as a contact of
 * "Send" may name its recipient (src/lib/contacts/record.ts): each sending pays the address at the
 * next index of its receiving chain (`0/index`, not hardened), in the script its wallet uses.
 *
 * IRREVERSIBLE: the derivation (the receiving chain, each script's address). A contact's index
 * counts the addresses paid along it: another derivation would pay where the recipient's wallet
 * does not look. Vectors of BIP-84, BIP-49, BIP-44 and BIP-86 in extended-key.test.ts.
 */

/** The prefix of an extended public key, which tells the script of its wallet (SLIP-132). */
export type ExtendedKeyPrefix = "xpub" | "ypub" | "zpub";

/**
 * The scripts of the addresses a key gives: native SegWit (bc1q…, BIP-84), nested SegWit (3…,
 * BIP-49), legacy (1…, BIP-44), Taproot without scripts (bc1p…, BIP-86).
 */
export const ADDRESS_SCRIPTS = ["p2wpkh", "p2sh-p2wpkh", "p2pkh", "p2tr"] as const;
export type AddressScript = (typeof ADDRESS_SCRIPTS)[number];

/**
 * The BIP-32 versions of a mainnet public key: xpub, and SLIP-132's ypub and zpub. Never Ypub nor
 * Zpub (a multisig's: one key of several does not tell its addresses), nor another network's.
 */
const PUBLIC_KEY_VERSIONS: readonly [ExtendedKeyPrefix, number][] = [
  ["xpub", 0x0488b21e],
  ["ypub", 0x049d7cb2],
  ["zpub", 0x04b24746]
];

/**
 * The public key `extended` names (an xpub, ypub or zpub), in BIP-32's own versions, with its
 * prefix; null for anything else (a private key included).
 */
export function parseAccountPublicKey(
  extended: string
): { key: HDKey; prefix: ExtendedKeyPrefix } | null {
  for (const [prefix, version] of PUBLIC_KEY_VERSIONS) {
    let key: HDKey;
    try {
      key = HDKey.fromExtendedKey(extended, { public: version, private: 0 });
    } catch {
      continue;
    }
    if (key.privateKey !== null || key.publicKey === null || key.chainCode === null) return null;
    return {
      key: new HDKey({
        depth: key.depth,
        index: key.index,
        parentFingerprint: key.parentFingerprint,
        chainCode: key.chainCode,
        publicKey: key.publicKey
      }),
      prefix
    };
  }
  return null;
}

/**
 * A contact's extended public key: `extended` trimmed, of depth 1 at least (a wallet's master key
 * is no account's; any account depth is taken, as Electrum exports its keys); null otherwise.
 */
export function parseExtendedKey(
  extended: string
): { key: string; prefix: ExtendedKeyPrefix } | null {
  const text = extended.trim();
  const parsed = parseAccountPublicKey(text);
  if (!parsed || parsed.key.depth < 1) return null;
  return { key: text, prefix: parsed.prefix };
}

/**
 * The script of a new contact's key, its prefix's: legacy for an xpub (BIP-44), nested SegWit for
 * a ypub, native SegWit for a zpub. A contact's record may name another one for an xpub
 * (parseContactTarget).
 */
export function scriptOfPrefix(prefix: ExtendedKeyPrefix): AddressScript {
  return prefix === "zpub" ? "p2wpkh" : prefix === "ypub" ? "p2sh-p2wpkh" : "p2pkh";
}

/** The address of `publicKey` (compressed, 33 bytes) in `script`; bech32 in lowercase. */
export function scriptAddress(publicKey: Uint8Array, script: AddressScript): string {
  const payment =
    script === "p2wpkh"
      ? p2wpkh(publicKey, NETWORK)
      : script === "p2sh-p2wpkh"
        ? p2sh(p2wpkh(publicKey, NETWORK), NETWORK)
        : script === "p2pkh"
          ? p2pkh(publicKey, NETWORK)
          : // BIP-86: the x-only key, tweaked without a script tree.
            p2tr(publicKey.subarray(1), undefined, NETWORK);
  if (!payment.address) throw new Error("No address");
  return payment.address;
}

/**
 * The address at `index` of the receiving chain of `extended` (parseExtendedKey's), in `script`.
 * Throws for a key out of shape or an index out of BIP-32's unhardened range.
 */
export function extendedKeyAddress(extended: string, script: AddressScript, index: number): string {
  if (!Number.isSafeInteger(index) || index < 0 || index >= 2 ** 31) {
    throw new RangeError("An index out of range");
  }
  const parsed = parseAccountPublicKey(extended);
  if (!parsed) throw new Error("Not an extended public key");
  const { publicKey } = parsed.key.deriveChild(0).deriveChild(index);
  if (!publicKey) throw new Error("No public key");
  return scriptAddress(publicKey, script);
}
