import * as SecureStore from "expo-secure-store";

import { taprootAddress } from "../../jest/bitcoin";
import type * as MempoolFake from "../../jest/mempool";
import { MEMPOOL_API_URL } from "../config/onchain";
import {
  receiveOnchainOf,
  refreshReceiveOnchain
} from "../features/wallet/receive/onchain-receive";
import {
  RECEIVE_ONCHAIN_KEY,
  parseReceiveOnchain,
  serializeReceiveOnchain
} from "../features/wallet/receive/onchain-receive-format";
import { newDepositAddress } from "../lib/breez/wallet";
import { loadOnchainPool, saveOnchainPool } from "../lib/terminal/profile";

jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(async () => undefined),
  getWalletConnectionId: jest.fn(() => null),
  getWalletId: jest.fn(async () => WALLET),
  getWalletLightningAddress: jest.fn(async () => "sattleme02c6047f94@breez.tips"),
  newDepositAddress: jest.fn(),
  disconnectWallet: jest.fn(async () => undefined),
  subscribeWallet: jest.fn(() => () => undefined)
}));
const mockNetwork = jest.fn(() => "mainnet");
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => mockNetwork()
}));

const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");

// Before the mocks above use it: jest.mock factories are hoisted, the constants they read are not.
const WALLET = "02c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5";
const OTHER_WALLET = "02f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9";

/** taprootAddress(from), …, taprootAddress(to). */
const fills = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => taprootAddress(from + i));

/** The record as stored. */
const stored = async () =>
  parseReceiveOnchain(await SecureStore.getItemAsync(RECEIVE_ONCHAIN_KEY), "mainnet");

const pool = async () => (await loadOnchainPool("mainnet"))?.addresses;

/** The explorer's reads of `address`. */
const readsOf = (address: string) =>
  mempool.chain.calls.filter(({ path }) => path === `/address/${address}/txs`).length;

// The point of sale's pool keeps the explorer's answers by address (onchain-pool.ts): each test
// takes addresses no other one checked.
describe('"Receive"\'s bitcoin address', () => {
  beforeEach(() => {
    mockNetwork.mockReturnValue("mainnet");
    jest.mocked(newDepositAddress).mockReset();
    jest.mocked(newDepositAddress).mockRejectedValue(new Error("The wallet is not connected"));
    // Failures are part of these tests: their warnings are expected.
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  it("takes its address out of the point of sale's pool at the first arrival, then keeps it while nothing pays it", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(1, 3) });

    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({
      address: taprootAddress(1),
      busy: false,
      failed: false
    });
    // Out of the pool: no sale, invoice nor lot ever gets it.
    expect(await pool()).toEqual(fills(2, 3));
    expect(await stored()).toEqual({
      kind: "record",
      record: { version: 1, walletId: WALLET, address: taprootAddress(1), receipts: [] }
    });
    expect(SecureStore.setItemAsync).toHaveBeenLastCalledWith(
      RECEIVE_ONCHAIN_KEY,
      expect.any(String),
      { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
    );

    // The next arrival reads the explorer again: nothing paid it, the same address.
    const reads = readsOf(taprootAddress(1));
    await refreshReceiveOnchain(WALLET);
    expect(readsOf(taprootAddress(1))).toBe(reads + 1);
    expect(receiveOnchainOf(WALLET).address).toBe(taprootAddress(1));
    expect(await pool()).toEqual(fills(2, 3));
    // "On-chain" shown just after: not asked again.
    await refreshReceiveOnchain(WALLET, { recheck: false });
    expect(readsOf(taprootAddress(1))).toBe(reads + 1);
  });

  it("records a payment to it, then shows the next address, never that one again", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(4, 6) });
    await refreshReceiveOnchain(WALLET);
    const txid = mempool.pay(taprootAddress(4), 50_000n);

    await refreshReceiveOnchain(WALLET);
    const view = receiveOnchainOf(WALLET);
    expect(view.address).toBe(taprootAddress(5));
    expect(view.failed).toBe(false);
    expect([...view.receipts]).toEqual([[txid, { sats: 50_000n, seenAt: expect.any(Number) }]]);
    expect(await pool()).toEqual(fills(6, 6));
    const record = await stored();
    expect(record).toMatchObject({
      kind: "record",
      record: {
        address: taprootAddress(5),
        receipts: [{ txid, address: taprootAddress(4), sats: 50_000n, confirmed: false }]
      }
    });
    const { seenAt } = view.receipts.get(txid)!;

    // Confirmed at the next arrival: recorded so, its date kept, then never read again.
    mempool.mine();
    await refreshReceiveOnchain(WALLET);
    expect(await stored()).toMatchObject({
      record: { receipts: [{ txid, seenAt, confirmed: true }] }
    });
    const reads = readsOf(taprootAddress(4));
    await refreshReceiveOnchain(WALLET);
    expect(readsOf(taprootAddress(4))).toBe(reads);
    expect(receiveOnchainOf(WALLET).address).toBe(taprootAddress(5));
  });

  it("follows a payment replaced before its confirmation", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(7, 9) });
    await refreshReceiveOnchain(WALLET);
    const first = mempool.pay(taprootAddress(7), 20_000n);
    await refreshReceiveOnchain(WALLET);
    expect([...receiveOnchainOf(WALLET).receipts.keys()]).toEqual([first]);

    // Replaced (RBF), paying a little less: the replacement only, never both.
    const second = mempool.replace(first, { sats: 19_000n });
    await refreshReceiveOnchain(WALLET);
    expect([...receiveOnchainOf(WALLET).receipts]).toEqual([
      [second, { sats: 19_000n, seenAt: expect.any(Number) }]
    ]);
    // The address shown stays the next one.
    expect(receiveOnchainOf(WALLET).address).toBe(taprootAddress(8));
  });

  it("shares a read running, and reads once more after it for a payment just seen", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(18, 19) });
    await refreshReceiveOnchain(WALLET);
    const reads = readsOf(taprootAddress(18));

    const running = refreshReceiveOnchain(WALLET);
    const shared = refreshReceiveOnchain(WALLET);
    // A payment seen meanwhile (the panel's watch): the read running may predate it.
    const again = refreshReceiveOnchain(WALLET, { again: true });
    await Promise.all([running, shared, again]);
    expect(readsOf(taprootAddress(18))).toBe(reads + 2);
  });

  it("keeps its address when the explorer cannot tell, recording nothing", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(10, 11) });
    await refreshReceiveOnchain(WALLET);
    mempool.pay(taprootAddress(10), 5_000n);
    mempool.chain.down.add(MEMPOOL_API_URL);

    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({
      address: taprootAddress(10),
      failed: false,
      busy: false
    });
    expect(receiveOnchainOf(WALLET).receipts.size).toBe(0);
    expect(await pool()).toEqual(fills(11, 11));

    // Back: the payment is recorded, the next address shown.
    mempool.chain.down.clear();
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET).address).toBe(taprootAddress(11));
    expect(receiveOnchainOf(WALLET).receipts.size).toBe(1);
  });

  it("takes a new address of the connected wallet when the pool is empty, else says it failed", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: [] });
    // The wallet not connected either: none.
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({ address: null, failed: true, busy: false });
    // Nothing to keep.
    expect((await stored()).kind).toBe("none");

    // Connected (the wallet screen holds it): a new address, out of the pool.
    jest.mocked(newDepositAddress).mockResolvedValueOnce(taprootAddress(12));
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({
      address: taprootAddress(12),
      failed: false
    });
    expect(newDepositAddress).toHaveBeenLastCalledWith(WALLET);
    expect(await stored()).toMatchObject({ record: { address: taprootAddress(12) } });
  });

  it("never takes an address of the wallet that something paid already", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: [] });
    mempool.pay(taprootAddress(13), 1_000n);
    jest.mocked(newDepositAddress).mockResolvedValueOnce(taprootAddress(13));

    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({ address: null, failed: true });
  });

  it("never shows an address it could not save", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(14, 15) });
    const write = jest.mocked(SecureStore.setItemAsync);
    const fake = write.getMockImplementation()!;
    write.mockImplementation(async (key, value, options) => {
      if (key === RECEIVE_ONCHAIN_KEY) throw new Error("Keychain locked");
      return fake(key, value, options);
    });
    try {
      await refreshReceiveOnchain(WALLET);
    } finally {
      write.mockImplementation(fake);
    }
    expect(receiveOnchainOf(WALLET)).toMatchObject({ address: null, failed: true, busy: false });
  });

  it("replaces another wallet's record, and leaves a newer app's alone", async () => {
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: fills(16, 17) });
    await SecureStore.setItemAsync(
      RECEIVE_ONCHAIN_KEY,
      serializeReceiveOnchain({
        version: 1,
        walletId: OTHER_WALLET,
        address: taprootAddress(40),
        receipts: []
      })
    );
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET).address).toBe(taprootAddress(16));
    expect(receiveOnchainOf(OTHER_WALLET).address).toBeNull();
    expect(await stored()).toMatchObject({ record: { walletId: WALLET } });

    const newer = JSON.stringify({ version: 2, walletId: WALLET, addresses: [] });
    await SecureStore.setItemAsync(RECEIVE_ONCHAIN_KEY, newer);
    jest.mocked(SecureStore.setItemAsync).mockClear();
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({ address: null, failed: true });
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(await pool()).toEqual(fills(17, 17));
  });

  it("takes nothing on a network without an explorer", async () => {
    mockNetwork.mockReturnValue("regtest");
    await saveOnchainPool({ version: 1, walletId: WALLET, addresses: [] });
    await refreshReceiveOnchain(WALLET);
    expect(receiveOnchainOf(WALLET)).toMatchObject({ address: null, failed: false, busy: false });
    expect(await SecureStore.getItemAsync(RECEIVE_ONCHAIN_KEY)).toBeNull();
  });

  it("refuses a stored record it cannot trust", () => {
    const record = {
      version: 1,
      walletId: WALLET,
      address: taprootAddress(1),
      receipts: [
        {
          txid: "ab".repeat(32),
          address: taprootAddress(2),
          sats: "1000",
          seenAt: 1790000000,
          confirmed: false
        }
      ]
    };
    const parse = (value: unknown) => parseReceiveOnchain(JSON.stringify(value), "mainnet").kind;
    expect(parse(record)).toBe("record");
    expect(parseReceiveOnchain("{damaged", "mainnet").kind).toBe("none");
    expect(parse({ ...record, address: "bc1qnotataprootaddress" })).toBe("none");
    expect(parse({ ...record, walletId: "02" })).toBe("none");
    expect(parse({ ...record, address: taprootAddress(1, "bcrt") })).toBe("none");
    const receipt = record.receipts[0]!;
    for (const change of [
      { sats: "-1" },
      { sats: "1.5" },
      { sats: 1000 },
      { txid: "AB".repeat(32) },
      { seenAt: -1 },
      { confirmed: "no" }
    ]) {
      expect(parse({ ...record, receipts: [{ ...receipt, ...change }] })).toBe("none");
    }
    expect(parse({ ...record, version: 2 })).toBe("newer");
    // Its sats exact, whatever their size.
    expect(
      parseReceiveOnchain(
        JSON.stringify({ ...record, receipts: [{ ...receipt, sats: "2100000000000000" }] }),
        "mainnet"
      )
    ).toMatchObject({ record: { receipts: [{ sats: 2_100_000_000_000_000n }] } });
  });
});
