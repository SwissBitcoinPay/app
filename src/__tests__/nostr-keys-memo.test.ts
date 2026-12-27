import { schnorr } from "@noble/curves/secp256k1.js";
import { bytesToHex } from "@noble/hashes/utils.js";

import { nostrKeys, publicKeyOf } from "@/lib/nostr/keys";
import { nostrWork, resetNostrWork } from "@/lib/nostr/work";
import { secureRandomBytes } from "@/lib/random";

const computed = () => {
  const { publicKeys, knownPublicKeys } = nostrWork();
  return { publicKeys, knownPublicKeys };
};

beforeEach(() => resetNostrWork());

describe("the public keys computed", () => {
  it("are known again for the same secret, in another buffer", () => {
    const secret = secureRandomBytes(32);
    const expected = bytesToHex(schnorr.getPublicKey(secret));
    expect(publicKeyOf(secret)).toBe(expected);
    expect(computed()).toEqual({ publicKeys: 1, knownPublicKeys: 0 });
    expect(nostrKeys(secret.slice()).publicKey).toBe(expected);
    expect(computed()).toEqual({ publicKeys: 1, knownPublicKeys: 1 });
  });

  it("are each secret's own", () => {
    const [a, b] = [secureRandomBytes(32), secureRandomBytes(32)];
    expect(publicKeyOf(a)).not.toBe(publicKeyOf(b));
    expect(computed()).toEqual({ publicKeys: 2, knownPublicKeys: 0 });
  });

  it("give nothing for a key wiped since", () => {
    const secret = secureRandomBytes(32);
    publicKeyOf(secret);
    secret.fill(0);
    expect(() => publicKeyOf(secret)).toThrow();
    expect(() => nostrKeys(secret)).toThrow();
  });
});
