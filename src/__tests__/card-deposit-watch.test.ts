import { watchCardDeposits, type DepositSeen } from "@/features/card/deposit-watch";

import { taprootAddress } from "../../jest/bitcoin";
import type * as MempoolFake from "../../jest/mempool";

/*
 * A card's on-chain address heard over the explorer's WebSocket while its top-up shows it
 * (deposit-watch.ts): the in-memory chain of jest/mempool.ts stands in for the explorer and its
 * socket.
 */

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { breezNetwork: "mainnet" } } }
}));
// The build reads the chain (mainnet), unless a test says it does not (read through `?.`: the
// app's modules load it before this file sets `mockOnchain`).
const mockOnchain = { available: true };
jest.mock("@/config/onchain", () => ({
  ...jest.requireActual<Record<string, unknown>>("@/config/onchain"),
  isOnchainAvailable: () => mockOnchain?.available ?? true
}));

const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");
const ADDRESS = taprootAddress(41);

/** Lets the watch's reads and the fake socket's opening run. */
async function settle() {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** Watches ADDRESS, what it hears collected. */
function watch() {
  const heard: DepositSeen[][] = [];
  const stop = watchCardDeposits(ADDRESS, (deposits) => heard.push(deposits));
  return { heard, stop };
}

afterEach(() => {
  mockOnchain.available = true;
});

describe("a card's on-chain address, heard while its top-up shows it", () => {
  it("tells each transaction paying it once: read as the socket opens, then as it is pushed", async () => {
    // Paid before the socket opened: the socket says only what comes after, a read finds it.
    const before = mempool.pay(ADDRESS, 10_000n);
    const { heard, stop } = watch();
    await settle();
    expect(mempool.chain.socketUrls.at(-1)).toEqual(["wss://mempool.space/api/v1/ws"]);
    expect(heard).toEqual([[{ txid: before, sats: 10_000n }]]);

    // Pushed as it enters the mempool, at once.
    const after = mempool.pay(ADDRESS, 2_500n);
    expect(heard).toEqual([[{ txid: before, sats: 10_000n }], [{ txid: after, sats: 2_500n }]]);
    // Confirmed, then read again as the socket opens again: never told twice.
    mempool.mine();
    for (const handlers of mempool.chain.watchers.get(ADDRESS) ?? []) handlers.onOpen();
    await settle();
    expect(heard).toHaveLength(2);
    // Another address's payments say nothing.
    mempool.pay(taprootAddress(42), 1_000n);
    expect(heard).toHaveLength(2);

    stop();
    expect(mempool.chain.watchers.get(ADDRESS)?.size ?? 0).toBe(0);
    mempool.pay(ADDRESS, 700n);
    await settle();
    expect(heard).toHaveLength(2);
  });

  it("stops before its socket opened: nothing heard, nothing left open", async () => {
    mempool.pay(ADDRESS, 10_000n);
    const { heard, stop } = watch();
    stop();
    await settle();
    expect(heard).toEqual([]);
    expect(mempool.chain.watchers.get(ADDRESS)?.size ?? 0).toBe(0);
  });

  it("says nothing of an explorer out of reach as the socket opens, and hears what it pushes", async () => {
    mempool.chain.down.add("https://mempool.space/api");
    const { heard, stop } = watch();
    await settle();
    expect(heard).toEqual([]);
    const pushed = mempool.pay(ADDRESS, 3_000n);
    expect(heard).toEqual([[{ txid: pushed, sats: 3_000n }]]);
    stop();
  });

  it("watches nothing in a build that reads no chain", async () => {
    mockOnchain.available = false;
    const { heard, stop } = watch();
    await settle();
    expect(mempool.chain.watchers.get(ADDRESS)?.size ?? 0).toBe(0);
    mempool.pay(ADDRESS, 10_000n);
    expect(heard).toEqual([]);
    stop();
  });
});
