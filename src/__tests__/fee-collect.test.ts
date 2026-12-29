import { waitFor } from "@testing-library/react-native";

import { DEFAULT_RELAYS } from "@/config/relays";
import { DEFAULT_CARD_RELAY_HOST } from "@/config/card";
import {
  FEE_COLLECTION_RETRY_MS,
  FEE_QUIET_SECONDS,
  FEE_SETTLE_DELAY_SECONDS
} from "@/config/fees";
import * as session from "@/features/account/session";
import {
  closeAccount,
  getAccountSettings,
  getAccountTeamKeys,
  updateAccount
} from "@/features/account/session";
import { leaseCardWallet } from "@/features/card/card-wallet";
import { recordCardState, withCardAccess } from "@/features/card/states";
import {
  knownReservedSats,
  readAccountBalances,
  readAccountFees,
  readCardAvailable,
  readSendableSats
} from "@/features/fees/available";
import { knownCardSends, readCardSends } from "@/features/fees/card-sends";
import { collectFees } from "@/features/fees/collect";
import {
  collectAccountFees,
  resetFeeCollections,
  settleAccountFeesNow,
  settleCardFeesNow
} from "@/features/fees/collect-sync";
import { withoutFeeTransfers } from "@/features/fees/fee-transfers";
import { recordMtpSale } from "@/features/sell/sale-records";
import {
  NothingToReleaseError,
  readPendingSplit,
  releaseSplit
} from "@/features/sell/split-release";
import { recordWalletSends } from "@/features/wallet/wallet-sends";
import {
  accountFeeWallet,
  connectWallet,
  disconnectWallet,
  listWalletPayments
} from "@/lib/breez/wallet";
import type { CardState } from "@/lib/card/card-record";
import { feeDayEnd, feeDayOf, feeDayStart } from "@/lib/fees/fee-day";
import { feeTransferId, internalTransferId } from "@/lib/fees/fee-id";
import { FEE_NOTE, feeInvoice } from "@/lib/fees/fee-invoice";
import { splitOid } from "@/lib/mtpelerin/split";
import type { SettingsPatch } from "@/lib/settings/merchant";
import { deriveFeeKey, deriveWalletSendKeys } from "@/lib/team/keys";
import { WALLET_FEE_RECORDS } from "@/lib/wallet-fees/record";
import { WALLET_SEND_RECORDS, walletRecordsOf } from "@/lib/wallet-sends/record";

import {
  TEST_WALLET_ID,
  changeOnOtherDevice,
  openMerchantAccount,
  reopenAccount,
  testSeed
} from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf } from "../../jest/relay-lists";

/*
 * sattle.me's fees sent from the account's wallet and the cards' (src/features/fees/), what they
 * leave to show and to send, and the share that waits for its sale kept in bitcoin
 * (src/features/sell/split-release.ts): the real wallet layer over the fake SDK, the records on the
 * fake relays. The app connects the wallet only for these: no passkey is ever asked here.
 */

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { breezNetwork: "mainnet" } } }
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn(() => Promise.reject(new Error("The passkey is never asked")))
}));

const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const apiKey = process.env.EXPO_PUBLIC_BREEZ_API_KEY;

/** sattle.me's address in these tests: a wallet of nobody here. */
const FEE_ADDRESS = `spark1${"03".repeat(33)}`;
const HOUR = 3600;
const CARD = { cardId: "30c19d9bfae333c1cb42a5ce6e20debb", walletGeneration: 1 };

/** The device's clock, in Unix seconds. */
let now = 0;
const setNow = (seconds: number) => {
  now = seconds;
};

/** Noon of the fees' day `day`. */
const noon = (day: number) => feeDayStart(day) + 12 * HOUR;
/** The last days of the months of 2027. */
const MONTH_ENDS = Array.from({ length: 12 }, (_, month) =>
  feeDayOf(Date.UTC(2027, month + 1, 0, 12) / 1000)
);
const [JAN, FEB, MAR, APR] = MONTH_ENDS as [number, number, number, number];
/** When the month `day` ends, over, may be sent. */
const after = (day: number) => feeDayEnd(day) + 2 * HOUR;

let made = 0;
/** A payment received by `state`, as the SDK lists it. */
function receive(
  amountSats: number,
  at: number,
  {
    id = `received-${(made += 1)}`,
    method = "Lightning",
    state = sdk.fakeWallet
  }: {
    id?: string;
    method?: "Lightning" | "Spark" | "Deposit";
    state?: { balanceSats: bigint; payments: Record<string, unknown>[] };
  } = {}
): string {
  state.balanceSats += BigInt(amountSats);
  const { PaymentDetails_Tags: tags, PaymentMethod: methods } = sdk;
  state.payments = [
    {
      id,
      paymentType: sdk.PaymentType.Receive,
      status: sdk.PaymentStatus.Completed,
      amount: BigInt(amountSats),
      fees: 0n,
      timestamp: BigInt(at),
      method: methods[method],
      details:
        method === "Spark"
          ? { tag: tags.Spark, inner: { invoiceDetails: undefined } }
          : method === "Deposit"
            ? { tag: tags.Deposit, inner: { txId: "cd".repeat(32), vout: 0 } }
            : {
                tag: tags.Lightning,
                inner: {
                  invoice: "lnbc1",
                  destinationPubkey: "02ef",
                  htlcDetails: { paymentHash: id }
                }
              }
    },
    ...state.payments
  ].sort((a, b) => Number((b.timestamp as bigint) - (a.timestamp as bigint)));
  return id;
}

/** A Lightning invoice paid by the wallet: Mt Pelerin's, for a sale. */
function paid(amountSats: number, at: number, paymentHash: string) {
  sdk.fakeWallet.balanceSats -= BigInt(amountSats);
  sdk.fakeWallet.payments = [
    {
      id: `paid-${paymentHash.slice(0, 6)}`,
      paymentType: sdk.PaymentType.Send,
      status: sdk.PaymentStatus.Completed,
      amount: BigInt(amountSats),
      fees: 0n,
      timestamp: BigInt(at),
      method: sdk.PaymentMethod.Lightning,
      details: {
        tag: sdk.PaymentDetails_Tags.Lightning,
        inner: { invoice: "lnbc1", destinationPubkey: "02ef", htlcDetails: { paymentHash } }
      }
    },
    ...sdk.fakeWallet.payments
  ].sort((a, b) => Number((b.timestamp as bigint) - (a.timestamp as bigint)));
}

/** What left `state` for sattle.me's address: its Spark transfers, the oldest first. */
const feesSent = (state: { payments: Record<string, unknown>[] } = sdk.fakeWallet) =>
  state.payments
    .filter(
      ({ paymentType, method }) =>
        paymentType === sdk.PaymentType.Send && method === sdk.PaymentMethod.Spark
    )
    .map(({ id, amount }) => ({ id: String(id), sats: Number(amount) }))
    .reverse();

const feeKey = () => deriveFeeKey(getAccountTeamKeys()!);
const idOf = (day: number, seq = 0, walletId = TEST_WALLET_ID) =>
  feeTransferId(feeKey(), walletId, day, seq);

const collect = (through: "closed" | "now" = "closed", own: () => boolean = () => true) =>
  collectFees({
    wallet: accountFeeWallet,
    walletId: TEST_WALLET_ID,
    subject: { kind: "account" },
    team: getAccountTeamKeys()!,
    own,
    through
  });

/** An account opened long before the fees, at `bitcoinPercent`, its wallet connected. */
async function open(bitcoinPercent: number, settings: SettingsPatch = {}) {
  setNow(feeDayStart(0) - 60 * 24 * HOUR);
  await openMerchantAccount({ bitcoinPercent, saleMode: "auto", ...settings });
  await connectWallet(testSeed());
}

/**
 * The account and its wallet opened again from this device's copy, no relay in reach, its settings
 * changed on another device meanwhile.
 */
async function openBehind(settings: SettingsPatch) {
  await disconnectWallet();
  await changeOnOtherDevice(settings);
  for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
  await reopenAccount();
  await connectWallet(testSeed());
}

const cardState: CardState = {
  cardId: CARD.cardId,
  uid: "04996c6a926980",
  keyVersion: 1,
  status: "active",
  relayHost: DEFAULT_CARD_RELAY_HOST,
  lastCounter: 0,
  depositedThrough: 0,
  maxPaymentSats: 20_000n,
  maxDaySats: 50_000n,
  maxPaymentsPerHour: 5,
  suspended: false,
  name: "",
  look: null,
  issuer: null,
  settingsAt: 1,
  walletGeneration: 1,
  updatedAt: 1
};

beforeEach(() => {
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
  process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = FEE_ADDRESS;
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(Date, "now").mockImplementation(() => now * 1000);
  fileSystem.resetFileSystem();
  relays.resetRelays();
  resetFeeCollections();
});

afterEach(async () => {
  await disconnectWallet();
  closeAccount();
  delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = apiKey;
  jest.restoreAllMocks();
});

describe("the fees of the account's wallet", () => {
  it("leave once the months are over, in one transfer of exactly what their receipts owe", async () => {
    await open(100);
    receive(500_000, feeDayStart(0) - 1);
    receive(42_550, noon(JAN));
    receive(10_000, noon(JAN) + 60);
    receive(30_000, noon(MAR));
    // During the month, whatever is owed: nothing.
    for (const at of [noon(14), noon(JAN) + HOUR]) {
      setNow(at);
      await expect(collect()).resolves.toBe("done");
      expect(feesSent()).toHaveLength(0);
    }
    receive(70_000, noon(APR));
    setNow(noon(APR) + HOUR);
    await expect(collect()).resolves.toBe("done");
    // Each receipt's fee rounded down; nothing for the year before, nor for the month under way.
    expect(feesSent()).toEqual([{ id: idOf(MAR), sats: 525 + 300 }]);
    // Again, here or on another device: nothing more leaves.
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toHaveLength(1);

    // A late receipt of a month already settled: the next number.
    receive(5_000, noon(JAN) + 30);
    await expect(collect()).resolves.toBe("done");
    expect(feesSent().at(-1)).toEqual({ id: idOf(MAR, 1), sats: 50 });

    // A wallet to empty: the month under way too.
    await settleAccountFeesNow(() => true);
    expect(feesSent().at(-1)).toEqual({ id: idOf(APR), sats: 700 });
  });

  it("are on the share kept in bitcoin alone, and never on a transfer of the account's own", async () => {
    await open(70);
    receive(42_500, noon(JAN));
    receive(100_000, noon(JAN) + 1, { method: "Spark", id: internalTransferId(feeKey()) });
    // From anyone else: as a Lightning receipt.
    receive(10_000, noon(JAN) + 2, { method: "Spark", id: "0190a1b2-0000-7000-8000-000000000000" });
    setNow(after(JAN));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 297 + 70 }]);
  });

  it("are never taken without an address, from sattle.me's own wallet, nor for an unknown network", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
    await expect(collect()).resolves.toBe("none");
    await expect(readAccountBalances(false)).resolves.toEqual({
      balanceSats: 42_500n,
      reservedSats: 0n,
      sendableSats: 42_500n
    });
    process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = sdk.fakeSparkAddress(
      sdk.FAKE_IDENTITY_PUBKEY
    );
    await expect(collect()).resolves.toBe("done");
    process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = "sparkrt1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
    await expect(collect()).resolves.toBe("none");
    expect(feesSent()).toHaveLength(0);
  });

  it("wait for the account's settings, for the wallet to be theirs, and for a balance that covers them", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    // The settings not read on the relays yet: nothing is even counted.
    let synced!: (confirmed: boolean) => void;
    const waiting = jest.spyOn(session, "confirmSettings").mockReturnValue(
      new Promise((resolve) => {
        synced = resolve;
      })
    );
    const pass = collect();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(feesSent()).toHaveLength(0);
    synced(true);
    await expect(pass).resolves.toBe("done");
    waiting.mockRestore();
    expect(feesSent()).toHaveLength(1);

    receive(42_500, noon(FEB));
    setNow(after(FEB));
    await expect(collect("closed", () => false)).resolves.toBe("later");
    // Spent since: a whole day's or nothing, never a part.
    sdk.fakeWallet.balanceSats = 424n;
    await expect(collect()).resolves.toBe("later");
    expect(feesSent()).toHaveLength(1);
    await expect(readAccountBalances(false)).resolves.toMatchObject({ balanceSats: 0n });
    sdk.fakeWallet.balanceSats = 425n;
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toHaveLength(2);
    expect(sdk.fakeWallet.balanceSats).toBe(0n);
  });

  it("wait for a majority of the relays to tell the split another device changed", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    await openBehind({ bitcoinPercent: 50 });
    // This device's copy says 100 % still: a fee on it would never come back.
    expect(getAccountSettings()?.bitcoinPercent).toBe(100);
    await expect(collect()).resolves.toBe("later");
    expect(feesSent()).toHaveLength(0);
    // The relays are back, the account still open.
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 212 }]);
  });

  it("keep their id when a transfer fails, until the next month's takes them over", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    const send = jest.spyOn(accountFeeWallet, "sendPrepared");
    const asked = () => send.mock.calls.map(([, options]) => options?.idempotencyKey);
    sdk.fakeSend.sendError = new Error("Transfer refused");
    await expect(collect()).resolves.toBe("later");
    // The answer may be lost, the transfer made: the same id again.
    setNow(now + 60);
    await expect(collect()).resolves.toBe("later");
    expect(asked()).toEqual([idOf(JAN), idOf(JAN)]);
    setNow(now + 6 * HOUR);
    await expect(collect()).resolves.toBe("later");
    expect(asked()).toEqual([idOf(JAN), idOf(JAN), idOf(JAN)]);
    setNow(after(FEB));
    sdk.fakeSend.sendError = null;
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(FEB), sats: 425 }]);
  });

  it("carry their note, and leave without it at once were it refused", async () => {
    const address = "spark1pgssxxuyc4t8kynygzv460k442aq2ewhrcvrgczgr8lec9l4a82a6pu0pl3jcc";
    process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = address;
    const network = sdk.BitcoinNetwork.Bitcoin;
    sdk.fakeSend.inputs.set(address, {
      tag: sdk.InputType_Tags.SparkAddress,
      inner: [{ address, network }]
    });
    await open(100);
    const [first, second, third, fourth] = [JAN, FEB, MAR, APR].map((day) =>
      feeInvoice(address, idOf(day))!
    );
    for (const invoice of [first, second, third]) {
      sdk.fakeSend.inputs.set(invoice, {
        tag: sdk.InputType_Tags.SparkInvoice,
        inner: [{ invoice, network, description: FEE_NOTE }]
      });
    }
    const prepare = jest.spyOn(accountFeeWallet, "prepareSend");
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 425 }]);
    await expect(listWalletPayments()).resolves.toContainEqual(
      expect.objectContaining({ id: idOf(JAN), description: FEE_NOTE })
    );

    // Refused by the transfer: without it in the same pass, the month under way included or not.
    receive(10_000, noon(FEB));
    setNow(after(FEB));
    const send = accountFeeWallet.sendPrepared;
    const sending = jest.spyOn(accountFeeWallet, "sendPrepared");
    const asked = () => sending.mock.calls.map(([, options]) => options.idempotencyKey);
    sending.mockRejectedValueOnce(new Error("Invoice refused"));
    await expect(collect()).resolves.toBe("done");
    expect(asked()).toEqual([idOf(FEB), idOf(FEB)]);
    expect(feesSent().slice(1)).toEqual([{ id: idOf(FEB), sats: 100 }]);
    // It left, its answer lost: the same id sends nothing more.
    receive(30_000, noon(MAR));
    setNow(noon(MAR) + HOUR);
    sending.mockImplementationOnce(async (...of) => {
      await send(...of);
      throw new Error("Connection lost");
    });
    await expect(collect("now")).resolves.toBe("done");
    expect(asked().slice(2)).toEqual([idOf(MAR), idOf(MAR)]);
    expect(feesSent().slice(2)).toEqual([{ id: idOf(MAR), sats: 300 }]);
    // Refused before anything leaves: the same.
    receive(20_000, noon(APR));
    setNow(after(APR));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent().slice(3)).toEqual([{ id: idOf(APR), sats: 200 }]);
    expect(prepare.mock.calls.map(([{ request }]) => request)).toEqual([
      first,
      second,
      address,
      third,
      address,
      fourth,
      address
    ]);
  });

  it("take the next number after a transfer that failed in the wallet's history", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    sdk.fakeSend.sentStatus = sdk.PaymentStatus.Failed;
    await expect(collect()).resolves.toBe("later");
    sdk.fakeSend.sentStatus = sdk.PaymentStatus.Completed;
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([
      { id: idOf(JAN), sats: 425 },
      { id: idOf(JAN, 1), sats: 425 }
    ]);
  });

  it("catch up the months the app stayed closed in one transfer, as far as the balance goes", async () => {
    await open(100);
    for (let day = 0; day <= MAR; day += 1) receive(10_000, noon(day));
    setNow(after(MAR));
    // Thirty days and a half.
    sdk.fakeWallet.balanceSats = 3_050n;
    await expect(collect()).resolves.toBe("later");
    expect(feesSent()).toEqual([{ id: idOf(MAR), sats: 3_000 }]);
    await expect(collect()).resolves.toBe("later");
    sdk.fakeWallet.balanceSats = 10_000n;
    await expect(collect()).resolves.toBe("done");
    expect(feesSent().slice(1)).toEqual([{ id: idOf(MAR, 1), sats: 6_000 }]);
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toHaveLength(2);
  });

  it("leave once from two devices at once, whatever each of them knows", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    receive(10_000, noon(FEB));
    setNow(after(FEB));
    // Both read the history before the other one's transfer, one without the last receipt.
    const list = accountFeeWallet.listPaymentsPage;
    const known = await list({ offset: 0, limit: 200 });
    const listed = jest.spyOn(accountFeeWallet, "listPaymentsPage");
    const from = (payments: typeof known.payments) =>
      listed.mockResolvedValueOnce({ payments, listed: payments.length });
    from(known.payments);
    await expect(collect()).resolves.toBe("done");
    from(known.payments.slice(1));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(FEB), sats: 525 }]);
    // The other one empties the wallet: the same transfer first, then the month under way's alone.
    receive(30_000, noon(MAR));
    setNow(noon(MAR) + HOUR);
    const third = await list({ offset: 0, limit: 200 });
    from(third.payments.filter(({ direction }) => direction === "receive"));
    await expect(collect("now")).resolves.toBe("done");
    expect(feesSent()).toEqual([
      { id: idOf(FEB), sats: 525 },
      { id: idOf(MAR), sats: 300 }
    ]);
    await expect(collect("now")).resolves.toBe("done");
    expect(feesSent()).toHaveLength(2);
  });

  it("never leave around the moment a month may be sent: another device may name the other one", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    receive(10_000, noon(FEB));
    const opens = feeDayEnd(FEB) + FEE_SETTLE_DELAY_SECONDS;
    for (const at of [opens, opens + FEE_QUIET_SECONDS - 1]) {
      setNow(at);
      await expect(collect()).resolves.toBe("later");
    }
    // A pass that started before it, and would send after.
    setNow(opens - 1);
    const prepare = accountFeeWallet.prepareSend;
    jest.spyOn(accountFeeWallet, "prepareSend").mockImplementationOnce((...of) => {
      setNow(opens);
      return prepare(...of);
    });
    await expect(collect()).resolves.toBe("later");
    expect(feesSent()).toHaveLength(0);
    setNow(opens + FEE_QUIET_SECONDS);
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(FEB), sats: 525 }]);
  });

  it("wait for a sync of their own: a wallet connected since the month before proves nothing", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    await expect(collect()).resolves.toBe("done");
    // The device wakes up: what it holds is as old as its last sync.
    receive(10_000, noon(FEB));
    setNow(after(FEB));
    const sync = jest.spyOn(accountFeeWallet, "sync").mockResolvedValue(undefined);
    const pass = collect();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(feesSent()).toHaveLength(1);
    sync.mockRestore();
    await accountFeeWallet.sync();
    await expect(pass).resolves.toBe("done");
    expect(feesSent().at(-1)).toEqual({ id: idOf(FEB), sats: 100 });
  });

  it("leave once synced, though the call that syncs then fails or never ends", async () => {
    await open(100);
    const sync = accountFeeWallet.sync;
    const synced = jest.spyOn(accountFeeWallet, "sync");
    const endings = [
      () => Promise.reject(new Error("The proofs of exit cannot be read")),
      () => new Promise<void>(() => undefined)
    ];
    for (const [month, then] of endings.entries()) {
      const day = MONTH_ENDS[month]!;
      receive(10_000, noon(day));
      setNow(after(day));
      synced.mockImplementationOnce(() => sync().then(then));
      await expect(collect()).resolves.toBe("done");
      expect(feesSent().at(-1)).toEqual({ id: idOf(day), sats: 100 });
    }
    expect(feesSent()).toHaveLength(2);
  });

  it("read the history back to their start, over several pages of it", async () => {
    await open(100);
    const listed = jest.spyOn(accountFeeWallet, "listPaymentsPage");
    for (const [month, day] of MONTH_ENDS.entries()) {
      for (let i = 0; i < 100; i += 1) receive(1_000, noon(day) + i);
      if (month === 4 || month === 5) continue;
      setNow(after(day));
      listed.mockClear();
      await expect(collect()).resolves.toBe("done");
    }
    expect(feesSent()).toHaveLength(10);
    expect(feesSent()[4]).toEqual({ id: idOf(MONTH_ENDS[6]!), sats: 3 * 1_000 });
    expect(feesSent().reduce((sum, { sats }) => sum + sats, 0)).toBe(12 * 1_000);
    // Pages twice as long each: seven months of them in three reads.
    expect(listed.mock.calls.map(([page]) => page)).toEqual([
      { offset: 0, limit: 200 },
      { offset: 200, limit: 400 },
      { offset: 600, limit: 800 }
    ]);
  });

  it("wait for a transfer whose origin is not known: the cards out of reach", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    receive(9_000, noon(JAN) + 5, { method: "Spark", id: "0190a1b2-0000-7000-8000-000000000001" });
    setNow(after(JAN));
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(collect()).resolves.toBe("later");
    expect(feesSent()).toHaveLength(0);
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    // A read that failed is not made again at once.
    await expect(collect()).resolves.toBe("later");
    setNow(now + FEE_COLLECTION_RETRY_MS / 1000 + 1);
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 515 }]);
  });

  it("are told apart from every other payment, by their id alone", async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    await collect();
    const payments = await listWalletPayments({ since: 0 });
    expect(payments).toHaveLength(2);
    expect(withoutFeeTransfers(payments).map(({ id }) => id)).toEqual([
      sdk.fakeWallet.payments[1]!.id
    ]);
    // Another account's fees are payments like any other.
    expect(withoutFeeTransfers(payments, "02".repeat(33))).toHaveLength(2);
  });

  it('leave from "Wallet"\'s connection only, once in a while', async () => {
    await open(100);
    receive(42_500, noon(JAN));
    setNow(after(JAN));
    // Not "Wallet"'s: nothing leaves on a connection made for something else.
    await collectAccountFees(TEST_WALLET_ID);
    expect(feesSent()).toHaveLength(0);
  });
});

describe("the balances", () => {
  it("are less the fees owed, and what waits for its sale is not sendable", async () => {
    await open(70);
    receive(42_500, noon(0));
    setNow(noon(0) + HOUR);
    // 1 % of the 29 750 sats kept; 12 750 to sell.
    await expect(readAccountBalances(false, { waitMs: 1000 })).resolves.toEqual({
      balanceSats: 42_203n,
      reservedSats: 12_750n,
      sendableSats: 29_453n
    });
    await expect(readSendableSats(false)).resolves.toBe(29_453n);
    // Nothing else moves once they left.
    setNow(after(JAN));
    await collect();
    await expect(readSendableSats(false)).resolves.toBe(29_453n);
    // More waits than what is left: nothing may be sent, never less than nothing.
    sdk.fakeWallet.balanceSats = 5_000n;
    await expect(readAccountBalances(false, { waitMs: 1000 })).resolves.toEqual({
      balanceSats: 5_000n,
      reservedSats: 12_750n,
      sendableSats: 0n
    });
  });

  it("leave what is sold out of what waits", async () => {
    await open(70);
    receive(42_500, noon(0));
    const settings = getAccountSettings()!;
    const paymentHash = "77".repeat(32);
    await recordMtpSale({
      paymentHash,
      at: noon(0) + 60,
      orderId: "64a0c0de0000000000000006",
      shortId: "X7K2P9",
      sats: 12_750n,
      received: { amount: { units: 1075n, scale: 2 }, currency: "CHF" },
      rate: null,
      fees: null,
      transferFeeMinor: 0,
      deferred: false,
      reference: "SALE",
      oid: splitOid(settings.splitSince, noon(0) + 60),
      account: { id: "a", iban: "CH9300762011623852957", currency: "CHF", label: null, holder: "J" }
    });
    paid(12_750, noon(0) + 61, paymentHash);
    receive(10_000, noon(0) + 120);
    setNow(noon(0) + HOUR);
    await expect(readAccountBalances(false, { waitMs: 1000 })).resolves.toMatchObject({
      reservedSats: 3_000n
    });
  });

  it("reserve what was last known while the sales are not read", async () => {
    await open(70);
    receive(42_500, noon(0));
    setNow(noon(0) + HOUR);
    await readAccountBalances(false);
    expect(knownReservedSats()).toBe(12_750n);
    // A payment left since: this sale's or not, its record tells.
    paid(1_000, noon(0) + 61, "88".repeat(32));
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    expect((await readAccountFees())?.pending).toBeNull();
    await expect(readAccountBalances(false)).resolves.toMatchObject({
      balanceSats: 41_203n,
      reservedSats: 12_750n
    });
    // Another account's: nothing is known of it.
    closeAccount();
    expect(knownReservedSats()).toBe(0n);
  });
});

describe('"Keep in bitcoin"', () => {
  it("releases all that waits, its fee as announced, and joins it to what may be sent", async () => {
    await open(70);
    receive(42_500, noon(0));
    receive(10_000, feeDayStart(0) - HOUR);
    setNow(noon(1));
    const fees = await readAccountFees({ waitMs: 1000 });
    // 15 750 sats wait, 12 750 of them received since the fees started.
    expect(fees?.pending?.due?.dueSats).toBe(15_750n);
    expect(fees?.releaseSats).toBe(128n);
    const dueBefore = fees!.ledger.dueSats;

    const release = await releaseSplit();
    expect(getAccountSettings()?.splitReleases).toContainEqual(release);
    const released = await readAccountFees({ waitMs: 1000 });
    expect(released?.pending?.due).toBeNull();
    // The payment's fee is then 1 % of all of it.
    expect(released!.ledger.dueSats).toBe(dueBefore + 128n);
    expect(released!.ledger.dueSats).toBe(425n);
    await expect(readAccountBalances(false)).resolves.toEqual({
      balanceSats: 52_500n - 425n,
      reservedSats: 0n,
      sendableSats: 52_500n - 425n
    });
    // Its fee is of the day of the gesture, the share kept's of the receipt's: both in the month's.
    setNow(after(JAN));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 297 + 128 }]);
    await expect(releaseSplit()).rejects.toThrow(NothingToReleaseError);
  });

  it("releases nothing that could not be read, nor unsaved", async () => {
    await open(70);
    receive(42_500, noon(0));
    paid(1_000, noon(0) + 61, "99".repeat(32));
    setNow(noon(0) + HOUR);
    const before = getAccountSettings()!.splitReleases;
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await expect(releaseSplit()).rejects.toThrow();
    expect(getAccountSettings()?.splitReleases).toEqual(before);
  });

  it("is told before the split changes, on a connection of its own", async () => {
    await open(70);
    receive(42_500, noon(0));
    setNow(noon(0) + HOUR);
    await disconnectWallet();
    await expect(readPendingSplit()).resolves.toMatchObject({ dueSats: 12_750n, feeSats: 128n });
    // Released with the split's change: nothing waits any more.
    sdk.fakeWallet.connectError = new Error("Offline");
    await expect(readPendingSplit()).resolves.toBeNull();
    sdk.fakeWallet.connectError = null;
  });
});

describe("the cards' wallets", () => {
  /** The card in service, known on the relays. */
  const addCard = () => withCardAccess((access) => recordCardState(access, cardState));

  it("tell their returns to the account from anyone else's transfers", async () => {
    await open(100);
    await addCard();
    const returned = "0190a1b2-0000-7000-8000-000000000009";
    sdk.fakeCardWallet(CARD.cardId).payments = [
      {
        id: returned,
        paymentType: sdk.PaymentType.Send,
        status: sdk.PaymentStatus.Completed,
        amount: 9_000n,
        fees: 0n,
        timestamp: BigInt(noon(0)),
        method: sdk.PaymentMethod.Spark,
        details: { tag: sdk.PaymentDetails_Tags.Spark, inner: { invoiceDetails: undefined } }
      }
    ];
    receive(9_000, noon(0), { method: "Spark", id: returned });
    receive(42_500, noon(0) + 5);
    setNow(after(JAN));
    await expect(collect()).resolves.toBe("done");
    expect(feesSent()).toEqual([{ id: idOf(JAN), sats: 425 }]);
    expect(knownCardSends()?.ids.has(returned)).toBe(true);
  });

  it("are not known while one cannot be read", async () => {
    await open(100);
    await addCard();
    setNow(noon(0));
    sdk.fakeCardWallet(CARD.cardId).listError = new Error("Storage unreadable");
    await expect(readCardSends()).resolves.toBe(false);
    expect(knownCardSends()).toBeNull();
    // Without any card: nothing to read, all is known.
    closeAccount();
    expect(knownCardSends()).toBeNull();
    await expect(readCardSends()).resolves.toBe(false);
  });

  it("pay 0.5 % of what comes from another wallet, from February, and never their top-ups", async () => {
    await open(100);
    await addCard();
    const state = sdk.fakeCardWallet(CARD.cardId);
    receive(80_000, noon(30), { state });
    receive(20_100, noon(31), { state });
    receive(50_000, noon(31) + 1, { state, method: "Spark" });
    setNow(noon(31) + HOUR);
    const lease = await withCardAccess((access) => leaseCardWallet(access, CARD));
    try {
      await expect(readCardAvailable(lease, false)).resolves.toBe(150_000n);
      await settleCardFeesNow(lease);
      expect(feesSent(state)).toEqual([{ id: idOf(31, 0, lease.walletId), sats: 100 }]);
      await expect(readCardAvailable(lease, false)).resolves.toBe(150_000n);
    } finally {
      await lease.release();
    }
    expect(feesSent()).toHaveLength(0);
  });
});

describe("the fees published for the assistant's export", () => {
  const published = () => {
    const keys = deriveWalletSendKeys(getAccountTeamKeys()!);
    const { records } = walletRecordsOf(
      WALLET_FEE_RECORDS,
      keys,
      relays.stored.get(DEFAULT_RELAYS[0]!) ?? []
    );
    return [...records.values()].map(({ payment, part, feeSats }) => [payment, part, feeSats]);
  };
  const publish = async () => recordWalletSends(await listWalletPayments({ since: 0 }));

  it("are each written once, decided, with the released one once it is charged", async () => {
    await open(70);
    const id = receive(42_500, noon(0));
    receive(5_000, feeDayStart(0) - HOUR);
    setNow(noon(1));
    await expect(publish()).resolves.toBe("done");
    expect(published()).toEqual([[id, "kept", 297n]]);
    await releaseSplit();
    await expect(publish()).resolves.toBe("done");
    expect(published()).toHaveLength(2);
    expect(published()).toContainEqual([id, "released", 128n]);
    const count = relays.calls.filter(({ operation }) => operation === "publish").length;
    await expect(publish()).resolves.toBe("done");
    expect(relays.calls.filter(({ operation }) => operation === "publish")).toHaveLength(count);
  });

  it("are of the split a majority of the relays holds, never of this device's copy alone", async () => {
    await open(100);
    const id = receive(42_500, noon(0));
    setNow(noon(1));
    await openBehind({ bitcoinPercent: 50 });
    await expect(publish()).resolves.toBe("left");
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    expect(published()).toEqual([]);
    await expect(publish()).resolves.toBe("done");
    expect(published()).toEqual([[id, "kept", 212n]]);
  });

  it("wait for the settings, the sendings do not", async () => {
    await open(100);
    receive(42_500, noon(0));
    paid(1_000, noon(0) + 60, "ab".repeat(32));
    setNow(noon(1));
    const sendings = () =>
      walletRecordsOf(
        WALLET_SEND_RECORDS,
        deriveWalletSendKeys(getAccountTeamKeys()!),
        relays.stored.get(DEFAULT_RELAYS[0]!) ?? []
      ).records.size;
    let confirm!: (confirmed: boolean) => void;
    jest.spyOn(session, "areSettingsConfirmed").mockReturnValue(false);
    jest.spyOn(session, "confirmSettings").mockReturnValue(
      new Promise((resolve) => {
        confirm = resolve;
      })
    );
    const round = publish();
    await waitFor(() => expect(sendings()).toBe(1));
    expect(published()).toEqual([]);
    confirm(true);
    await expect(round).resolves.toBe("done");
    expect(published()).toHaveLength(1);
  });

  it("are none without an address", async () => {
    delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
    await open(70);
    receive(42_500, noon(0));
    setNow(noon(1));
    await expect(publish()).resolves.toBe("done");
    expect(published()).toEqual([]);
  });
});

it("keeps what waits at the split each receipt met", async () => {
  await open(70);
  receive(10_000, noon(0));
  setNow(noon(0) + HOUR);
  await updateAccount({ bitcoinPercent: 50 });
  receive(10_000, noon(0) + 2 * HOUR);
  setNow(noon(0) + 3 * HOUR);
  const fees = await readAccountFees({ waitMs: 1000 });
  expect(fees?.pending?.due?.dueSats).toBe(3_000n + 5_000n);
  expect(fees?.ledger.dueSats).toBe(70n + 50n);
});
