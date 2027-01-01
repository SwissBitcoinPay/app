import "@/i18n";

import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";

import AppLayout from "@/app/(app)/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import PosLayout from "@/app/(app)/pos/_layout";
import WalletRoute from "@/app/(app)/wallet";
import WalletLayout from "@/app/(app)/wallet/_layout";
import FeesRoute from "@/app/(app)/wallet/fees";
import LaunchScreen from "@/app/index";
import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountWalletId } from "@/features/account/session";
import { markNotificationsOffered } from "@/features/notification-offer/offer";
import { saveAmountUnit } from "@/features/settings/amount-unit";
import { saveDiscreet } from "@/features/wallet/discreet-store";
import { WALLET_SYNC_LATE_MS } from "@/features/wallet/useWalletData";
import { signInWithPasskey } from "@/lib/breez/passkey";
import { pointHourOf } from "@/lib/rates/sources";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { saveMerchantSettings } from "@/lib/settings/store";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, testBackupKey, testSeed } from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import { setCoingeckoPrice } from "../../jest/coingecko";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * The fees received on sattle.me's own account: out of "Wallet"'s list, on their own screen
 * (FeesReceivedScreen), by month. The real wallet layer over the fake SDK. Fictitious amounts.
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getWalletConfig: () => ({ network: "mainnet", apiKey: "test-api-key" }),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));
jest.mock("../features/terminal/useRate", () => ({
  useRate: () => ({ rate: 100000, loading: false, current: () => 100000 })
}));
const mockDesktop = jest.fn(() => false);
jest.mock("@/components/layout/useIsDesktop", () => ({
  ...jest.requireActual("@/components/layout/useIsDesktop"),
  useIsDesktop: () => mockDesktop()
}));

const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

const OWN_ADDRESS = sdk.fakeSparkAddress(sdk.FAKE_IDENTITY_PUBKEY);
const NOTE = "Frais sattle.me";
/** 12 June 2027, 09:30 (UTC, the tests' time zone). */
const NOW = Date.UTC(2027, 5, 12, 9, 30);
const at = (month: number, day: number, hour = 12, minute = 0) =>
  Date.UTC(2027, month - 1, day, hour, minute) / 1000;

const settings: MerchantSettings = {
  version: 27,
  supportEmail: "",
  supportWebsite: "",
  formerSplits: [],
  saleMode: "auto",
  splitReleases: [],
  withCards: false,
  memberships: [],
  bankCard: null,
  bankCardLinks: false,
  domain: null,
  fullLogo: null,
  fullLogoOnDark: null,
  passkeyUserHandle: null,
  recoveryCheck: { verifiedAt: null, dueSince: null },
  bitcoinNode: null,
  productLookup: true,
  splitSince: 1790000000,
  legacyTransfers: [],
  businessAddress: null,
  companyNumber: "",
  vatNumber: "",
  vatRate: null,
  onchainTolerance: 0,
  formerAddressMetadata: [],
  updatedAt: 1790000000,
  signUp: "done",
  businessName: "Fine Bakery",
  usage: "merchant",
  bitcoinPercent: 100,
  payoutCurrency: "CHF",
  displayCurrency: "CHF",
  detectedCountry: "CH",
  payoutAccountId: null,
  onchainPayments: true,
  relays: [...DEFAULT_RELAYS],
  devices: [],
  logo: null
};

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": PosLayout,
  "(app)/pos/index": AmountScreen,
  "(app)/wallet/_layout": WalletLayout,
  "(app)/wallet/index": WalletRoute,
  "(app)/wallet/fees": FeesRoute
};

/** Payments received, priced at 100 000 CHF but those of `unpriced`. */
function receive(
  payments: readonly [id: string, sats: bigint, at: number, note?: string][],
  unpriced: readonly string[] = []
) {
  sdk.fakeWallet.balanceSats = 1_000_000n;
  sdk.fakeWallet.payments = payments
    .map(([id, sats, time, note]) => sdk.sparkReceipt(id, sats, time, note))
    .sort((a, b) => Number((b.timestamp as bigint) - (a.timestamp as bigint)));
  for (const [id, , time] of payments) {
    if (!unpriced.includes(id)) setCoingeckoPrice("CHF", pointHourOf(time), 100_000);
  }
}

/** Two transfers in June, 57 in May, one in April, one in February, and another movement. */
function receiveFees() {
  receive([
    ["june-2", 22_526n, at(6, 12, 9, 12), NOTE],
    ["tip", 5_000n, at(6, 10), "Tip"],
    ["june-1", 8_579n, at(6, 11, 22, 31), NOTE],
    ...Array.from({ length: 57 }, (_, n): [string, bigint, number, string] => [
      `may-${n + 1}`,
      1_000n,
      at(5, 1, 0, n),
      NOTE
    ]),
    ["april", 4_000n, at(4, 30, 18, 5), NOTE],
    ["february", 6_000n, at(2, 1, 8, 16), NOTE]
  ]);
}

/** The app of a prepared device, unlocked, then on "Wallet". */
async function openWallet() {
  await saveTerminalProfile({
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: testBackupKey(),
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: "Fine Bakery",
    currency: "CHF"
  });
  const router = await renderRouter(routes, { initialUrl: "/" });
  await waitFor(() => expect(router.getPathname()).toBe("/pos"));
  await fireEvent.press(screen.getByTestId(mockDesktop() ? "sidebar-wallet" : "dock-unlock"));
  await waitFor(() => expect(getAccountWalletId()).toBe(TEST_WALLET_ID));
  if (!mockDesktop()) await fireEvent.press(await screen.findByLabelText("Wallet"));
  await waitFor(() => expect(router.getPathname()).toBe("/wallet"));
  return router;
}

/** The fees' screen, opened with its icon. */
async function openFees() {
  const router = await openWallet();
  await fireEvent.press(await screen.findByTestId("wallet-fees-open"));
  await waitFor(() => expect(router.getPathname()).toBe("/wallet/fees"));
  return router;
}

const month = (key: string) => within(screen.getByTestId(`fees-received-${key}`));
const total = (key: string) => within(screen.getByTestId(`fees-received-${key}-total`));
const rows = (key: string) => month(key).getAllByTestId(/^fees-received-row-/);

jest.setTimeout(20_000);

beforeEach(async () => {
  jest.useFakeTimers({ now: NOW, advanceTimers: true });
  process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = OWN_ADDRESS;
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  await markNotificationsOffered(0);
  closeAccount();
  relays.resetRelays();
  mockDesktop.mockReturnValue(false);
  jest
    .mocked(signInWithPasskey)
    .mockReset()
    .mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
  await saveMerchantSettings(TEST_WALLET_ID, settings);
});

afterEach(() => {
  jest.useRealTimers();
  delete process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS;
});

describe('"Wallet"', () => {
  it("leaves the fees received out of its list, its day's net the other movements'", async () => {
    receiveFees();
    await openWallet();
    expect(await screen.findByText("Tip")).toBeTruthy();
    expect(await screen.findByTestId("wallet-fees-open")).toBeTruthy();
    expect(screen.getByLabelText("sattle.me fees")).toBeTruthy();
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.getAllByTestId(/^activity-row-/)).toHaveLength(1);
  });

  it("lists them as any transfer on another account, without the icon", async () => {
    process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS = `spark1${"03".repeat(33)}`;
    receive([["june-2", 22_526n, at(6, 12, 9, 12), NOTE]]);
    const router = await openWallet();
    expect(await screen.findByText(NOTE)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("wallet-syncing")).toBeNull());
    expect(screen.queryByTestId("wallet-fees-open")).toBeNull();

    // Its address opened all the same: back to "Wallet".
    await act(async () => jest.requireActual("expo-router").router.push("/wallet/fees"));
    await waitFor(() => expect(router.getPathname()).toBe("/wallet"));
    expect(screen.queryByTestId("fees-received")).toBeNull();
  });
});

describe('"sattle.me fees"', () => {
  it("shows each month's transfers and their total, more of them and earlier months when asked", async () => {
    receiveFees();
    const router = await openFees();
    await screen.findByTestId("fees-received");
    expect(month("2027-6").getByText("June 2027")).toBeTruthy();
    expect(month("2027-6").getByText("2 transfers")).toBeTruthy();
    await waitFor(() => expect(total("2027-6").getByText("CHF 31.11")).toBeTruthy());
    expect(total("2027-6").getByText("31'105 sats")).toBeTruthy();
    const [first, second] = rows("2027-6");
    expect(within(first!).getByText("Today · 09:12")).toBeTruthy();
    expect(within(first!).getByText("CHF 22.53")).toBeTruthy();
    expect(within(first!).getByText("22'526 sats")).toBeTruthy();
    expect(within(second!).getByText("Yesterday · 22:31")).toBeTruthy();
    expect(screen.queryByTestId("fees-received-2027-6-more")).toBeNull();
    // One transfer.
    expect(month("2027-4").getByText("1 transfer")).toBeTruthy();

    // Five at first, then fifty more, then all.
    expect(month("2027-5").getByText("57 transfers")).toBeTruthy();
    expect(rows("2027-5")).toHaveLength(5);
    await fireEvent.press(screen.getByTestId("fees-received-2027-5-more"));
    expect(rows("2027-5")).toHaveLength(55);
    await fireEvent.press(screen.getByTestId("fees-received-2027-5-more"));
    expect(rows("2027-5")).toHaveLength(57);
    expect(screen.queryByTestId("fees-received-2027-5-more")).toBeNull();

    // Three months at first; none is left before the next three.
    expect(screen.queryByTestId("fees-received-2027-2")).toBeNull();
    await fireEvent.press(screen.getByText("Earlier months"));
    expect(await screen.findByTestId("fees-received-2027-2")).toBeTruthy();
    expect(screen.queryByTestId("fees-received-older")).toBeNull();
    expect(rows("2027-5")).toHaveLength(57);

    await fireEvent.press(screen.getByTestId("fees-received-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/wallet"));
  });

  it("tells a transfer without its rate, and its month's total, in sats alone", async () => {
    receive(
      [
        ["a", 1_000n, at(6, 2), NOTE],
        ["b", 2_000n, at(6, 5), NOTE],
        ["c", 3_000n, at(5, 5), NOTE]
      ],
      ["b"]
    );
    await openFees();
    await waitFor(() => expect(month("2027-5").getAllByText("CHF 3.00")).toHaveLength(2));
    expect(total("2027-6").getByText("3'000 sats")).toBeTruthy();
    expect(total("2027-6").queryByText(/CHF/)).toBeNull();
    const [unpriced, priced] = rows("2027-6");
    expect(within(unpriced!).queryByText(/CHF/)).toBeNull();
    expect(within(priced!).getByText("CHF 1.00")).toBeTruthy();
  });

  it("writes the sats first when chosen, and hides its amounts in the discreet mode", async () => {
    receiveFees();
    await saveAmountUnit("sats");
    await saveDiscreet(true);
    await openFees();
    await screen.findByTestId("fees-received");
    await waitFor(() =>
      expect(
        total("2027-6")
          .getAllByText(/CHF|sats/, { includeHiddenElements: true })
          .map((text) => text.props.children)
      ).toEqual(["31'105 sats", expect.stringMatching(/^CHF.31\.11$/)])
    );
    expect(total("2027-6").queryByText(/CHF|sats/)).toBeNull();
    expect(within(rows("2027-6")[0]!).queryByText(/CHF|sats/)).toBeNull();
    expect(total("2027-6").getAllByLabelText("Amount hidden")).toHaveLength(2);
    // Never what is no amount.
    expect(month("2027-6").getByText("2 transfers")).toBeTruthy();
    await saveAmountUnit("fiat");
    await saveDiscreet(false);
  });

  it("shows on a computer in tables, under the way back to the wallet", async () => {
    mockDesktop.mockReturnValue(true);
    receiveFees();
    const router = await openFees();
    await screen.findByTestId("fees-received");
    expect(month("2027-6").getByText("Date and time")).toBeTruthy();
    expect(month("2027-6").getByText("Amount")).toBeTruthy();
    expect(rows("2027-5")).toHaveLength(5);
    expect(screen.getByText(" · sattle.me fees")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("fees-received-back"));
    await waitFor(() => expect(router.getPathname()).toBe("/wallet"));
  });

  it("says that none was received only once the wallet is synced", async () => {
    receive([["tip", 5_000n, at(6, 10), "Tip"]]);
    const router = await openWallet();
    await screen.findByTestId("wallet-fees-open");
    const release = sdk.holdFirstSync();
    await fireEvent.press(screen.getByTestId("wallet-fees-open"));
    await waitFor(() => expect(router.getPathname()).toBe("/wallet/fees"));
    expect(await screen.findByText("Reading the fees received…")).toBeTruthy();
    expect(screen.queryByTestId("fees-received-empty")).toBeNull();
    await act(async () => release());
    expect(await screen.findByText("No fees received yet.")).toBeTruthy();
    expect(screen.queryByTestId("fees-received-older")).toBeNull();
  });

  it("says when they could not be read, and reads them once asked again", async () => {
    receiveFees();
    await openWallet();
    await screen.findByTestId("wallet-fees-open");
    sdk.setSparkReachable(false);
    await fireEvent.press(screen.getByTestId("wallet-fees-open"));
    await screen.findByText("Reading the fees received…");
    await act(() => jest.advanceTimersByTimeAsync(WALLET_SYNC_LATE_MS));
    expect(
      within(await screen.findByTestId("fees-received-failed")).getByText(
        "The fees received could not be read. Check your internet connection, then try again."
      )
    ).toBeTruthy();
    // Never this device's copy: newer ones may be missing.
    expect(screen.queryByTestId("fees-received")).toBeNull();
    sdk.setSparkReachable(true);
    await fireEvent.press(screen.getByTestId("fees-received-retry"));
    expect(await screen.findByTestId("fees-received")).toBeTruthy();
  });
});
