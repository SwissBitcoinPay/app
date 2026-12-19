import { closeAccount } from "@/features/account/session";
import { addContact, readContacts } from "@/features/contacts/contacts";
import {
  findFirstUnusedIndex,
  KeyScanTooLongError,
  resetKeyScans,
  type KeyScanProgress
} from "@/features/contacts/extended-key-scan";
import {
  catchUp,
  followKeyPayment,
  notePaying,
  resetExtendedKeySends
} from "@/features/contacts/extended-key-send";
import { connectWallet, disconnectWallet } from "@/lib/breez/wallet";
import { extendedKeyAddress } from "@/lib/onchain/extended-key";

import { openMerchantAccount, testSeed } from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import type * as MempoolFake from "../../jest/mempool";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * A contact's extended public key: its first address never paid, looked for on the explorer when
 * the contact is saved (extended-key-scan.ts), then the address of each payment, from the wallet's
 * own history, its index counted once the payment's transaction left (extended-key-send.ts).
 */

jest.mock("@/config/contacts", () => ({
  ...jest.requireActual("@/config/contacts"),
  // A short limit, so that a key used beyond it is quick to make.
  CONTACT_MAX_SCAN_ADDRESSES: 40
}));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { breezNetwork: "mainnet" } } }
}));

const mempool = jest.requireMock<typeof MempoolFake>("@/lib/onchain/esplora");
const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const apiKey = process.env.EXPO_PUBLIC_BREEZ_API_KEY;

/** BIP-84's account 0 of the test mnemonic ("abandon … about"). */
const ZPUB =
  "zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs";
const addressAt = (index: number) => extendedKeyAddress(ZPUB, "p2wpkh", index);

beforeEach(() => {
  mempool.resetMempool();
  resetKeyScans();
  resetExtendedKeySends();
});

describe("the first address never paid", () => {
  it("is the one after the last used, once 20 unused follow it", async () => {
    for (const index of [0, 1, 2, 5]) mempool.pay(addressAt(index), 10_000n);
    mempool.mine();
    const progress: KeyScanProgress[] = [];
    await expect(
      findFirstUnusedIndex(ZPUB, "p2wpkh", { onProgress: (step) => progress.push(step) })
    ).resolves.toBe(6);
    // Read in batches of 4: up to the gap's end (index 25), and no further batch.
    expect(progress.at(-1)).toEqual({ read: 28, pause: null });
  });

  it("is 0 for a key never paid", async () => {
    await expect(findFirstUnusedIndex(ZPUB, "p2wpkh", {})).resolves.toBe(0);
  });

  it("waits for the explorer's pause and goes on, telling it", async () => {
    jest.useFakeTimers();
    try {
      mempool.chain.addressRefusals.push(null, null);
      const progress: KeyScanProgress[] = [];
      const look = findFirstUnusedIndex(ZPUB, "p2wpkh", {
        onProgress: (step) => progress.push(step)
      });
      await jest.advanceTimersByTimeAsync(1_000);
      const pause = progress.find((step) => step.pause !== null)?.pause;
      expect(pause?.until).toBe(pause!.since + 5_000);
      await jest.advanceTimersByTimeAsync(120_000);
      await expect(look).resolves.toBe(0);
      expect(progress.at(-1)?.pause).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("stops without network, and is taken up where it stopped", async () => {
    mempool.pay(addressAt(3), 10_000n);
    mempool.chain.down.add("https://mempool.space/api");
    const failed = findFirstUnusedIndex(ZPUB, "p2wpkh", {});
    await expect(failed).rejects.toBeDefined();
    mempool.chain.down.clear();
    mempool.chain.calls.length = 0;
    await expect(findFirstUnusedIndex(ZPUB, "p2wpkh", {})).resolves.toBe(4);
  }, 30_000);

  it("is never told beyond the look's limit", async () => {
    // Each used address within the gap of the one before: the look would go past 40.
    for (const index of [0, 15, 30]) mempool.pay(addressAt(index), 10_000n);
    await expect(findFirstUnusedIndex(ZPUB, "p2wpkh", {})).rejects.toBeInstanceOf(
      KeyScanTooLongError
    );
  });

  it("reads no address once the look is left", async () => {
    const abort = new AbortController();
    abort.abort();
    await expect(findFirstUnusedIndex(ZPUB, "p2wpkh", { signal: abort.signal })).rejects.toThrow();
    expect(mempool.chain.calls).toEqual([]);
  });
});

describe("the address of each payment", () => {
  const target = {
    kind: "extendedKey" as const,
    key: ZPUB,
    script: "p2wpkh" as const,
    nextIndex: 3,
    indexedAt: Math.floor(Date.now() / 1000) - 60
  };

  /** A withdrawal of the wallet to `address`, as the SDK lists it. */
  function withdrawal(id: string, address: string, status = sdk.PaymentStatus.Completed) {
    return {
      id,
      paymentType: sdk.PaymentType.Send,
      status,
      amount: BigInt(20_000),
      fees: BigInt(900),
      timestamp: BigInt(Math.floor(Date.now() / 1000)),
      method: sdk.PaymentMethod.Withdraw,
      details: {
        tag: sdk.PaymentDetails_Tags.Withdraw,
        inner: { txId: "ab".repeat(32), vout: 0, destinationAddress: address }
      }
    };
  }

  beforeEach(async () => {
    process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
    relays.resetRelays();
    await openMerchantAccount();
    await connectWallet(testSeed());
  });

  afterEach(async () => {
    await disconnectWallet();
    closeAccount();
    if (apiKey === undefined) delete process.env.EXPO_PUBLIC_BREEZ_API_KEY;
    else process.env.EXPO_PUBLIC_BREEZ_API_KEY = apiKey;
  });

  it("skips those the wallet paid since the count, a failed payment's excepted", async () => {
    sdk.fakeWallet.payments = [
      withdrawal("w1", addressAt(3)),
      withdrawal("w2", addressAt(4)),
      withdrawal("w3", addressAt(5), sdk.PaymentStatus.Failed)
    ];
    await expect(catchUp(target)).resolves.toEqual({ index: 5, address: addressAt(5) });
  });

  it("never offers twice an address being paid, and gives back a failed one", async () => {
    sdk.fakeWallet.payments = [];
    const first = await catchUp(target);
    expect(first.index).toBe(3);
    notePaying(first);
    await expect(catchUp(target)).resolves.toMatchObject({ index: 4 });
    followKeyPayment("0f".repeat(16), first, null);
    await expect(catchUp(target)).resolves.toEqual(first);
  });

  it("counts an address once its payment's transaction left", async () => {
    const contact = await addContact(
      { label: "Savings", icon: "piggy-bank", color: "fir", target },
      0
    );
    sdk.fakeWallet.payments = [withdrawal("w1", addressAt(3))];
    followKeyPayment(contact.id, { index: 3, address: addressAt(3) }, "w1");
    await new Promise((resolve) => setTimeout(resolve, 100));
    const [read] = (await readContacts()).contacts;
    expect(read.target).toMatchObject({ kind: "extendedKey", nextIndex: 4 });
  });
});
