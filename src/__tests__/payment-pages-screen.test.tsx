import "@/i18n";

import * as Clipboard from "expo-clipboard";
import { act, fireEvent, renderRouter, screen, waitFor, within } from "expo-router/testing-library";
import { Share } from "react-native";

import AppLayout from "@/app/(app)/_layout";
import IntegrationsRoute from "@/app/(app)/integrations";
import AmountScreen from "@/app/(app)/pos/index";
import PosLayout from "@/app/(app)/pos/_layout";
import LaunchScreen from "@/app/index";
import { PAGE_LOT_SIZE } from "@/config/onchain";
import { DEFAULT_RELAYS } from "@/config/relays";
import { MAX_PAYMENT_PAGES } from "@/config/team";
import {
  closeAccount,
  getAccountBackupKey,
  getAccountSettings,
  getAccountTeamKeys
} from "@/features/account/session";
import * as pageAddresses from "@/features/team/page-addresses";
import { loadPaymentPages, pageKeysOf, paymentPageUrl } from "@/features/team/payment-pages";
import { resetTerminalProfileCache } from "@/features/terminal/profile-cache";
import { publishToRelays } from "@/lib/nostr/pool";
import { fetchPage, parsePageFragment } from "@/lib/payment-link/page";
import { pageLotEvent } from "@/lib/payment-link/page-lot";
import { deriveIssueKey } from "@/lib/team/keys";
import { issueTag } from "@/lib/team/onchain-lot";
import type { PaymentPage } from "@/lib/team/roster";
import type { SavedTerminalProfile } from "@/lib/terminal/model";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount } from "../../jest/account";
import { taprootAddress } from "../../jest/bitcoin";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf } from "../../jest/relay-lists";
import { publishIntegration, publishPage } from "../../jest/roster";

/* "Payment pages", the first section of "Integrations" (PaymentPagesSection.tsx). */

jest.mock("../lib/breez/wallet", () => ({
  checkWalletConfig: jest.fn(),
  connectWallet: jest.fn(),
  disconnectWallet: jest.fn(),
  getWalletConnectionId: jest.fn(() => null),
  getWalletId: jest.fn(),
  getWalletLightningAddress: jest.fn(),
  newDepositAddress: jest.fn(),
  subscribeWallet: jest.fn(() => () => undefined)
}));
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));
const mockWebApp = jest.fn<string | null, []>(() => "https://web.example");
jest.mock("../config/payment-links", () => ({
  ...jest.requireActual("../config/payment-links"),
  getPaymentLinkOrigin: () => mockWebApp()
}));
jest.mock("../features/terminal/useRate", () => ({
  useRate: () => ({ rate: 50000, hour: 0, loading: false, current: () => 50000 })
}));
const mockDesktop = jest.fn(() => false);
jest.mock("@/components/layout/useIsDesktop", () => ({
  ...jest.requireActual("@/components/layout/useIsDesktop"),
  useIsDesktop: () => mockDesktop()
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
// Whether a share sheet opens: always in the apps, not in every browser.
const mockCanShare = jest.fn(() => true);
jest.mock("../lib/payment-link/device", () => ({
  ...jest.requireActual("../lib/payment-link/device"),
  canShareUrl: () => mockCanShare()
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");

const routes = {
  index: LaunchScreen,
  "(app)/_layout": AppLayout,
  "(app)/pos/_layout": PosLayout,
  "(app)/pos/index": AmountScreen,
  "(app)/integrations": IntegrationsRoute
};
const LEAD = "A link and a QR code that never change. Your customers pay there whenever they want.";
const FULL = `You have ${MAX_PAYMENT_PAGES} pages, the maximum. Delete one to create another.`;

jest.setTimeout(20_000);

beforeEach(() => {
  closeAccount();
  relays.resetRelays();
  fileSystem.resetFileSystem();
  mockWebApp.mockReturnValue("https://web.example");
  mockDesktop.mockReturnValue(false);
  mockCanShare.mockReturnValue(true);
  jest.mocked(Clipboard.setStringAsync).mockReset().mockResolvedValue(true);
  // The lots stay as a test publishes them.
  jest.spyOn(pageAddresses, "syncPageLots").mockResolvedValue(undefined);
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

/** The owner's device: its account open (done), its point of sale prepared. */
async function ownerDevice(): Promise<void> {
  await openTestAccount({ usage: "merchant", signUp: "done" });
  const profile: SavedTerminalProfile = {
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: getAccountBackupKey()!,
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: getAccountSettings()?.businessName ?? "",
    currency: "CHF"
  };
  await saveTerminalProfile(profile);
  resetTerminalProfileCache();
}

/** The page `n` of the account, its lot holding `size` addresses. */
async function listedPage(
  n: number,
  { name = "Workshop", amount = null }: Partial<PaymentPage> = {},
  size = PAGE_LOT_SIZE
): Promise<PaymentPage> {
  const team = getAccountTeamKeys()!;
  const page: PaymentPage = {
    id: n.toString(16).padStart(32, "0"),
    name,
    createdAt: 1790000000 + n,
    currency: "CHF",
    digits: 2,
    amount
  };
  await publishPage(team, page);
  const addresses = Array.from({ length: size }, (_, i) => taprootAddress(n * 100 + i + 1));
  await publishToRelays(
    pageLotEvent(team, pageKeysOf(team, page.id), {
      addresses,
      tags: addresses.map((address) => issueTag(deriveIssueKey(team), page.id, address)),
      updatedAt: 1790000000
    }),
    { relays: DEFAULT_RELAYS, channel: "account", timeoutMs: 1000, authKey: team.secretKey }
  );
  return page;
}

const open = () => renderRouter(routes, { initialUrl: "/integrations" });
const pages = async () => (await loadPaymentPages()).pages;

/** What a payer who opens `url` finds. */
async function opened(url: string) {
  const fragment = parsePageFragment(url.slice(url.indexOf("#")));
  if (fragment.status !== "page") throw new Error("Not a payment page's link");
  return fetchPage(fragment.ref, 1000);
}

it("is not there on a build without a web app, the integrations as they were", async () => {
  mockWebApp.mockReturnValue(null);
  await ownerDevice();
  await listedPage(1);
  await open();
  expect(await screen.findByTestId("integrations-empty")).toBeTruthy();
  expect(screen.queryByTestId("payment-pages")).toBeNull();
  expect(screen.queryByText("Shops and tools")).toBeNull();
});

it.each([false, true])(
  "says what a page is for, then creates one of an open amount and shows its code (desktop: %s)",
  async (desktop) => {
    mockDesktop.mockReturnValue(desktop);
    await ownerDevice();
    await open();
    expect(await screen.findByText(LEAD)).toBeTruthy();
    expect(screen.queryByTestId("payment-pages-used")).toBeNull();

    await fireEvent.press(screen.getByTestId("create-payment-page"));
    expect(screen.getByText("New payment page")).toBeTruthy();
    expect(screen.getByText("Your customer types the amount to pay.")).toBeTruthy();
    expect(screen.queryByTestId("payment-page-price")).toBeNull();
    expect(screen.getByTestId("payment-page-submit")).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId("payment-page-name"), " Donations ");
    await fireEvent.press(screen.getByTestId("payment-page-submit"));

    // Its panel takes the form's place.
    expect(await screen.findByTestId("payment-page-link")).toBeTruthy();
    const [page] = await pages();
    expect(page).toMatchObject({ name: "Donations", currency: "CHF", digits: 2, amount: null });
    const url = paymentPageUrl(page!)!;
    expect(screen.getByLabelText("QR code of the page “Donations”")).toBeTruthy();
    expect(screen.getByTestId("payment-page-link").props.accessibilityLabel).toBe(url);
    expect(
      screen.getByText("This link and this QR code never change: you can print them.")
    ).toBeTruthy();
    await expect(opened(url)).resolves.toMatchObject({
      status: "found",
      page: { label: "Donations", amount: null }
    });
    expect(await screen.findByTestId(`payment-page-${page!.id}`)).toBeTruthy();
    expect(screen.getByTestId("payment-pages-used").props.children).toBe(
      `1 of ${MAX_PAYMENT_PAGES}`
    );
  }
);

it("creates a page of a fixed price once it is one", async () => {
  await ownerDevice();
  await open();
  await fireEvent.press(await screen.findByTestId("create-payment-page"));
  await fireEvent.changeText(screen.getByTestId("payment-page-name"), "Workshop");
  await fireEvent.press(screen.getByText("Fixed price"));
  const submit = () => screen.getByTestId("payment-page-submit");
  expect(
    screen.getByText("The price cannot be changed later. For another price, create another page.")
  ).toBeTruthy();
  for (const price of ["", "0", "12.345", "abc"]) {
    await fireEvent.changeText(screen.getByTestId("payment-page-price"), price);
    expect(submit()).toBeDisabled();
  }
  await fireEvent.changeText(screen.getByTestId("payment-page-price"), "45.50");
  await fireEvent.press(submit());
  expect(await screen.findByTestId("payment-page-link")).toBeTruthy();
  expect(await pages()).toEqual([expect.objectContaining({ name: "Workshop", amount: 4550 })]);
});

it("keeps the form, and says so, when no majority of the relays takes the page", async () => {
  await ownerDevice();
  await open();
  await fireEvent.press(await screen.findByTestId("create-payment-page"));
  await fireEvent.changeText(screen.getByTestId("payment-page-name"), "Workshop");
  for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
  await fireEvent.press(screen.getByTestId("payment-page-submit"));
  expect(
    await screen.findByText(
      "The page could not be created. Check your internet connection, then try again."
    )
  ).toBeTruthy();
  relays.unreachable.clear();
  expect(screen.getByTestId("payment-page-name").props.value).toBe("Workshop");
  await fireEvent.press(screen.getByTestId("payment-page-submit"));
  expect(await screen.findByTestId("payment-page-link")).toBeTruthy();
  expect(await pages()).toHaveLength(1);
});

it.each([false, true])(
  "lists the pages above the integrations, with their price and addresses (desktop: %s)",
  async (desktop) => {
    mockDesktop.mockReturnValue(desktop);
    await ownerDevice();
    const free = await listedPage(1, { name: "Donations" });
    const fixed = await listedPage(2, { name: "Workshop", amount: 4500 }, 0);
    await publishIntegration(getAccountTeamKeys()!, {
      id: "ab".repeat(16),
      name: "Bakery shop",
      createdAt: 1790000000,
      platform: "woo"
    });
    await open();

    const section = await screen.findByTestId("payment-pages");
    expect(screen.getByText("Shops and tools")).toBeTruthy();
    const drawn = JSON.stringify(screen.toJSON());
    expect(drawn.indexOf("Donations")).toBeLessThan(drawn.indexOf("Bakery shop"));
    expect(within(section).queryByText("Bakery shop")).toBeNull();
    const row = ({ id }: PaymentPage) => within(screen.getByTestId(`payment-page-${id}`));
    expect(row(free).getByText(/^Open amount/)).toBeTruthy();
    expect(row(fixed).getByText(/45\.00/)).toBeTruthy();

    expect(
      await row(free).findByLabelText(
        `${PAGE_LOT_SIZE} on-chain addresses available out of ${PAGE_LOT_SIZE}`
      )
    ).toBeTruthy();
    // Its lot empty, a page still sells, over Lightning.
    expect(
      row(fixed).getByText(
        desktop ? "Payable over Lightning only." : "New sales can only be paid over Lightning."
      )
    ).toBeTruthy();
    expect(pageAddresses.syncPageLots).toHaveBeenCalled();
  }
);

it("copies and shares a page's link", async () => {
  await ownerDevice();
  const page = await listedPage(1);
  const url = paymentPageUrl(page)!;
  const share = jest
    .spyOn(Share, "share")
    .mockResolvedValue({ action: "sharedAction", activityType: undefined });
  await open();
  await fireEvent.press(await screen.findByTestId(`payment-page-${page.id}`));
  await fireEvent.press(await screen.findByTestId("payment-page-copy"));
  expect(Clipboard.setStringAsync).toHaveBeenCalledWith(url);
  expect(await screen.findByText("Link copied")).toBeTruthy();
  await fireEvent.press(screen.getByTestId("payment-page-share"));
  await waitFor(() => expect(share).toHaveBeenCalledWith({ url }));

  jest.mocked(Clipboard.setStringAsync).mockRejectedValue(new Error("Denied"));
  await fireEvent.press(screen.getByTestId("payment-page-copy"));
  expect(await screen.findByText("The link could not be copied")).toBeTruthy();
});

it("offers no sharing where no share sheet opens", async () => {
  mockCanShare.mockReturnValue(false);
  await ownerDevice();
  const page = await listedPage(1);
  await open();
  await fireEvent.press(await screen.findByTestId(`payment-page-${page.id}`));
  expect(await screen.findByTestId("payment-page-copy")).toBeTruthy();
  expect(screen.queryByTestId("payment-page-share")).toBeNull();
});

it("removes a page once confirmed, and says when it could not", async () => {
  await ownerDevice();
  const page = await listedPage(1);
  await open();
  const askRemoval = async () => {
    await fireEvent.press(await screen.findByTestId(`payment-page-${page.id}`));
    await fireEvent.press(await screen.findByTestId("payment-page-remove"));
    expect(await screen.findByText("Delete “Workshop”?")).toBeTruthy();
  };
  /** The dialog, out of sight once it left. */
  const dialogGone = () =>
    waitFor(() => expect(screen.queryByTestId("remove-payment-page")).toBeNull());
  await askRemoval();
  expect(
    screen.getByText(
      "Its link and its QR code will no longer take payments, even printed. The payments already received stay in your wallet. This is permanent."
    )
  ).toBeTruthy();
  await fireEvent.press(screen.getByText("Back"));
  await dialogGone();
  expect(await pages()).toHaveLength(1);

  await askRemoval();
  for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
  await fireEvent.press(screen.getByTestId("confirm-remove-payment-page"));
  expect(await screen.findByText("The page could not be deleted")).toBeTruthy();
  await dialogGone();
  relays.unreachable.clear();

  await askRemoval();
  await fireEvent.press(screen.getByTestId("confirm-remove-payment-page"));
  expect(await screen.findByText("Page deleted")).toBeTruthy();
  await waitFor(() => expect(screen.queryByTestId(`payment-page-${page.id}`)).toBeNull());
  expect(await screen.findByText(LEAD)).toBeTruthy();
  await expect(opened(paymentPageUrl(page)!)).resolves.toMatchObject({ status: "removed" });
});

it.each([false, true])(
  "offers no more than MAX_PAYMENT_PAGES pages (desktop: %s)",
  async (desktop) => {
    mockDesktop.mockReturnValue(desktop);
    await ownerDevice();
    await Promise.all(
      Array.from({ length: MAX_PAYMENT_PAGES }, (_, index) => listedPage(index + 1))
    );
    await open();
    expect(await screen.findByText(FULL)).toBeTruthy();
    expect(screen.queryByTestId("create-payment-page")).toBeNull();
    expect(screen.getByTestId("payment-pages-used").props.children).toBe(
      `${MAX_PAYMENT_PAGES} of ${MAX_PAYMENT_PAGES}`
    );
    await act(async () => undefined);
  }
);
