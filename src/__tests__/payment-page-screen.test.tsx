import "@/i18n";

import { router } from "expo-router";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";

import LaunchScreen from "@/app/index";
import PaymentLinkScreen from "@/app/pay";
import type { RateState } from "@/features/terminal/useRate";
import { DEFAULT_RELAYS } from "@/config/relays";
import { resetExplorerFailures } from "@/features/onchain/explorer";
import { resetPayRequests } from "@/features/terminal/invoice";
import { publishToRelays } from "@/lib/nostr/pool";
import { copyText, replaceFragment } from "@/lib/payment-link/device";
import { fetchPaymentLink, parsePaymentLinkFragment } from "@/lib/payment-link/link";
import {
  derivePageKeys,
  pageEvent,
  pageLinkUrl,
  removedPage,
  type ActivePage
} from "@/lib/payment-link/page";
import { pageLotEvent } from "@/lib/payment-link/page-lot";
import {
  deriveLinkOwner,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveTeamKeys
} from "@/lib/team/keys";

import { taprootAddress } from "../../jest/bitcoin";
import { lightningAddresses } from "../../jest/breez-sdk";
import { breezTips, serveBreezTips } from "../../jest/breez-tips";
import type * as MempoolFake from "../../jest/mempool";
import type * as RelaysFake from "../../jest/nostr-relays";

/*
 * A payment page on its customer's device: the amount typed or the page's price, the sale made and
 * followed in its place, and what shows when the page takes no payment.
 */

jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
jest.mock("../lib/payment-link/device", () => ({
  ...jest.requireActual("../lib/payment-link/device"),
  canCopyText: () => true,
  copyText: jest.fn(async () => undefined),
  replaceFragment: jest.fn()
}));
/** The price of every hour (src/lib/rates/ is tested on its own); undefined: none is known. */
let mockRate: number | undefined;
const mockSources = () =>
  jest.requireActual<typeof import("../lib/rates/sources")>("../lib/rates/sources");
jest.mock("../features/terminal/useRate", () => ({
  useRate: (): RateState => ({
    rate: mockRate,
    hour:
      mockRate === undefined ? undefined : mockSources().pointHourOf(Math.floor(Date.now() / 1000)),
    loading: false,
    current: () => mockRate
  })
}));
jest.mock("../lib/rates/sources", () => ({
  ...jest.requireActual("../lib/rates/sources"),
  fetchHourPoint: async () => mockRate,
  fetchHourPoints: async (_currency: string, from: number, to: number) => {
    const points = new Map<number, number>();
    for (let hour = from; hour <= to; hour += 3600) points.set(hour, mockRate!);
    return points;
  }
}));
// The code's content, readable: the plate draws it as squares.
jest.mock("@/components/ui/QrPlate", () => {
  /* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories are synchronous */
  const { createElement } = require("react") as typeof import("react");
  const { Text } = require("react-native") as typeof import("react-native");
  /* eslint-enable @typescript-eslint/no-require-imports */
  return {
    QrPlate: ({ value }: { value: string }) => createElement(Text, { testID: "qr-value" }, value)
  };
});

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const mempool = jest.requireMock<typeof MempoolFake>("../lib/onchain/esplora");
const { extra } = jest.requireMock<{
  default: { expoConfig: { extra: Record<string, unknown> } };
}>("expo-constants").default.expoConfig;

const ORIGIN = "https://web.example";
const team = deriveTeamKeys(new Uint8Array(32).fill(5));
const KEY = new Uint8Array(32).fill(9);
const keys = derivePageKeys(KEY);
const url = pageLinkUrl(ORIGIN, { team: team.publicKey, key: KEY, relays: DEFAULT_RELAYS });
const PAGE = url.slice(url.indexOf("#"));
const ADDRESS = taprootAddress(1);
const call = { relays: DEFAULT_RELAYS, channel: "anonymous", timeoutMs: 1000 } as const;
const now = () => Math.floor(Date.now() / 1000);
const WAIT = { timeout: 6000 };

const page: ActivePage = {
  version: 1,
  status: "active",
  label: "Workshop",
  businessName: "Atelier Lumen",
  lightningAddress: "lumen@breez.tips",
  currency: "CHF",
  digits: 2,
  amount: null,
  registryKey: Buffer.from(deriveRegistryKey(team)).toString("hex"),
  registryReader: deriveRegistryReader(team).publicKey,
  linkOwner: deriveLinkOwner(team).publicKey,
  relays: [...DEFAULT_RELAYS],
  updatedAt: 1_790_000_000
};

const publishPage = (change: Partial<ActivePage> = {}) =>
  publishToRelays(pageEvent(team, keys, { ...page, ...change }), call);
const publishLot = () =>
  publishToRelays(
    pageLotEvent(team, keys, { addresses: [ADDRESS], tags: ["0a".repeat(8)], updatedAt: now() }),
    call
  );

const open = (fragment = PAGE) =>
  renderRouter({ index: LaunchScreen, pay: PaymentLinkScreen }, { initialUrl: `/pay${fragment}` });
const type = async (...digits: string[]) => {
  for (const digit of digits) await fireEvent.press(screen.getByTestId(`key-${digit}`));
};
const payButton = () => screen.getByTestId("page-pay");
/** The links of the sales made, as the address bar was given them. */
const sales = () => jest.mocked(replaceFragment).mock.calls.map(([fragment]) => fragment);
/** As the browser does: the address is the sale's from then on. */
const followAddress = () =>
  jest
    .mocked(replaceFragment)
    .mockImplementation((fragment) => router.setParams({ "#": fragment.slice(1) }));
async function saleOf(fragment: string) {
  const found = await fetchPaymentLink(parsePaymentLinkFragment(fragment)!, "bc");
  if (found.status !== "found") throw new Error(`Link ${found.status}`);
  return found.value.sale;
}

jest.setTimeout(30_000);

beforeEach(() => {
  mockRate = 50_000;
  extra.webAppOrigin = ORIGIN;
  relays.resetRelays();
  mempool.resetMempool();
  resetExplorerFailures();
  resetPayRequests();
  serveBreezTips();
  lightningAddresses.clear();
  lightningAddresses.set("lumen", "Atelier Lumen");
  jest.mocked(replaceFragment).mockReset();
  jest.mocked(copyText).mockClear();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  delete extra.webAppOrigin;
});

describe("a payment page", () => {
  it("makes the sale of the amount typed, with the message, then shows its code", async () => {
    await publishPage();
    followAddress();
    await open();
    expect(await screen.findByTestId("payment-page-form", {}, WAIT)).toBeTruthy();
    expect(screen.getByText("Atelier Lumen")).toBeTruthy();
    // The name its merchant gave the page is the merchant's.
    expect(screen.queryByText("Workshop")).toBeNull();
    expect(payButton()).toBeDisabled();
    await type("2", "5", "0", "0");
    expect(screen.getByLabelText(/^50.000 sats$/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("add-note"));
    await fireEvent.changeText(screen.getByTestId("note-field"), "Order 1042");
    await fireEvent.press(payButton());
    expect(await screen.findByTestId("qr-value", {}, WAIT)).toBeTruthy();
    expect(sales()).toHaveLength(1);
    expect(await saleOf(sales()[0]!)).toMatchObject({
      fiat: { minor: 2500, digits: 2, currency: "CHF" },
      note: "Order 1042"
    });
    await waitFor(() => expect(screen.queryByTestId("payment-page-form")).toBeNull(), WAIT);
    expect(screen.getByText("Order 1042")).toBeTruthy();
    expect(screen.getAllByText("Atelier Lumen")).toHaveLength(1);
  });

  it("has its price and no keypad when its merchant fixed one", async () => {
    await publishPage({ amount: 2500 });
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    expect(screen.queryByTestId("key-1")).toBeNull();
    await fireEvent.press(payButton());
    await waitFor(() => expect(sales()).toHaveLength(1), WAIT);
    expect((await saleOf(sales()[0]!)).fiat.minor).toBe(2500);
  });

  it("shows its business's contact, before the sale and with its code", async () => {
    await publishPage({
      amount: 2500,
      supportEmail: "contact@maboutique.ch",
      supportWebsite: "https://maboutique.ch/aide"
    });
    followAddress();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    const shown = () => {
      expect(screen.getAllByText("Any questions? Contact Atelier Lumen")).toHaveLength(1);
      expect(screen.getByText("contact@maboutique.ch")).toBeTruthy();
      expect(screen.getByText("maboutique.ch")).toBeTruthy();
    };
    shown();
    await fireEvent.press(payButton());
    expect(await screen.findByTestId("qr-value", {}, WAIT)).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("payment-page-form")).toBeNull(), WAIT);
    shown();
    // The sale's link says it too, for its receipt.
    expect((await saleOf(sales()[0]!)).contact).toEqual({
      email: "contact@maboutique.ch",
      website: { url: "https://maboutique.ch/aide", host: "maboutique.ch" }
    });
  });

  it("shows no contact when its record names none valid", async () => {
    await publishPage({ supportWebsite: "javascript:alert(1)" });
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    expect(screen.queryByTestId("business-contact")).toBeNull();
  });

  it("makes one sale of two taps", async () => {
    await publishPage();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    await type("2", "5", "0", "0");
    const button = payButton();
    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
    });
    await screen.findByTestId("qr-value", {}, WAIT);
    expect(sales()).toHaveLength(1);
  });

  it("tells the least amount, and the most when no address is free", async () => {
    breezTips.minSendableMsat = 2_000_000;
    await publishPage();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    await type("9", "9");
    expect(await screen.findByText(/^The minimum amount is .*1\.00/, {}, WAIT)).toBeTruthy();
    expect(payButton()).toBeDisabled();
    await type("0", "0", "0", "0", "0");
    expect(screen.queryByTestId("page-amount-error")).toBeNull();
    await fireEvent.press(payButton());
    expect(
      await screen.findByText(/^Amount too high for now: .*50[,’']000\.00/, {}, WAIT)
    ).toBeTruthy();
    expect(payButton()).toBeDisabled();
    expect(sales()).toEqual([]);
    await type("del");
    expect(payButton()).toBeEnabled();
  });

  it("keeps the amount and the message when the sale could not be made", async () => {
    await publishPage();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    await type("2", "5", "0", "0");
    for (const relay of DEFAULT_RELAYS) relays.readOnly.add(relay);
    await fireEvent.press(payButton());
    expect(await screen.findByTestId("page-pay-error", {}, WAIT)).toBeTruthy();
    expect(sales()).toEqual([]);
    relays.readOnly.clear();
    await fireEvent.press(payButton());
    await waitFor(() => expect(sales()).toHaveLength(1), WAIT);
    expect((await saleOf(sales()[0]!)).fiat.minor).toBe(2500);
  });

  it("takes no payment without the rate of the hour", async () => {
    mockRate = undefined;
    await publishPage({ amount: 2500 });
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    expect(screen.getByTestId("page-amount-error")).toBeTruthy();
    expect(payButton()).toBeDisabled();
  });

  it("gives the sale's link as the receipt, never its own", async () => {
    await publishPage({ amount: 2500 });
    await publishLot();
    followAddress();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    await fireEvent.press(payButton());
    await screen.findByTestId("qr-value", {}, WAIT);
    expect((await saleOf(sales()[0]!)).onchainAddress).toBe(ADDRESS);
    await act(async () => void mempool.pay(ADDRESS, 50_000n));
    await fireEvent.press(await screen.findByTestId("receipt-link", {}, WAIT));
    expect(copyText).toHaveBeenCalledWith(`${ORIGIN}/pay${sales()[0]}`);
    expect(await screen.findByText("Link copied")).toBeTruthy();
  });

  it("starts afresh when its link is opened again after a sale", async () => {
    await publishPage();
    followAddress();
    await open();
    await screen.findByTestId("payment-page-form", {}, WAIT);
    await type("2", "5", "0", "0");
    await fireEvent.press(payButton());
    await screen.findByTestId("qr-value", {}, WAIT);
    await waitFor(() => expect(screen.queryByTestId("payment-page-form")).toBeNull(), WAIT);
    await act(async () => router.setParams({ "#": PAGE.slice(1) }));
    expect(await screen.findByTestId("payment-page-form", {}, WAIT)).toBeTruthy();
    expect(screen.queryByTestId("qr-value")).toBeNull();
    expect(payButton()).toBeDisabled();
  });
});

describe("a payment page that takes no payment", () => {
  it("removed, says whose it was", async () => {
    const removed = removedPage({ ...page, supportEmail: "contact@maboutique.ch" }, now());
    await publishToRelays(pageEvent(team, keys, removed), call);
    await open();
    expect(await screen.findByText("This page is no longer active", {}, WAIT)).toBeTruthy();
    expect(screen.getByTestId("contact-email")).toBeTruthy();
    expect(screen.getByText("Atelier Lumen")).toBeTruthy();
    expect(screen.queryByTestId("payment-page-form")).toBeNull();
  });

  it("says so while its business's payments are suspended", async () => {
    await publishPage({ suspendedFrom: now() - 10 });
    await open();
    expect(await screen.findByText("Payment unavailable", {}, WAIT)).toBeTruthy();
    expect(screen.queryByTestId("payment-page-form")).toBeNull();
  });

  it("is not found, or its link is cut", async () => {
    await open();
    expect(await screen.findByText("Page not found", {}, WAIT)).toBeTruthy();
    await act(async () => router.setParams({ "#": PAGE.slice(1, 60) }));
    expect(await screen.findByText("Page not found", {}, WAIT)).toBeTruthy();
  });

  it("is tried again when the relays did not answer, never said missing", async () => {
    await publishPage();
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await open();
    await fireEvent.press(await screen.findByTestId("retry", {}, WAIT));
    expect(screen.queryByText("Page not found")).toBeNull();
    relays.unreachable.clear();
    await fireEvent.press(await screen.findByTestId("retry", {}, WAIT));
    expect(await screen.findByTestId("payment-page-form", {}, WAIT)).toBeTruthy();
  });
});
