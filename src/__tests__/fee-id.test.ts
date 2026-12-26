import { bytesToHex } from "@noble/hashes/utils.js";

import {
  feeTransferId,
  feeTransferOf,
  internalTransferId,
  isInternalTransferId,
  splitSaleTransferId
} from "@/lib/fees/fee-id";
import { encodeWalletSecret } from "@/lib/breez/secret";
import { randomUuid } from "@/lib/random";
import { deriveFeeKey, deriveTeamKeys } from "@/lib/team/keys";

/*
 * The ids of the transfers the app makes by itself (src/lib/fees/fee-id.ts): the same on every
 * device, recognised from the id alone. The vectors are frozen: another id would pay a day twice.
 */

/** BIP-39 test mnemonic (all-zero entropy), never a real wallet's. */
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const key = deriveFeeKey(deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC })));
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const OTHER_WALLET = "02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9";
const NONCE = new Uint8Array([1, 2, 3, 4, 5, 6]);

const sent = (id: string) => ({ id, direction: "send", network: "spark" }) as const;

describe("the ids of the app's own transfers", () => {
  it("are frozen: the key and the four vectors", () => {
    expect(bytesToHex(key)).toBe(
      "4ccc64ba0409ffef4874c9bbf35d54694cc999fed72f3846779cadbbc226ef8f"
    );
    expect(feeTransferId(key, WALLET, 0, 0)).toBe("00000000-0000-42e6-9c3c-ad2e41d48a0d");
    expect(feeTransferId(key, WALLET, 31, 2)).toBe("0000001f-0002-49ba-a952-01d7438f8ae5");
    expect(internalTransferId(key, NONCE)).toBe("01020304-0506-466e-a251-9460cf3ba745");
    expect(splitSaleTransferId(key, WALLET, 1_798_800_000, 0)).toBe(
      "427b8a12-c359-43e4-a4c5-0790fb60b681"
    );
  });

  it("name a day's fees: one id per wallet, day and number, whatever the wallet id's case", () => {
    const id = feeTransferId(key, WALLET, 31, 2);
    expect(feeTransferId(key, WALLET.toUpperCase(), 31, 2)).toBe(id);
    const others = [
      feeTransferId(key, WALLET, 31, 1),
      feeTransferId(key, WALLET, 30, 2),
      feeTransferId(key, OTHER_WALLET, 31, 2)
    ];
    expect(new Set([id, ...others]).size).toBe(4);
    expect(feeTransferOf(key, WALLET, sent(id))).toEqual({ day: 31, seq: 2 });
    expect(feeTransferOf(key, WALLET, sent(id.toUpperCase()))).toEqual({ day: 31, seq: 2 });
    // Another wallet's, a transfer received, or no Spark transfer.
    expect(feeTransferOf(key, OTHER_WALLET, sent(id))).toBeNull();
    expect(feeTransferOf(key, WALLET, { ...sent(id), direction: "receive" })).toBeNull();
    expect(feeTransferOf(key, WALLET, { ...sent(id), network: "lightning" })).toBeNull();
    for (const [day, seq] of [
      [-1, 0],
      [36_501, 0],
      [0.5, 0],
      [0, -1],
      [0, 65_536]
    ] as const) {
      expect(() => feeTransferId(key, WALLET, day, seq)).toThrow(RangeError);
    }
  });

  it("tell a transfer between the account's own wallets, a new one each time", () => {
    const id = internalTransferId(key);
    expect(internalTransferId(key)).not.toBe(id);
    expect(isInternalTransferId(key, id)).toBe(true);
    expect(isInternalTransferId(key, id.toUpperCase())).toBe(true);
    expect(isInternalTransferId(new Uint8Array(32).fill(7), id)).toBe(false);
    expect(isInternalTransferId(key, feeTransferId(key, WALLET, 1, 0))).toBe(false);
    expect(() => internalTransferId(key, new Uint8Array(5))).toThrow(RangeError);
  });

  it("give one id to a sale's payment on every device, another once it failed", () => {
    const id = splitSaleTransferId(key, WALLET, 1_798_800_000, 0);
    expect(splitSaleTransferId(key, WALLET.toUpperCase(), 1_798_800_000, 0)).toBe(id);
    expect(splitSaleTransferId(key, WALLET, 1_798_800_000, 1)).not.toBe(id);
    expect(splitSaleTransferId(key, WALLET, 1_798_800_001, 0)).not.toBe(id);
    expect(splitSaleTransferId(key, OTHER_WALLET, 1_798_800_000, 0)).not.toBe(id);
  });

  it("are never a random id, nor anything else", () => {
    for (let i = 0; i < 50; i += 1) {
      const id = randomUuid();
      expect(feeTransferOf(key, WALLET, sent(id))).toBeNull();
      expect(isInternalTransferId(key, id)).toBe(false);
    }
    for (const id of ["", "p-1", "ab".repeat(32), "00000000-0000-1000-8000-000000000000"]) {
      expect(feeTransferOf(key, WALLET, sent(id))).toBeNull();
      expect(isInternalTransferId(key, id)).toBe(false);
    }
  });
});
