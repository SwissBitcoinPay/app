import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";
import { hexToBytes } from "@noble/hashes/utils.js";
import { createBase58check } from "@scure/base";
import { HDKey } from "@scure/bip32";

import {
  extendedKeyAddress,
  parseAccountPublicKey,
  parseExtendedKey,
  scriptAddress,
  scriptOfPrefix
} from "@/lib/onchain/extended-key";

/*
 * The addresses of a contact's extended public key (src/lib/onchain/extended-key.ts): the
 * receiving chain of its account, in the script of its wallet. IRREVERSIBLE: vectors of the BIPs.
 */

const base58check = createBase58check(sha256);

/** BIP-84's account 0 of its test mnemonic ("abandon … about"). */
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
/** BIP-86's account 0 of the same mnemonic, an xpub. */
const XPUB_86 =
  "xpub6BgBgsespWvERF3LHQu6CnqdvfEvtMcQjYrcRzx53QJjSxarj2afYWcLteoGVky7D3UKDP9QyrLprQ3VCECoY49yfdDEHGCtMMj92pReUsQ";
/** BIP-32's test vector 1: its master key (depth 0), public and private. */
const MASTER_XPUB =
  "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";
const MASTER_XPRV =
  "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";

/** `extended` with the BIP-32 version `version` in place of its own. */
function withVersion(extended: string, version: number): string {
  const payload = base58check.decode(extended);
  const changed = new Uint8Array(payload);
  new DataView(changed.buffer).setUint32(0, version);
  return base58check.encode(changed);
}

describe("an extended public key's addresses", () => {
  it("are BIP-84's for a zpub: native SegWit", () => {
    expect(extendedKeyAddress(ZPUB, "p2wpkh", 0)).toBe(
      "bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu"
    );
    expect(extendedKeyAddress(ZPUB, "p2wpkh", 1)).toBe(
      "bc1qnjg0jd8228aq7egyzacy8cys3knf9xvrerkf9g"
    );
  });

  it("are BIP-86's for an xpub in Taproot", () => {
    expect(extendedKeyAddress(XPUB_86, "p2tr", 0)).toBe(
      "bc1p5cyxnuxmeuwuvkwfem96lqzszd02n6xdcjrs20cac6yqjjwudpxqkedrcr"
    );
    expect(extendedKeyAddress(XPUB_86, "p2tr", 1)).toBe(
      "bc1p4qhjn9zdvkux4e44uhx8tc55attvtyu358kutcqkudyccelu0was9fqzwh"
    );
  });

  it("wrap a key's hash as BIP-49 does (nested SegWit), or pay it directly (legacy)", () => {
    // BIP-49's first receiving key, its script hash and key hash, on the main network.
    const publicKey = hexToBytes(
      "03a1af804ac108a8a51782198c2d034b28bf90c8803f5a53f76276fa69a4eae77f"
    );
    expect(scriptAddress(publicKey, "p2sh-p2wpkh")).toBe(
      base58check.encode(hexToBytes("05336caa13e08b96080a32b5d818d59b4ab3b36742"))
    );
    expect(scriptAddress(publicKey, "p2pkh")).toBe(
      base58check.encode(hexToBytes("0038971f73930f6c141d977ac4fd4a727c854935b3"))
    );
  });

  it("are BIP-44's for an xpub: legacy", () => {
    // BIP-39's seed of the test mnemonic, then BIP-44's account 0 (m/44'/0'/0'), an xpub.
    const seed = pbkdf2(sha512, `${"abandon ".repeat(11)}about`, "mnemonic", {
      c: 2048,
      dkLen: 64
    });
    const xpub = HDKey.fromMasterSeed(seed).derive("m/44'/0'/0'").publicExtendedKey;
    expect(parseExtendedKey(xpub)?.prefix).toBe("xpub");
    expect(extendedKeyAddress(xpub, scriptOfPrefix("xpub"), 0)).toBe(
      "1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA"
    );
  });

  it("are the same key's whatever its prefix says, each prefix's in its own script", () => {
    const asXpub = withVersion(ZPUB, 0x0488b21e);
    expect(extendedKeyAddress(asXpub, "p2wpkh", 0)).toBe(extendedKeyAddress(ZPUB, "p2wpkh", 0));
    expect(parseExtendedKey(asXpub)?.prefix).toBe("xpub");
    expect(parseExtendedKey(withVersion(ZPUB, 0x049d7cb2))?.prefix).toBe("ypub");
    expect(scriptOfPrefix("zpub")).toBe("p2wpkh");
    expect(scriptOfPrefix("ypub")).toBe("p2sh-p2wpkh");
    expect(scriptOfPrefix("xpub")).toBe("p2pkh");
  });

  it("are refused beyond BIP-32's unhardened indices", () => {
    expect(() => extendedKeyAddress(ZPUB, "p2wpkh", -1)).toThrow(RangeError);
    expect(() => extendedKeyAddress(ZPUB, "p2wpkh", 2 ** 31)).toThrow(RangeError);
    expect(() => extendedKeyAddress(ZPUB, "p2wpkh", 1.5)).toThrow(RangeError);
  });
});

describe("an extended key typed", () => {
  it("is read trimmed, an account's", () => {
    expect(parseExtendedKey(`  ${ZPUB}\n`)).toEqual({ key: ZPUB, prefix: "zpub" });
    expect(parseAccountPublicKey(ZPUB)?.prefix).toBe("zpub");
  });

  it("is refused when private, a wallet's master key, a multisig's or another network's", () => {
    expect(parseExtendedKey(MASTER_XPRV)).toBeNull();
    expect(parseAccountPublicKey(MASTER_XPRV)).toBeNull();
    expect(parseExtendedKey(MASTER_XPUB)).toBeNull();
    // Ypub and Zpub (SLIP-132's multisig), tpub and vpub (testnet).
    for (const version of [0x0295b43f, 0x02aa7ed3, 0x043587cf, 0x045f1cf6]) {
      expect(parseExtendedKey(withVersion(ZPUB, version))).toBeNull();
    }
    expect(parseExtendedKey(`${ZPUB.slice(0, -1)}t`)).toBeNull();
    expect(parseExtendedKey("bc1qcr8te4kr609gcawutmrza0j4xv80jy8z306fyu")).toBeNull();
  });
});
