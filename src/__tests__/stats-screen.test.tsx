import "@/i18n";

import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";

import AppLayout from "@/app/(app)/_layout";
import PosLayout from "@/app/(app)/pos/_layout";
import AmountScreen from "@/app/(app)/pos/index";
import StatsRoute from "@/app/(app)/stats";
import WalletRoute from "@/app/(app)/wallet";
import LaunchScreen from "@/app/index";
import { DEFAULT_RELAYS } from "@/config/relays";
import { closeAccount, getAccountWalletId } from "@/features/account/session";
import { ACTIVITY_REFRESH_MS } from "@/features/activity/useActivity";
import { axisStep, labelStep } from "@/features/sales/axis";
import { axisText } from "@/features/sales/format";
import { loadSales, type Sale } from "@/features/sales/load";
import { saveAmountUnit } from "@/features/settings/amount-unit";
import { ExportError } from "@/features/wallet/export/rows";
import { signInWithPasskey } from "@/lib/breez/passkey";
import { walletSecret } from "@/lib/breez/seed";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { declareInvoice, saleRegistry, takerTag } from "@/lib/registry/registry";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { saveMerchantSettings } from "@/lib/settings/store";
import {
  deriveBusinessRegistry,
  deriveTeamKeys,
  ownerDevicesSecret,
  ownerTakerKey
} from "@/lib/team/keys";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, testBackupKey, testSeed } from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import { makeInvoice, preimagePair } from "../../jest/lightning";
import type * as RelaysFake from "../../jest/nostr-relays";

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getWalletConfig: () => ({ network: "mainnet", apiKey: "test-api-key" }),
  getBreezNetwork: () => "mainnet"
}));
// The passkey prompt is the test's; the wallet layer is the real one, over the fake SDK.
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
// The real reads, counted, and answered by a test that needs an answer of its own.
jest.mock("../features/sales/load", () => {
  const actual = jest.requireActual("../features/sales/load");
  return { ...actual, loadSales: jest.fn(actual.loadSales) };
});

const signIn = jest.mocked(signInWithPasskey);
const load = jest.mocked(loadSales);
const { loadSales: actualLoad } =
  jest.requireActual<typeof import("../features/sales/load")>("../features/sales/load");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");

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
  "(app)/wallet": WalletRoute,
  "(app)/stats": StatsRoute
};

const today = new Date();
/** Noon, `days` days ago. */
const at = (days: number) =>
  new Date(today.getFullYear(), today.getMonth(), today.getDate() - days, 12);
/** Unix seconds: today's first minute, as any sale of today is over by now. */
const TODAY = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() / 1000 + 1;
const OLD = at(40).getTime() / 1000;

/** A sale of the owner's point of sale, `minor` centimes typed, paid over Lightning. */
async function sell(n: number, sats: number, minor: number, paidAt: number) {
  const team = deriveTeamKeys(walletSecret(testSeed()));
  const { paymentHash } = preimagePair(n);
  const pr = makeInvoice({
    amountMsat: BigInt(sats) * 1000n,
    paymentHash,
    timestamp: paidAt - 60,
    expirySeconds: 600
  });
  const sale = saleRegistry(deriveBusinessRegistry(team), new Uint8Array(32).fill(n));
  await declareInvoice(
    {
      ...sale,
      taker: takerTag(ownerTakerKey(ownerDevicesSecret(team)), sale.saleKeys.nostr.publicKey)
    },
    { pr, decoded: decodeBolt11(pr)!, verifyUrl: "https://breez.tips/verify/x" },
    { fiat: { minor, digits: 2, currency: "CHF" }, note: "" }
  );
  sdk.fakeWallet.payments = [
    {
      id: `sale-${n}`,
      paymentType: sdk.PaymentType.Receive,
      status: sdk.PaymentStatus.Completed,
      amount: BigInt(sats),
      fees: BigInt(0),
      timestamp: BigInt(paidAt),
      method: sdk.PaymentMethod.Lightning,
      details: {
        tag: sdk.PaymentDetails_Tags.Lightning,
        inner: { invoice: "lnbc1", destinationPubkey: "02ab", htlcDetails: { paymentHash } }
      }
    },
    ...sdk.fakeWallet.payments
  ];
}

/** Today's sale of 17.46 CHF, and one of 60.00 CHF 40 days ago. */
async function fillWallet() {
  await sell(8, 60_000, 6000, OLD);
  await sell(7, 18_420, 1746, TODAY);
}

/** The app of a prepared device, unlocked, then on "Statistics". */
async function openStats() {
  const router = await renderRouter(routes, { initialUrl: "/" });
  await waitFor(() => expect(router.getPathname()).toBe("/pos"));
  if (mockDesktop()) {
    await fireEvent.press(screen.getByTestId("sidebar-stats"));
  } else {
    await fireEvent.press(screen.getByTestId("dock-unlock"));
    await fireEvent.press(await screen.findByTestId("dock-more"));
    await fireEvent.press(await screen.findByTestId("more-stats"));
  }
  await waitFor(() => expect(getAccountWalletId()).toBe(TEST_WALLET_ID));
  await waitFor(() => expect(router.getPathname()).toBe("/stats"));
  return router;
}

const hidden = { includeHiddenElements: true };
const totals = async (text: string | RegExp) =>
  await waitFor(() => expect(screen.getByTestId("stats-total", hidden)).toHaveTextContent(text));

async function choose(period: string) {
  await fireEvent.press(screen.getByTestId("stats-period"));
  await fireEvent.press(await screen.findByTestId(`stats-period-${period}`));
}

/** A sale as the reading gives it. */
const made = (
  minor: bigint,
  by: Sale["row"]["item"]["by"],
  source: "pos" | "link" | "page"
): Sale => ({
  row: {
    item: {
      id: `${source}-${minor}`,
      source,
      timestamp: TODAY,
      note: "",
      fiat: null,
      sats: minor * 10n,
      state: null,
      rest: null,
      by,
      payments: [],
      link: null
    },
    kind: "paid",
    sats: minor * 10n,
    feeSats: null
  },
  value: { minor, digits: 2 }
});

describe('"Statistics"', () => {
  beforeEach(async () => {
    closeAccount();
    relays.resetRelays();
    sdk.resetFakeWallet();
    mockDesktop.mockReturnValue(false);
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
    signIn
      .mockReset()
      .mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
    load.mockReset().mockImplementation(actualLoad);
    await saveAmountUnit("fiat");
    await saveMerchantSettings(TEST_WALLET_ID, settings);
    await saveTerminalProfile({
      version: 2,
      walletId: TEST_WALLET_ID,
      backupKey: testBackupKey(),
      lightningAddress: "sattleme02c6047f94@breez.tips",
      businessName: "Fine Bakery",
      currency: "CHF"
    });
  });

  it("shows today's sales first, then those of each period, each read once", async () => {
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    expect(screen.getByTestId("stats-period")).toHaveTextContent(/Today/);
    expect(screen.getByTestId("stats-count")).toHaveTextContent(/1$/);
    expect(screen.getByTestId("stats-received")).toHaveTextContent(/18,420|18’420|18'420/);
    expect(screen.getByTestId("stats-methods-lightning")).toHaveTextContent(/17\.46.*100/);
    // One seller, one origin: nothing to compare. No card taken: no word of it.
    expect(screen.queryByTestId("stats-sellers")).toBeNull();
    expect(screen.queryByTestId("stats-origins")).toBeNull();
    expect(screen.queryByTestId("stats-cards")).toBeNull();
    expect(screen.getByTestId("stats-updated")).toHaveTextContent(/^Updated at /);
    expect(load).toHaveBeenCalledTimes(1);

    for (const [period, total] of [
      ["last7", /17\.46/],
      ["last30", /17\.46/],
      ["last90", /77\.46/],
      ["last365", /77\.46/]
    ] as const) {
      await choose(period);
      await totals(total);
    }
    await waitFor(() => expect(screen.getByTestId("stats-count")).toHaveTextContent(/2$/));
    expect(load).toHaveBeenCalledTimes(5);

    // A period read already shows what was read.
    await choose("last90");
    await totals(/77\.46/);
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("reads the dates chosen once they are asked, refused out of order", async () => {
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    await fireEvent.press(screen.getByTestId("stats-period"));
    await fireEvent.press(await screen.findByTestId("stats-period-custom"));
    expect(screen.getByTestId("stats-period-custom")).toBeChecked();
    expect(screen.getByTestId("stats-period-today")).not.toBeChecked();
    const pick = async (testID: string, date: Date) =>
      await fireEvent(
        screen.getByTestId(testID),
        "valueChange",
        { nativeEvent: { timestamp: date.getTime(), utcOffset: 0 } },
        date
      );
    await pick("stats-last-picker", at(42));
    await pick("stats-first-picker", at(39));
    expect(screen.getByTestId("stats-dates-invalid")).toHaveTextContent(/“From”.*“To”/);
    expect(screen.getByTestId("stats-dates-show")).toBeDisabled();

    await pick("stats-first-picker", at(41));
    await pick("stats-last-picker", at(39));
    expect(screen.queryByTestId("stats-dates-invalid")).toBeNull();
    // Nothing is read before "Show".
    expect(load).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("stats-dates-show"));
    await totals(/60\.00/);
    expect(screen.getByTestId("stats-period")).toHaveTextContent(/Specific dates/);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("says there was no sale only once the whole period was read", async () => {
    await sell(8, 60_000, 6000, OLD);
    let answer!: () => void;
    load.mockImplementationOnce(async (...asked) => {
      await new Promise<void>((resolve) => (answer = resolve));
      return actualLoad(...asked);
    });
    await openStats();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("stats-empty")).toBeNull();
    expect(screen.queryByTestId("stats-total")).toBeNull();
    expect(await screen.findByTestId("stats-loading", hidden)).toBeTruthy();
    await act(async () => answer());
    expect(await screen.findByText("No sales over this period.")).toBeTruthy();
    expect(screen.queryByTestId("stats-total")).toBeNull();
  });

  it.each([false, true])(
    "tells when it read there was no sale, and that it reads again (computer: %s)",
    async (desktop) => {
      mockDesktop.mockReturnValue(desktop);
      await openStats();
      expect(await screen.findByTestId("stats-empty")).toBeTruthy();
      // Once: the header tells it on a computer.
      expect(screen.getAllByTestId("stats-updated")).toHaveLength(1);
      expect(screen.getByTestId("stats-updated")).toHaveTextContent(/^Updated at /);

      let answer!: () => void;
      load.mockImplementationOnce(async (...asked) => {
        await new Promise<void>((resolve) => (answer = resolve));
        return actualLoad(...asked);
      });
      await fireEvent.press(screen.getByTestId("stats-refresh"));
      expect(await screen.findByTestId("wallet-syncing", hidden)).toBeTruthy();
      expect(screen.queryByTestId("stats-updated")).toBeNull();
      expect(screen.getByTestId("stats-empty")).toBeTruthy();
      await act(async () => answer());
      expect(await screen.findByTestId("stats-updated")).toBeTruthy();
    }
  );

  it("shows a failed read with no figure, then reads again when asked", async () => {
    await fillWallet();
    load.mockRejectedValueOnce(new ExportError("unread"));
    await openStats();
    expect(await screen.findByTestId("stats-failed")).toBeTruthy();
    expect(screen.queryByTestId("stats-total")).toBeNull();
    expect(screen.queryByTestId("stats-empty")).toBeNull();
    await fireEvent.press(screen.getByTestId("stats-retry"));
    await totals(/17\.46/);
    expect(screen.queryByTestId("stats-failed")).toBeNull();
  });

  it("keeps the figures read before when they cannot be read again, and says so", async () => {
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    load.mockRejectedValueOnce(new ExportError("unread"));
    await fireEvent.press(screen.getByTestId("stats-refresh"));
    expect(await screen.findByTestId("stats-stale")).toHaveTextContent(
      /the figures shown are from \d/
    );
    await totals(/17\.46/);
    await fireEvent.press(screen.getByTestId("stats-stale-retry"));
    await waitFor(() => expect(screen.queryByTestId("stats-stale")).toBeNull());
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("reads a short period again by itself when shown again, never a long one", async () => {
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    const leaveAndComeBack = async () => {
      await fireEvent.press(screen.getByTestId("dock-slot-0"));
      await fireEvent.press(screen.getByTestId("dock-more"));
      await fireEvent.press(await screen.findByTestId("more-stats"));
      await totals(/\.46/);
    };
    // Read moments ago: not again.
    await leaveAndComeBack();
    expect(load).toHaveBeenCalledTimes(1);

    const now = Date.now();
    const clock = jest.spyOn(Date, "now").mockImplementation(() => now + ACTIVITY_REFRESH_MS + 1);
    await leaveAndComeBack();
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await choose("last90");
    await totals(/77\.46/);
    expect(load).toHaveBeenCalledTimes(3);
    clock.mockImplementation(() => now + 3 * ACTIVITY_REFRESH_MS);
    await leaveAndComeBack();
    await act(async () => undefined);
    expect(load).toHaveBeenCalledTimes(3);
    clock.mockRestore();
  });

  it('masks every amount with "Discreet", not the counts nor the shares', async () => {
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    const shown = () => within(screen.getByTestId("stats-results")).queryAllByText(/17\.46/);
    expect(shown().length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByTestId("stats-discreet"));
    expect(shown()).toHaveLength(0);
    expect(screen.getByTestId("stats-discreet")).toBeChecked();
    expect(screen.getByTestId("stats-count")).toHaveTextContent(/1$/);
    expect(screen.getByTestId("stats-methods-lightning")).toHaveTextContent(/100/);
    for (const bar of within(screen.getByTestId("stats-chart")).getAllByRole("button")) {
      expect(bar.props.accessibilityLabel).toMatch(/Amount hidden/);
    }
    await fireEvent.press(screen.getByTestId("stats-discreet"));
    expect(shown().length).toBeGreaterThan(0);
  });

  it("tells a bar's sales in place of the total while it is chosen, on a phone", async () => {
    await fillWallet();
    await openStats();
    await choose("last7");
    await waitFor(() =>
      expect(within(screen.getByTestId("stats-chart")).getAllByRole("button")).toHaveLength(7)
    );
    await fireEvent.press(screen.getByTestId("stats-bar-0"));
    expect(screen.getByTestId("stats-total")).toHaveTextContent(/0\.00.*0 sales/);
    await fireEvent.press(screen.getByTestId("stats-bar-6"));
    expect(screen.getByTestId("stats-total")).toHaveTextContent(/17\.46.*1 sale/);
    // Beside the bars, or on the same one: the total again.
    await fireEvent.press(screen.getByTestId("stats-beside"));
    expect(screen.getByTestId("stats-total")).toHaveTextContent(/^Total sales/);
  });

  it("writes sats first when they are shown first, their value beside", async () => {
    await saveAmountUnit("sats");
    await fillWallet();
    await openStats();
    await totals(/18.420/);
    expect(screen.getByTestId("stats-received")).toHaveTextContent(/Value in CHF.*17\.46/);
  });

  it("compares sellers and origins, tells the cards apart and what has no value", async () => {
    load.mockResolvedValue({
      sales: [
        made(6000n, { kind: "you" }, "pos"),
        made(3000n, { kind: "member", id: "a".repeat(32), name: "Alice" }, "link")
      ],
      cardSales: [
        { minor: 1250, digits: 2, currency: "CHF" },
        { minor: 900, digits: 2, currency: "EUR" }
      ],
      readAt: TODAY
    });
    await openStats();
    await totals(/90\.00/);
    expect(within(screen.getByTestId("stats-sellers")).getByText("Alice")).toBeTruthy();
    expect(screen.getByTestId("stats-sellers-you")).toHaveTextContent(/60\.00.*67/);
    expect(screen.getByTestId("stats-origins-link")).toHaveTextContent(/Invoices.*30\.00.*33/);
    // Each currency on its own, out of the total.
    expect(screen.getByTestId("stats-cards")).toHaveTextContent(/12\.50.*9\.00.*2 sales/);

    load.mockResolvedValue({
      sales: [made(6000n, { kind: "you" }, "pos"), { ...made(1n, null, "pos"), value: null }],
      cardSales: [],
      readAt: TODAY
    });
    await fireEvent.press(screen.getByTestId("stats-refresh"));
    // A sale without a value: the whole in sats, never a total that leaves it out.
    expect(await screen.findByTestId("stats-unvalued")).toHaveTextContent(/value of 1 sale /);
    await totals(/60.010/);
    expect(screen.queryByTestId("stats-received")).toBeNull();
  });

  it("tells the payment pages' sales on a line of their own", async () => {
    load.mockResolvedValue({
      sales: [
        made(6000n, { kind: "you" }, "pos"),
        made(3000n, { kind: "page", id: "a1".repeat(16), name: "Workshop" }, "page")
      ],
      cardSales: [],
      readAt: TODAY
    });
    await openStats();
    await totals(/90\.00/);
    expect(screen.getByTestId("stats-origins-page")).toHaveTextContent(/Payment pages.*30\.00.*33/);
    expect(screen.getByTestId("stats-sellers-you")).toHaveTextContent(/60\.00.*67/);
    expect(screen.getByTestId("stats-sellers-integrations")).toHaveTextContent(/30\.00.*33/);
  });

  it("shows its header, tiles and breakdowns on a computer, a bar's details over it", async () => {
    mockDesktop.mockReturnValue(true);
    await fillWallet();
    await openStats();
    await totals(/17\.46/);
    expect(screen.getByRole("header", { name: "Statistics" })).toBeTruthy();
    await choose("last90");
    await totals(/77\.46/);
    expect(screen.queryByTestId("stats-tooltip")).toBeNull();
    const bars = within(screen.getByTestId("stats-chart")).getAllByRole("button");
    await fireEvent(bars[bars.length - 1]!, "hoverIn");
    expect(screen.getByTestId("stats-tooltip", hidden)).toHaveTextContent(/17\.46.*1 sale/);
    // The total stays.
    await totals(/77\.46/);
    await fireEvent(bars[bars.length - 1]!, "hoverOut");
    expect(screen.queryByTestId("stats-tooltip", hidden)).toBeNull();
    // Touched, on a tablet: until a touch beside it.
    await fireEvent.press(bars[bars.length - 1]!);
    expect(screen.getByTestId("stats-tooltip", hidden)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("stats-beside"));
    expect(screen.queryByTestId("stats-tooltip", hidden)).toBeNull();
  });
});

describe("the chart's axis", () => {
  it("steps by 1, 2, 2.5 or 5 times a power of ten, three steps reaching the highest cell", () => {
    for (const [max, step] of [
      [0n, 1n],
      [3n, 1n],
      [4n, 2n],
      [7n, 5n],
      [60n, 20n],
      [61n, 25n],
      [12_450n, 5000n],
      [3n * 10n ** 20n, 10n ** 20n]
    ] as const) {
      expect([max, axisStep(max)]).toEqual([max, step]);
    }
  });

  it("writes as many dates as the width holds", () => {
    expect(labelStep("hour", 24, true)).toBe(3);
    expect(labelStep("hour", 24, false)).toBe(6);
    expect(labelStep("day", 30, true)).toBe(5);
    expect(labelStep("day", 30, false)).toBe(10);
    expect(labelStep("month", 13, false)).toBe(3);
    // Past the usual steps: still no more than the width holds.
    expect(labelStep("year", 200, false)).toBe(40);
  });

  it("writes the hours without the zero some locales put first", () => {
    const hour = (value: number, languageTag: string) =>
      axisText({ first: "2026-12-10", last: "2026-12-10", hour: value }, "hour", languageTag);
    expect(hour(0, "fr-CH")).toMatch(/^0\sh$/);
    expect(hour(9, "fr-CH")).toMatch(/^9\sh$/);
    expect(hour(10, "fr-CH")).toMatch(/^10\sh$/);
    expect(hour(14, "en-US")).toMatch(/^2\sPM$/);
  });
});
