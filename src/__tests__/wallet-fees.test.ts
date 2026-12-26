import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountTeamKeys } from "@/features/account/session";
import * as available from "@/features/fees/available";
import type { WalletFees } from "@/features/fees/ledger-read";
import { readWalletPayments } from "@/features/wallet/payments-history";
import { recordWalletSends } from "@/features/wallet/wallet-sends";
import { encodeWalletSecret } from "@/lib/breez/secret";
import type { WalletPayment } from "@/lib/breez/types";
import type { PaymentFee } from "@/lib/fees/fee-of";
import { publishToRelays } from "@/lib/nostr/pool";
import { NewerRecordError, sealRecord } from "@/lib/nostr/record";
import { deriveTeamKeys, deriveWalletSendKeys } from "@/lib/team/keys";
import {
  parseWalletFee,
  WALLET_FEE_RECORDS,
  walletFeeAddress,
  walletFeeEvent,
  walletFeesOf
} from "@/lib/wallet-fees/record";
import { walletRecordsOf } from "@/lib/wallet-sends/record";

import { openMerchantAccount } from "../../jest/account";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * sattle.me's fee on each payment received, published by the owner's app for the assistants' export
 * (src/lib/wallet-fees/record.ts), in the rounds of the sendings (wallet-sends.test.ts). What is
 * decided of it, from a wallet: fee-collect.test.ts.
 */

jest.mock("../features/wallet/payments-history", () => ({
  ...jest.requireActual("../features/wallet/payments-history"),
  readWalletPayments: jest.fn()
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

/** BIP-39 test mnemonic (all-zero entropy), never a real wallet's. */
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const team = deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC }));
const keys = deriveWalletSendKeys(team);
const AT = 1_799_492_400;

const received: WalletPayment = {
  id: "019a1b2c",
  direction: "receive",
  status: "completed",
  amountSats: 42_500n,
  feeSats: 0n,
  timestamp: AT,
  network: "lightning",
  paymentHash: "f6".repeat(32)
};
const fee = (patch: Partial<PaymentFee> = {}): PaymentFee => ({
  keptSats: 297n,
  releasedSats: 0n,
  releasedAt: null,
  keptPercent: 70,
  ...patch
});
const recordsOf = (of: typeof keys, events: readonly unknown[]) => [
  ...walletRecordsOf(WALLET_FEE_RECORDS, of, events).records.values()
];

it("is made of what is decided: the share kept, 0 included, then the one released", () => {
  const kept = {
    payment: "019a1b2c",
    at: AT,
    part: "kept",
    feeSats: 297n,
    reference: "f6".repeat(32)
  };
  expect(walletFeesOf(received, fee())).toEqual([kept]);
  expect(walletFeesOf(received, fee({ keptSats: 0n }))).toEqual([{ ...kept, feeSats: 0n }]);
  // Its share to convert not told apart yet: the kept one is decided all the same.
  expect(walletFeesOf(received, fee({ releasedSats: "unknown" }))).toEqual([kept]);
  expect(walletFeesOf(received, fee({ releasedSats: 128n, releasedAt: AT + 60 }))).toEqual([
    kept,
    { ...kept, part: "released", feeSats: 128n }
  ]);
  expect(walletFeesOf(received, "unknown")).toEqual([]);
  expect(walletFeesOf(received, null)).toEqual([]);
  // Without a hash, its transaction; without either, the wallet's id.
  const deposit = { ...received, paymentHash: undefined, txId: "07".repeat(32) };
  expect(walletFeesOf(deposit, fee())[0]?.reference).toBe("07".repeat(32));
  expect(walletFeesOf({ ...deposit, txId: undefined }, fee())[0]?.reference).toBe("019a1b2c");
});

it("is at an address of its part and its payment: never change it", () => {
  const addressKey = hkdf(
    sha256,
    team.root,
    utf8ToBytes("sattle.me/team"),
    utf8ToBytes("wallet-sends/address-key/v1"),
    32
  );
  for (const part of ["kept", "released"] as const) {
    expect(walletFeeAddress(keys, { part, payment: "019a1b2c" })).toBe(
      bytesToHex(hmac(sha256, addressKey, utf8ToBytes(`wallet-fee/${part}/019a1b2c`)))
    );
  }
});

it("reads back as written, dated by its payment, by the sendings' keys alone", () => {
  const [kept, released] = walletFeesOf(received, fee({ releasedSats: 128n, releasedAt: AT }));
  const events = [walletFeeEvent(keys, kept!), walletFeeEvent(keys, released!)];
  expect(events[0]!.created_at).toBe(AT);
  expect(events[0]!.pubkey).toBe(keys.nostr.publicKey);
  expect(events[0]!.content).not.toContain("019a1b2c");
  expect(recordsOf(keys, events)).toEqual([kept, released]);
  // At the other part's address: refused.
  const moved = sealRecord({
    type: "wallet-fee",
    value: { version: 1, ...kept, feeSats: "297" },
    signer: keys.nostr.secretKey,
    encryptionKey: keys.encryptionKey,
    address: walletFeeAddress(keys, released!),
    createdAt: AT
  });
  expect(recordsOf(keys, [moved])).toEqual([]);
});

it("refuses what the app never writes, and tells a newer format", () => {
  const valid = {
    version: 1,
    payment: "p",
    at: 1,
    part: "kept",
    feeSats: "0",
    reference: "p"
  };
  expect(parseWalletFee(valid)).toEqual({
    payment: "p",
    at: 1,
    part: "kept",
    feeSats: 0n,
    reference: "p"
  });
  for (const wrong of [
    { feeSats: "-1" },
    { feeSats: 1 },
    { feeSats: "1.5" },
    { part: "other" },
    { payment: "" },
    { at: -1 },
    { reference: null }
  ]) {
    expect(parseWalletFee({ ...valid, ...wrong })).toBeNull();
  }
  expect(() => parseWalletFee({ ...valid, version: 2 })).toThrow(NewerRecordError);
});

describe("published", () => {
  beforeEach(async () => {
    closeAccount();
    relays.resetRelays();
    jest.mocked(readWalletPayments).mockReset().mockResolvedValue([]);
    await openMerchantAccount();
  });
  afterEach(() => {
    closeAccount();
    jest.restoreAllMocks();
  });

  it("never over a record a newer app wrote, the rest all the same", async () => {
    const account = deriveWalletSendKeys(getAccountTeamKeys()!);
    const newer = sealRecord({
      type: "wallet-fee",
      value: { version: 2, payment: received.id },
      signer: account.nostr.secretKey,
      encryptionKey: account.encryptionKey,
      address: walletFeeAddress(account, { part: "kept", payment: received.id }),
      createdAt: AT
    });
    await publishToRelays(newer, {
      relays: DEFAULT_RELAYS,
      channel: "account",
      timeoutMs: 1000,
      authKey: account.nostr.secretKey
    });
    // The first round reads the wallet's history itself: empty here.
    await recordWalletSends([]);
    jest.spyOn(available, "readAccountFees").mockResolvedValue({
      feeOf: () => fee({ releasedSats: 128n, releasedAt: AT })
    } as unknown as WalletFees);
    await expect(recordWalletSends([received])).resolves.toBe("done");
    const stored = relays.stored.get(DEFAULT_RELAYS[0]!) ?? [];
    expect(stored).toContainEqual(newer);
    expect(recordsOf(account, stored)).toEqual([
      expect.objectContaining({ part: "released", feeSats: 128n })
    ]);
  });
});
