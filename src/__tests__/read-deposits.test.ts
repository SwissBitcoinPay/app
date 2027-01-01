import {
  keepReadDeposits,
  readDepositsOf,
  resetReadDeposits,
  type ReadDeposit
} from "@/features/activity/read-deposits";
import * as webStore from "@/features/activity/read-deposits-store.web";
import { wipeTeamKeys, deriveTeamKeys } from "@/lib/team/keys";

import type * as FileSystemFake from "../../jest/expo-file-system";

/*
 * What the explorers told of the wallet's deposits, kept on the device (read-deposits.ts,
 * read-deposits-store.ts): the names installed apps read it under are written out here so that a
 * rename fails.
 */

const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const teamOf = () => deriveTeamKeys(new Uint8Array(32).fill(5));
const team = teamOf();
const FILE = `file:///data/user/0/ch.swissbitcoinpay.checkout.staging/files/read-deposits/${team.publicKey}.json`;
const txid = (n: number) => n.toString(16).padStart(64, "0");
const settled: ReadDeposit = { addresses: ["bc1pone"], sentAt: 1_790_000_000, settled: true };

beforeEach(() => {
  fileSystem.resetFileSystem();
  resetReadDeposits();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe("the record of the deposits read", () => {
  it("keeps on the device those settled, in memory the others", async () => {
    const open: ReadDeposit = { addresses: ["bc1ptwo"], sentAt: null, settled: false };
    await keepReadDeposits(team, new Map([[txid(2), open]]));
    expect([...fileSystem.files.keys()]).toEqual([]);
    await keepReadDeposits(team, new Map([[txid(1), settled]]));
    expect([...fileSystem.files.keys()]).toEqual([FILE]);
    expect((await readDepositsOf(team)).size).toBe(2);

    resetReadDeposits();
    expect(await readDepositsOf(team)).toEqual(new Map([[txid(1), settled]]));
  });

  it("never writes over a newer app's record, nor after its account closed", async () => {
    const newer = JSON.stringify({ version: 2, deposits: [] });
    fileSystem.files.set(FILE, newer);
    await keepReadDeposits(team, new Map([[txid(1), settled]]));
    expect(fileSystem.files.get(FILE)).toBe(newer);
    expect((await readDepositsOf(team)).size).toBe(1);

    fileSystem.resetFileSystem();
    resetReadDeposits();
    const closed = teamOf();
    wipeTeamKeys(closed);
    await keepReadDeposits(closed, new Map([[txid(1), settled]]));
    expect([...fileSystem.files.keys()]).toEqual([]);
  });

  it("reads nothing of a truncated record, nor an entry that is none", async () => {
    fileSystem.files.set(FILE, '{"version":1,"deposits":[');
    expect((await readDepositsOf(team)).size).toBe(0);
    resetReadDeposits();
    const good = { txid: txid(1), addresses: ["bc1pone"], sentAt: null };
    const deposits = [
      null,
      { ...good, txid: "one" },
      { ...good, addresses: [1] },
      { ...good, sentAt: "x" },
      good
    ];
    fileSystem.files.set(FILE, JSON.stringify({ version: 1, deposits }));
    expect([...(await readDepositsOf(team)).keys()]).toEqual([txid(1)]);
  });

  it("is one entry per account in the browser", async () => {
    const entries = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => entries.get(key) ?? null,
        setItem: (key: string, value: string) => void entries.set(key, value)
      }
    });
    try {
      await webStore.saveReadDeposits("ab", "{}");
      expect([...entries]).toEqual([["read-deposits/ab", "{}"]]);
      await expect(webStore.loadReadDeposits("ab")).resolves.toBe("{}");
    } finally {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
