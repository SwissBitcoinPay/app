import "@/i18n";

import { Slot } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { useState } from "react";
import { Pressable } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import WalletLayout from "@/app/(app)/wallet/_layout";
import LaunchScreen from "@/app/index";
import { openExternal } from "@/components/ui/external-link";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  updateAccount
} from "@/features/account/session";
import * as walletAccess from "@/features/account/wallet-access";
import { isAutoSaleAsked, resetAutoSale, sellAtUnlock } from "@/features/sell/auto-sale";
import { SellSheet } from "@/features/sell/SellSheet";
import { resetSplitSale, useSplitSale } from "@/features/sell/SplitSale";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import type { WalletData } from "@/features/wallet/useWalletData";
import { getAppInfo, type AppInfo } from "@/lib/app-info";
import type { WalletPayment } from "@/lib/breez/types";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatInteger } from "@/lib/locale/format";
import { maskedIban } from "@/lib/mtpelerin/accounts";
import type * as Sale from "@/lib/mtpelerin/sale";
import { saleWindows } from "@/lib/fees/sale-windows";
import { paidHashes, pendingSplit, splitOid } from "@/lib/mtpelerin/split";
import { formatFiat } from "@/lib/terminal/amount";
import type { OwnerTerminalProfile, SavedTerminalProfile } from "@/lib/terminal/model";
import { loadTerminalProfile, saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openMerchantAccount } from "../../jest/account";
import { SCENARIO_IBAN } from "../../jest/mtpelerin-fake/scenarios";
import { ORDER_LOCK_MS } from "../../jest/mtpelerin-fake/server";
import type * as BreezSdkFake from "../../jest/breez-sdk";
import type * as MtPelerinFake from "../../jest/mtpelerin";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The split's sale as the merchant meets it in "Wallet" (src/features/sell/SplitSale.tsx): its
 * notice, its panel that opens by itself, the sale made in
 * one gesture, and what it says when less than the share can be sold. Against the fake Mt Pelerin
 * of the tests (84 318 CHF a bitcoin, 1.3 % of fees), in the production app (its SMS login). The
 * wallet's payments are the test's, its payer mocked below.
 */

jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: jest.fn()
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../features/terminal/useRate", () => ({
  useRate: () => ({ rate: 100000, loading: false, current: () => 100000 })
}));
jest.mock("../components/ui/external-link", () => ({
  ...jest.requireActual("../components/ui/external-link"),
  openExternal: jest.fn()
}));
// The account's wallet: `mockBalance` sats, 1 sat of fees a payment, paid to the fake Mt Pelerin
// and kept among its payments (`mockPayments`); the passkey's answer, `mockConfirm`'s.
let mockBalance = 0n;
let mockConfirm = async () => true;
jest.mock("@/features/sell/wallet-payer", () => ({
  // The wallet's proof of the address, as the fake SDK signs (jest/breez-sdk.ts).
  walletProver: () => async (code: string) => {
    const sdk = jest.requireActual<typeof BreezSdkFake>("../../jest/breez-sdk");
    return sdk.fakeMessageSignature(sdk.FAKE_IDENTITY_PUBKEY, `MtPelerin-${code}`);
  },
  walletPayer: () => ({
    quote: async (invoice: { amountSats: bigint }) => ({
      amountSats: invoice.amountSats,
      feeSats: BigInt(1)
    }),
    covers: async (quote: { amountSats: bigint; feeSats: bigint }) =>
      mockBalance >= quote.amountSats + quote.feeSats,
    balance: async () => mockBalance,
    paidSince: async (since: number) =>
      jest
        .requireActual<typeof Sale>("@/lib/mtpelerin/sale")
        .salePayments(mockPayments.filter((payment) => payment.timestamp >= since)),
    confirm: () => mockConfirm(),
    pay: async (quote: {
      invoice: { pr: string; paymentHash: string };
      amountSats: bigint;
      feeSats: bigint;
    }) => {
      const mtp = jest.requireMock<typeof MtPelerinFake>("@/lib/mtpelerin/transport");
      if (!mtp.mtPelerin().payInvoice(quote.invoice.pr)) throw new Error("Unknown invoice");
      mockBalance -= quote.amountSats + quote.feeSats;
      mockPayments.push({
        id: `sent-${mockPayments.length}`,
        direction: "send",
        status: "completed",
        amountSats: quote.amountSats,
        feeSats: quote.feeSats,
        timestamp: Math.floor(Date.now() / 1000),
        network: "lightning",
        paymentHash: quote.invoice.paymentHash
      });
    }
  })
}));
// The wallet's payments: the test's.
let mockPayments: WalletPayment[] = [];
jest.mock("@/features/wallet/payments-history", () => ({
  readWalletPayments: async (since: number) =>
    mockPayments.filter((payment) => payment.timestamp >= since)
}));

// "Keep in bitcoin": what the wallet read again would release (split-release.test.ts).
let mockReleaseSats = 0n;
const mockRelease = jest.fn();
jest.mock("@/features/sell/split-release", () => ({
  ...jest.requireActual("@/features/sell/split-release"),
  releaseSplit: () => mockRelease()
}));

const fake = jest.requireMock<typeof MtPelerinFake>("@/lib/mtpelerin/transport");
const relays = jest.requireMock<typeof RelaysFake>("@/lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const ADDRESS = "sattleme02c6047f94@breez.tips";
const SLOW = { timeout: 5000 };
const onSold = jest.fn();

const PRODUCTION: AppInfo = {
  variant: "production",
  version: "3.0.0",
  buildNumber: "3000000",
  commit: null,
  updates: null
};

/**
 * What waits for its sale, as "Wallet" reads it (src/features/fees/ledger-read.ts): the wallet's
 * payments, and the sales of the fake Mt Pelerin it paid.
 */
function pendingNow() {
  const settings = getAccountSettings()!;
  const sales = fake
    .mtPelerin()
    .ordersOfUser()
    .map(({ options, hash }) => ({
      oid: String((options as { oid?: string } | null)?.oid),
      at: nowSeconds(),
      paymentHash: String(hash)
    }));
  return pendingSplit({
    payments: mockPayments,
    splits: settings,
    sales: saleWindows(sales, paidHashes(mockPayments), settings),
    exclusions: {
      legacyTransfers: new Set(),
      origin: { key: new Uint8Array(32), cardSends: null }
    },
    nowSeconds: nowSeconds()
  });
}

const walletData = (): WalletData => ({
  balanceSats: mockBalance,
  reservedSats: 0n,
  sendableSats: mockBalance,
  pending: pendingNow(),
  releaseSats: mockReleaseSats,
  feeOf: () => null,
  feeOnNext: () => 0n,
  payments: mockPayments,
  listLimit: 20,
  listedAll: true,
  lastDays: mockPayments,
  since: 0,
  feeReceipts: null,
  deposits: []
});

/** "Wallet", as far as the split's sale goes: what waits, its notice, its panel, "Sell"'s. */
function SplitHost() {
  const [selling, setSelling] = useState(false);
  const [data, setData] = useState<WalletData | null>(null);
  const setEnabled = (enabled: boolean) => setData(enabled ? walletData() : null);
  const [read] = useState(() => () => {
    onSold();
    setData(walletData());
  });
  const split = useSplitSale({
    data,
    openWallet: async () => undefined,
    onSold: read,
    openSell: () => setSelling(true)
  });
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setSelling(true)} testID="open-sell" />
      <Pressable accessibilityRole="button" onPress={() => setSelling(false)} testID="close-sell" />
      <Pressable accessibilityRole="button" onPress={() => setEnabled(true)} testID="show-wallet" />
      <Pressable
        accessibilityRole="button"
        onPress={() => setEnabled(false)}
        testID="hide-wallet"
      />
      {split.waiting}
      {split.notice}
      <SellSheet
        visible={selling}
        onClose={() => setSelling(false)}
        openWallet={async () => undefined}
        onSold={onSold}
      />
      {split.sheet}
    </>
  );
}

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": () => <Slot />,
  "(app)/pos/index": () => null,
  "(app)/wallet/_layout": WalletLayout,
  "(app)/wallet/index": SplitHost
};

const nowSeconds = () => Math.floor(Date.now() / 1000);

/**
 * The owner's device, unlocked: a merchant's account that keeps `bitcoinPercent` in bitcoin, and
 * accepts each sale.
 */
async function merchantDevice(bitcoinPercent = 80) {
  // No Mt Pelerin account chosen yet: the split's sale goes to the first in the payout currency
  // (SalePage.tsx `saleAccount`), the scenario's.
  await openMerchantAccount({ bitcoinPercent });
  // The split set an hour ago: what the wallet received since counts.
  await updateAccount({ splitSince: nowSeconds() - 3600, saleMode: "manual" });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: ADDRESS,
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

/** A receipt of the wallet's, a few minutes old. */
function receive(amountSats: bigint, patch: Partial<WalletPayment> = {}): void {
  mockPayments.push({
    id: `payment-${mockPayments.length + 1}`,
    direction: "receive",
    status: "completed",
    amountSats,
    feeSats: 0n,
    timestamp: nowSeconds() - 300 + mockPayments.length,
    network: "lightning",
    ...patch
  });
}

const press = async (testID: string) =>
  fireEvent.press(await screen.findByTestId(testID, {}, SLOW));

const type = async (testID: string, text: string) =>
  fireEvent.changeText(await screen.findByTestId(testID, {}, SLOW), text);

const tag = () => getDeviceLocale().languageTag;
/** en-CH writes the franc's code first, a no-break space before the figure. */
const chf = (cents: number) => `CHF\u00a0${formatFiat(cents, 2, tag())}`;
const sats = (count: number) => `${formatInteger(BigInt(count), tag())} sats`;
/** `text` anywhere in an element's text (toHaveTextContent reads every space as " "). */
const has = (text: string) =>
  new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s/g, "\\s"));

/** The sale read: the card's action opens its panel. */
const ready = () =>
  waitFor(() => expect(screen.getByTestId("split-waiting-action")).not.toBeDisabled(), SLOW);

/** "Wallet" rendered, Mt Pelerin logged in by SMS in `scenario`'s state, its panel closed. */
async function loggedIn(scenario: Parameters<typeof fake.startScenario>[0] = "ready") {
  const server = fake.startScenario(scenario, ADDRESS);
  await renderRouter(routes, { initialUrl: "/wallet" });
  await press("open-sell");
  await type("sell-phone", "79 123 45 67");
  await press("sell-send-code");
  await type("sell-code", server.smsCode);
  await press("sell-submit-code");
  await screen.findByTestId("sell-sale", {}, SLOW);
  await press("close-sell");
  return server;
}

jest.setTimeout(60_000);

beforeEach(() => {
  closeAccount();
  fileSystem.resetFileSystem();
  relays.resetRelays();
  resetSplitSale();
  resetAutoSale();
  mockBalance = 10_000_000n;
  mockConfirm = async () => true;
  mockPayments = [];
  mockReleaseSats = 0n;
  mockRelease.mockReset();
  onSold.mockClear();
  jest.mocked(openExternal).mockClear();
  jest.mocked(getAppInfo).mockReturnValue(PRODUCTION);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  closeAccount();
  jest.restoreAllMocks();
});

describe('the split\'s sale in "Wallet"', () => {
  it("makes the sale's order as its panel opens, shows its figures, and pays it in one gesture", async () => {
    await merchantDevice();
    const server = await loggedIn();
    receive(60_000n);
    receive(40_000n);
    await press("show-wallet");

    // Its panel opens by itself and makes the order at once: its rate locked (from the first
    // frame its figures show: never "expired" meanwhile), its figures exact.
    await screen.findByTestId("split-receive", {}, SLOW);
    expect(screen.queryByTestId("split-expired")).toBeNull();
    expect(screen.queryByTestId("split-renew")).toBeNull();
    expect(screen.getByTestId("split-locked")).toHaveTextContent(/Rate guaranteed until/);
    expect(screen.getByTestId("split-offer")).toHaveTextContent(
      has(`your wallet has received ${sats(100_000)}`)
    );
    expect(screen.getByTestId("split-offer")).not.toHaveTextContent(/about/);
    // The receipts as the split shares them: 80 % kept in bitcoin, 20 % to sell.
    expect(screen.getByTestId("split-kept")).toHaveTextContent(has("Kept in bitcoin (80"));
    expect(screen.getByTestId("split-kept")).toHaveTextContent(has(sats(80_000)));
    expect(screen.getByTestId("split-share")).toHaveTextContent(has("Share to sell (20"));
    expect(screen.getByTestId("split-share")).toHaveTextContent(has(sats(20_000)));
    expect(screen.getByTestId("split-receive")).toHaveTextContent(has(chf(1_664)));
    // A deferred sale names no account: it is wired later, to the
    // account as it is then.
    expect(screen.queryByTestId("split-account")).toBeNull();
    expect(screen.getByTestId("split-offer")).not.toHaveTextContent(has(maskedIban(SCENARIO_IBAN)));
    expect(screen.getByTestId("split-fee")).toHaveTextContent(has("Sale fees"));
    expect(screen.getByTestId("split-fee")).toHaveTextContent(has(sats(260)));
    expect(screen.getByTestId("split-lightning-fee")).toHaveTextContent(
      has("Lightning fees, on top")
    );
    // Its francs, the symbol first in en-CH, then its sats.
    expect(screen.getByTestId("split-lightning-fee")).toHaveTextContent(/CHF\s0\.011\ssat$/);
    // The whole share: nothing to explain.
    expect(screen.queryByTestId("split-now")).toBeNull();
    expect(screen.queryByTestId("split-limit")).toBeNull();
    expect(screen.queryByTestId("split-identify")).toBeNull();
    // The next transfer: nothing held yet at Mt Pelerin, this sale, what is left before it.
    const payout = await screen.findByTestId("split-payout", {}, SLOW);
    expect(payout).toHaveTextContent(/^Next transfer/);
    expect(payout).toHaveTextContent(has(`from ${chf(5_000)}`));
    expect(screen.getByTestId("split-payout-held")).toHaveTextContent(has(chf(0)));
    expect(screen.getByTestId("split-payout-sale")).toHaveTextContent(has(chf(1_664)));
    expect(screen.getByTestId("split-payout-left")).toHaveTextContent(
      has(`${chf(3_336)} more in sales, then it will all be wired to your bank account.`)
    );
    expect(screen.getByTestId("split-payout-gauge").props.accessibilityValue).toEqual({
      min: 0,
      max: 5_000,
      now: 1_664
    });
    expect(screen.queryByTestId("sell-deferred")).toBeNull();
    // The panel names Mt Pelerin only beside its logo.
    expect(screen.getByTestId("split-offer")).not.toHaveTextContent(/Mt Pelerin/);
    // One order, a deferred sell that carries the receipts it counted (up to the latest
    // one); nothing paid yet.
    const orders = () => server.requests.filter(({ path }) => path === "/orders/create");
    expect(orders()).toHaveLength(1);
    expect(orders()[0]?.body).toMatchObject({
      amount_in: 20_000,
      withdraw: "manual",
      oid: splitOid(getAccountSettings()!.splitSince, mockPayments[1]!.timestamp)
    });
    expect(mockBalance).toBe(10_000_000n);

    // "Sell" pays that very order: no other is made.
    expect(screen.getByTestId("split-sell")).toHaveTextContent(has(`Sell ${sats(20_000)}`));
    await press("split-sell");
    const sold = await screen.findByTestId("split-sold", {}, SLOW);
    expect(sold).toHaveTextContent(has("Sold successfully"));
    expect(sold).toHaveTextContent(has(chf(1_664)));
    expect(orders()).toHaveLength(1);
    expect(mockBalance).toBe(10_000_000n - 20_001n);
    expect(onSold).toHaveBeenCalledTimes(1);
    // What Mt Pelerin now holds for the bank account.
    expect(screen.getByTestId("split-held")).toHaveTextContent(has(chf(1_664)));

    // Closed: read again, nothing left to propose.
    await press("split-done");
    await waitFor(() => expect(screen.queryByTestId("split-sold")).toBeNull(), SLOW);
    await waitFor(() => expect(screen.queryByTestId("split-waiting")).toBeNull(), SLOW);
    expect(server.requests.filter(({ path }) => path === "/orders/create")).toHaveLength(1);
  });

  it("counts in the next transfer what Mt Pelerin holds from an earlier sale", async () => {
    await merchantDevice();
    await loggedIn();
    receive(100_000n);
    await press("show-wallet");
    await press("split-sell");
    await screen.findByTestId("split-sold", {}, SLOW);
    await press("split-done");
    await waitFor(() => expect(screen.queryByTestId("split-sold")).toBeNull(), SLOW);

    // Received since: the panel opens again, the balance read again with the first sale in it.
    receive(50_000n);
    await press("hide-wallet");
    await press("show-wallet");
    await screen.findByTestId("split-payout", {}, SLOW);
    expect(screen.getByTestId("split-share")).toHaveTextContent(has(sats(10_000)));
    expect(screen.getByTestId("split-payout-held")).toHaveTextContent(has(chf(1_664)));
    const gauge = screen.getByTestId("split-payout-gauge").props.accessibilityValue as {
      now: number;
    };
    // What is held and this sale, never more than the threshold.
    expect(gauge.now).toBeGreaterThan(1_664);
    expect(gauge.now).toBeLessThan(5_000);
    expect(screen.getByTestId("split-payout-left")).toHaveTextContent(
      has(`${chf(5_000 - gauge.now)} more in sales`)
    );
  });

  it("tells the transfer in words, without a gauge, when the balance cannot be read", async () => {
    await merchantDevice();
    const server = await loggedIn();
    // The bank account's balance, as "Sell" read it at the login: refused at the next read.
    const read = server.requests.find(({ path }) => path.endsWith("/balances"));
    server.failNext(`GET ${read!.path}`, 500);
    receive(100_000n);
    await press("show-wallet");
    await screen.findByTestId("split-locked", {}, SLOW);
    await waitFor(
      () =>
        expect(
          server.requests.filter(({ path }) => path.endsWith("/balances")).length
        ).toBeGreaterThan(0),
      SLOW
    );
    expect(await screen.findByTestId("sell-deferred", {}, SLOW)).toHaveTextContent(
      has(
        `Deferred sales are grouped and will be wired at once, as soon as they reach ${chf(5_000)}.`
      )
    );
    // Never a gauge from a balance not read: neither 0 nor a guess.
    expect(screen.queryByTestId("split-payout")).toBeNull();
  });

  it("tells what waits once its panel is closed, and does not open by itself again", async () => {
    await merchantDevice();
    await loggedIn();
    receive(100_000n);
    await press("show-wallet");
    await screen.findByTestId("split-offer", {}, SLOW);
    // Closed by its ✕ only: no "Later" under "Sell".
    await screen.findByTestId("split-sell", {}, SLOW);
    expect(screen.getByTestId("split-offer")).not.toHaveTextContent(/Later/);
    await press("sheet-close");
    await waitFor(() => expect(screen.queryByTestId("split-offer")).toBeNull(), SLOW);
    const waiting = screen.getByTestId("split-waiting");
    expect(waiting).toHaveTextContent(/Waiting to be sold/);
    expect(screen.getByTestId("split-waiting-caption")).toHaveTextContent("To confirm");
    // At the rate now (100 000 a bitcoin).
    expect(screen.getByTestId("split-waiting-amount")).toHaveTextContent(has(chf(2_000)));
    expect(screen.getByTestId("split-waiting-amount")).toHaveTextContent(has(sats(20_000)));
    // "Wallet" left and shown again: read again, its panel stays closed.
    await press("hide-wallet");
    await waitFor(() => expect(screen.queryByTestId("split-waiting")).toBeNull(), SLOW);
    await press("show-wallet");
    await ready();
    expect(screen.queryByTestId("split-offer")).toBeNull();
    // The card's gesture opens it.
    await press("split-waiting-action");
    expect(await screen.findByTestId("split-offer", {}, SLOW)).toBeTruthy();
    // New receipts: proposed by itself again.
    await press("sheet-close");
    await waitFor(() => expect(screen.queryByTestId("split-offer")).toBeNull(), SLOW);
    await press("hide-wallet");
    receive(50_000n, { timestamp: nowSeconds() - 2 });
    await press("show-wallet");
    expect(await screen.findByTestId("split-offer", {}, SLOW)).toBeTruthy();
    expect(screen.getByTestId("split-share")).toHaveTextContent(has(sats(30_000)));
  });

  it("says why less than the share is sold, and lets the merchant be identified first", async () => {
    await merchantDevice();
    // 420.01 CHF sold this month: 578.99 CHF left of the month's 999.
    const server = await loggedIn("readyWithSales");
    // Three receipts, 200 000, 400 000 and 400 000 sats to sell: the first two fit, whole.
    for (const amountSats of [1_000_000n, 2_000_000n, 2_000_000n]) receive(amountSats);
    await press("show-wallet");
    await screen.findByTestId("split-offer", {}, SLOW);
    expect(screen.getByTestId("split-share")).toHaveTextContent(has(sats(600_000)));
    expect(screen.getByTestId("split-now")).toHaveTextContent(has(sats(600_000)));
    expect(screen.getByTestId("split-limit")).toHaveTextContent(has(chf(99_900)));
    expect(screen.getByTestId("split-limit")).toHaveTextContent(has(sats(600_000)));
    // The whole share waits, under the balance.
    expect(screen.getByTestId("split-waiting-amount")).toHaveTextContent(has(sats(1_000_000)));
    // More than the transfer's threshold with what Mt Pelerin holds: the transfer is told reached.
    expect(await screen.findByTestId("split-payout-left", {}, SLOW)).toHaveTextContent(
      has("The threshold is reached: it will all be wired to your bank account.")
    );
    // Two choices: what the limits leave now, or the identity first, at Mt Pelerin's.
    expect(await screen.findByTestId("split-sell", {}, SLOW)).toHaveTextContent(
      has(`Sell ${sats(600_000)}`)
    );
    await press("split-identify");
    expect(openExternal).toHaveBeenCalledWith("https://app.mtpelerin.com");
    // The order made as the panel opened, of what the limits leave; paid by "Sell".
    expect(server.requests.filter(({ path }) => path === "/orders/create")).toHaveLength(1);
    await press("split-sell");
    await screen.findByTestId("split-sold", {}, SLOW);
    expect(mockBalance).toBe(10_000_000n - 600_001n);
  });

  it("shows the same order when opened again while its rate is locked, another once it is over", async () => {
    await merchantDevice();
    const server = await loggedIn();
    receive(100_000n);
    await press("show-wallet");
    await screen.findByTestId("split-locked", {}, SLOW);
    // The orders Mt Pelerin made (a request refused for an expired session made none).
    const orders = () => server.ordersOfUser();
    expect(orders()).toHaveLength(1);
    // Closed, then opened from the card: the same order, none made again.
    await press("sheet-close");
    await waitFor(() => expect(screen.queryByTestId("split-offer")).toBeNull(), SLOW);
    await press("split-waiting-action");
    await screen.findByTestId("split-locked", {}, SLOW);
    expect(orders()).toHaveLength(1);

    // An hour later its rate is no longer locked: "Refresh the quote" makes another.
    const start = Date.now();
    const clock = jest.spyOn(Date, "now").mockReturnValue(start + 3_600_000);
    server.now = () => start + 3_600_000;
    await press("split-sell");
    expect(await screen.findByTestId("split-expired", {}, SLOW)).toHaveTextContent(
      /The rate has expired/
    );
    expect(mockBalance).toBe(10_000_000n);
    await press("split-renew");
    await screen.findByTestId("split-locked", {}, SLOW);
    expect(orders()).toHaveLength(2);
    await press("split-sell");
    await screen.findByTestId("split-sold", {}, SLOW);
    expect(mockBalance).toBe(10_000_000n - 20_001n);
    clock.mockRestore();
  });

  it("makes no other order by itself once the passkey is dismissed near the rate's end", async () => {
    await merchantDevice();
    const server = await loggedIn();
    receive(100_000n);
    const opened = Date.now();
    await press("show-wallet");
    await screen.findByTestId("split-sell", {}, SLOW);
    const orders = () => server.ordersOfUser();
    expect(orders()).toHaveLength(1);
    // 70 s left to its rate; the passkey's prompt open 15 s, then dismissed.
    const clock = jest.spyOn(Date, "now").mockReturnValue(opened + ORDER_LOCK_MS - 70_000);
    mockConfirm = async () => {
      clock.mockReturnValue(opened + ORDER_LOCK_MS - 55_000);
      return false;
    };
    await press("split-sell");
    // The prompt answered: "Sell" is no longer busy.
    await waitFor(
      () =>
        expect(screen.getByTestId("split-sell")).toHaveProp(
          "accessibilityState",
          expect.objectContaining({ busy: false })
        ),
      SLOW
    );
    // The same order shows: none made under the merchant's finger.
    expect(orders()).toHaveLength(1);
    expect(screen.queryByTestId("split-quoting")).toBeNull();
    // "Sell" again: its rate's lock too short now, nothing paid; "Refresh the quote".
    await press("split-sell");
    await screen.findByTestId("split-renew", {}, SLOW);
    expect(orders()).toHaveLength(1);
    expect(mockBalance).toBe(10_000_000n);
    clock.mockRestore();
  });

  it("keeps the order made for what the limits leave while the rate moves, unless they leave less", async () => {
    await merchantDevice();
    // 420.01 CHF sold this month: 578.99 CHF left of the month's 999.
    const server = await loggedIn("readyWithSales");
    receive(3_430_000n);
    receive(1_000_000n);
    await press("show-wallet");
    expect(await screen.findByTestId("split-sell", {}, SLOW)).toHaveTextContent(
      has(`Sell ${sats(686_000)}`)
    );
    const creates = () => server.requests.filter(({ path }) => path === "/orders/create").length;
    expect(creates()).toBe(1);
    await press("sheet-close");

    // Back on "Wallet", the bitcoin a little cheaper: the limits still leave the same receipt (the
    // order made and unpaid counts in none). The same order shows, as it is.
    server.chfPerBtc = 84_300n;
    await press("hide-wallet");
    await press("show-wallet");
    await ready();
    await press("split-waiting-action");
    expect(await screen.findByTestId("split-sell", {}, SLOW)).toHaveTextContent(
      has(`Sell ${sats(686_000)}`)
    );
    expect(screen.getByTestId("split-now")).toHaveTextContent(has(sats(686_000)));
    expect(creates()).toBe(1);
    await press("sheet-close");

    // Dearer: the limits no longer leave that receipt whole: the merchant is identified first.
    server.chfPerBtc = 84_500n;
    await press("hide-wallet");
    await press("show-wallet");
    expect(await screen.findByTestId("split-identify-first", {}, SLOW)).toBeTruthy();
    expect(creates()).toBe(1);
  });

  it("says why Mt Pelerin refused the order, and tries again", async () => {
    await merchantDevice();
    const server = await loggedIn();
    receive(100_000n);
    server.failNext("POST /orders/create", 400);
    await press("show-wallet");
    expect(await screen.findByTestId("split-issue", {}, SLOW)).toHaveTextContent(
      /The request was refused/
    );
    expect(screen.queryByTestId("split-sell")).toBeNull();
    await press("split-retry");
    expect(await screen.findByTestId("split-sell", {}, SLOW)).toBeTruthy();
  });

  it("sells the oldest receipts the balance covers when the share was spent, and says so", async () => {
    await merchantDevice();
    await loggedIn();
    receive(25_000n);
    receive(75_000n);
    mockBalance = 6_000n;
    await press("show-wallet");
    await screen.findByTestId("split-offer", {}, SLOW);
    expect(screen.getByTestId("split-now")).toHaveTextContent(has(sats(5_000)));
    expect(screen.getByTestId("split-balance")).toHaveTextContent(has(sats(5_000)));
    expect(screen.queryByTestId("split-identify")).toBeNull();
    // Sold: the other receipt still waits, under the balance.
    await press("split-sell");
    await screen.findByTestId("split-sold", {}, SLOW);
    await press("split-done");
    await waitFor(
      () => expect(screen.getByTestId("split-waiting-amount")).toHaveTextContent(has(sats(15_000))),
      SLOW
    );
  });

  it("keeps what waits in bitcoin once confirmed, with its fee, then says so and folds", async () => {
    await merchantDevice();
    await loggedIn();
    receive(100_000n);
    mockReleaseSats = 200n;
    mockRelease.mockImplementation(async () => {
      const release = { since: 0, through: mockPayments[0]!.timestamp, at: nowSeconds() };
      await updateAccount({ splitReleases: [release] });
      return release;
    });
    await press("show-wallet");
    await screen.findByTestId("split-offer", {}, SLOW);
    await press("sheet-close");
    await waitFor(() => expect(screen.queryByTestId("split-offer")).toBeNull(), SLOW);
    await press("split-waiting-keep");
    const dialog = await screen.findByTestId("keep-in-bitcoin", {}, SLOW);
    expect(dialog).toHaveTextContent(
      has(`These ${chf(2_000)} will not be sold: they join your balance. sattle.me fee: ${chf(20)}`)
    );
    expect(dialog).toHaveTextContent(has(sats(200)));
    // Cancelled: nothing changes.
    await fireEvent.press(screen.getByText("Cancel"));
    expect(mockRelease).not.toHaveBeenCalled();
    // Refused by the relays: it still waits.
    mockRelease.mockRejectedValueOnce(new Error("Unreachable"));
    await press("split-waiting-keep");
    await press("keep-in-bitcoin-confirm");
    await waitFor(() => expect(mockRelease).toHaveBeenCalledTimes(1), SLOW);
    expect(await screen.findByTestId("split-waiting-keep", {}, SLOW)).toBeTruthy();
    expect(onSold).not.toHaveBeenCalled();

    await press("split-waiting-keep");
    await press("keep-in-bitcoin-confirm");
    expect(await screen.findByText("Kept in bitcoin", {}, SLOW)).toBeTruthy();
    expect(onSold).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByTestId("split-waiting")).toBeNull(), SLOW);
    expect(screen.queryByTestId("split-notice")).toBeNull();
  });

  it("asks for no confirmation and opens no panel once the sale is automatic", async () => {
    await merchantDevice();
    await updateAccount({ saleMode: "auto" });
    const server = await loggedIn();
    receive(100_000n);
    await press("show-wallet");
    expect(await screen.findByTestId("split-waiting-caption", {}, SLOW)).toHaveTextContent(
      "At the next unlock"
    );
    await waitFor(
      () => expect(server.requests.some(({ path }) => path === "/orders/status")).toBe(true),
      SLOW
    );
    expect(screen.queryByTestId("split-waiting-action")).toBeNull();
    expect(screen.queryByTestId("split-offer")).toBeNull();
    // The fee of keeping it, none here: not said.
    await press("split-waiting-keep");
    expect(await screen.findByTestId("keep-in-bitcoin", {}, SLOW)).not.toHaveTextContent(/fee/);
  });

  it("asks how to sell when the unlock's attempt could not, its panel closed", async () => {
    await merchantDevice();
    await loggedIn();
    receive(100_000n);
    await updateAccount({ saleMode: "unset" });
    // The background gets no connection of the wallet: the attempt is left to "Wallet"'s.
    await sellAtUnlock((await loadTerminalProfile()) as OwnerTerminalProfile);
    expect(isAutoSaleAsked()).toBe(false);
    jest.spyOn(walletAccess, "isAccountWalletOpen").mockReturnValue(true);
    await press("show-wallet");
    await waitFor(() => expect(isAutoSaleAsked()).toBe(true), SLOW);
    // One panel at a time: it comes once "Stay informed" is answered.
    await press("notifications-offer-later");
    expect(await screen.findByTestId("auto-sale", {}, SLOW)).toBeTruthy();
    await waitFor(
      () => expect(screen.getByTestId("split-waiting-action")).not.toBeDisabled(),
      SLOW
    );
    expect(screen.queryByTestId("split-offer")).toBeNull();
  });

  it("tells what waited before the split went to 100 % in bitcoin: no sale planned", async () => {
    await merchantDevice();
    fake.startScenario("ready", ADDRESS);
    await renderRouter(routes, { initialUrl: "/wallet" });
    receive(100_000n);
    await updateAccount({ bitcoinPercent: 100, payoutAccountId: null });
    await press("show-wallet");
    expect(await screen.findByTestId("split-waiting-caption", {}, SLOW)).toHaveTextContent(
      "No sale planned"
    );
    expect(screen.queryByTestId("split-waiting-action")).toBeNull();
    expect(screen.getByTestId("split-waiting-keep")).toBeTruthy();
  });

  it("takes the Lightning fees from the share when the wallet holds the share only", async () => {
    await merchantDevice(0);
    await loggedIn();
    receive(100_000n);
    mockBalance = 100_000n;
    await press("show-wallet");
    await screen.findByTestId("split-offer", {}, SLOW);
    expect(screen.getByTestId("split-sell")).toHaveTextContent(has(`Sell ${sats(99_999)}`));
    expect(screen.getByTestId("split-now")).toHaveTextContent(has(sats(99_999)));
    expect(screen.getByTestId("split-lightning-fee")).toHaveTextContent(
      has("taken from the share")
    );
    expect(screen.getByTestId("split-lightning-fee")).toHaveTextContent(/CHF\s0\.011\ssat$/);
    expect(screen.queryByTestId("split-balance")).toBeNull();
    await press("split-sell");
    await screen.findByTestId("split-sold", {}, SLOW);
    expect(mockBalance).toBe(0n);
  });

  it("invites to set the sale up when the split has a fiat share and no Mt Pelerin session", async () => {
    await merchantDevice();
    fake.startScenario("newCustomer", ADDRESS);
    await renderRouter(routes, { initialUrl: "/wallet" });
    await press("show-wallet");
    // Nothing waits yet: a notice.
    const notice = await screen.findByTestId("split-notice-text", {}, SLOW);
    expect(notice).toHaveTextContent(/Your split puts 20\s?% in CHF/);
    expect(screen.queryByTestId("split-waiting")).toBeNull();
    // A share waits: its card says it, instead of the notice.
    await press("hide-wallet");
    receive(100_000n);
    await press("show-wallet");
    await waitFor(
      () =>
        expect(screen.getByTestId("split-waiting-caption")).toHaveTextContent("Selling to set up"),
      SLOW
    );
    expect(screen.queryByTestId("split-notice")).toBeNull();
    expect(screen.queryByTestId("split-offer")).toBeNull();
    // "Set up selling" opens "Sell".
    await press("split-waiting-action");
    expect(await screen.findByTestId("sell-phone", {}, SLOW)).toBeTruthy();
  });

  it("asks nothing of Mt Pelerin for an account all in bitcoin", async () => {
    await merchantDevice(100);
    const server = fake.startScenario("ready", ADDRESS);
    await renderRouter(routes, { initialUrl: "/wallet" });
    receive(100_000n);
    await press("show-wallet");
    // Whatever it would have started has run.
    for (let turn = 0; turn < 10; turn++) await act(async () => Promise.resolve());
    expect(screen.queryByTestId("split-notice")).toBeNull();
    expect(screen.queryByTestId("split-waiting")).toBeNull();
    expect(server.requests).toHaveLength(0);
  });
});
