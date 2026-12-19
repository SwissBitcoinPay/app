import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { AppState } from "react-native";

import { DEFAULT_CARD_RELAY_HOST } from "@/config/card";
import { closeAccount } from "@/features/account/session";
import { startCardPaidNotices } from "@/features/card/paid-notice";
import { pairCard } from "@/features/card/pairing";
import { PAY_WAKE_MAX_AGE_MS } from "@/features/card/pay-request-core";
import { cardPayRequestsDone, receiveCardWake, resetCardPayments } from "@/features/card/payments";
import { resetRelayInfo } from "@/features/card/relay-sync";
import { resetCardStates, withCardAccess } from "@/features/card/states";
import { cardWallet, payLinkWallet } from "@/lib/breez/wallet";
import { deleteCardItem } from "@/lib/card/card-keychain";
import { forgetDeviceKey } from "@/lib/card/device-key";
import { channelSecretOf } from "@/lib/card/keys";
import {
  PAY_LINK_DESCRIPTION_HASH,
  PAY_LINK_INVOICE_EXPIRY_SECS,
  PAY_LINK_METADATA
} from "@/lib/card/pay-link";
import { CARD_PAY_RECEIVERS_KEY, loadPayReceivers } from "@/lib/card/pay-receivers";
import { carriesSparkAddress, decodeBolt11 } from "@/lib/lightning/bolt11";
import { saveTerminalProfile } from "@/lib/terminal/profile";

import { TEST_WALLET_ID, openTestAccount, testBackupKey } from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import { addRelay, fetchRelays, type FakeCardRelay } from "../../jest/card-relay";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as NotificationsFake from "../../jest/expo-notifications";
import type * as NfcFake from "../../jest/nfc-manager";
import type * as RelaysFake from "../../jest/nostr-relays";
import { makeInvoice, preimagePair } from "../../jest/lightning";
import { FakeNtag424 } from "../../jest/ntag424";

/*
 * A payment to a card's pay link (pay-request-core.ts), as the app answers it: a payer's callback
 * to the relay (jest/card-relay.ts payWake), the phone woken with its packet, and the invoice the
 * pay link wallet makes for the card's own wallet, handed to the payer.
 */

// eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock factories are synchronous
jest.mock("react-native-nfc-manager", () => require("../../jest/nfc-manager"));
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        breezNetwork: "mainnet",
        eas: { projectId: "00000000-0000-4000-8000-000000000000" }
      }
    }
  }
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));

const nfc = jest.requireMock<typeof NfcFake>("react-native-nfc-manager");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const nostr = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const notifications = jest.requireMock<typeof NotificationsFake>("expo-notifications");

const HOST = DEFAULT_CARD_RELAY_HOST;
const apiKey = process.env.EXPO_PUBLIC_BREEZ_API_KEY;
const CANNOT_RECEIVE = "This card cannot receive right now. Its holder must open their app.";

let relay: FakeCardRelay;
let cardId: string;

async function pair(): Promise<void> {
  nfc.holdCard(new FakeNtag424());
  const paired = await pairCard({
    relayHost: HOST,
    channelName: "Card payments",
    messages: { alert: "Hold the card to the phone" }
  });
  cardId = paired.state.cardId;
}

/** The card's channel secret on the relay (keys.ts), the account open. */
function channelSecret(): Promise<Uint8Array> {
  return withCardAccess(async ({ root }) => channelSecretOf(root, cardId, HOST));
}

/** A payer's callback for `amountMsat`: its answer, and the packet the relay has for the phone. */
async function payerAsks(amountMsat: number) {
  const secret = await channelSecret();
  const answer = relay.payWake(secret, amountMsat);
  const session = [...relay.sessions.values()].find((candidate) => candidate.pay);
  if (!session?.packet) throw new Error("No pay session");
  return { answer, packet: session.packet };
}

/** The phone takes `packet` (received at `receivedAt`): no card payment, its answer on its own. */
async function wake(packet: unknown, receivedAt = Date.now()): Promise<void> {
  await expect(receiveCardWake(packet, receivedAt, TEST_WALLET_ID)).resolves.toBeNull();
  await cardPayRequestsDone();
}

beforeEach(async () => {
  fileSystem.resetFileSystem();
  jest.mocked(globalThis.fetch).mockImplementation(fetchRelays);
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
  nostr.resetRelays();
  nfc.resetNfcManager();
  notifications.resetNotifications();
  resetCardStates();
  resetCardPayments();
  resetRelayInfo();
  forgetDeviceKey();
  relay = addRelay(HOST);
  relay.payLink = true;
  await saveTerminalProfile({
    version: 2,
    walletId: TEST_WALLET_ID,
    backupKey: testBackupKey(),
    lightningAddress: "sattleme02c6047f94@breez.tips",
    businessName: "Fine Bakery",
    currency: "CHF"
  });
  await openTestAccount({ usage: "card", signUp: "card" });
  await pair();
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
  resetCardPayments();
  closeAccount();
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = apiKey;
  jest.restoreAllMocks();
});

describe("a card's pay link", () => {
  it("asks the relay for pay links when it serves them, the card's receiver kept first", async () => {
    const secret = await channelSecret();
    expect(relay.channelOf(secret)?.pay).toBe(true);
    const kept = await loadPayReceivers(TEST_WALLET_ID);
    expect(kept?.cards).toEqual([
      {
        cardId,
        walletGeneration: 1,
        relayHost: HOST,
        channel: bytesToHex(sha256(secret)),
        receiver: sdk.fakeCardWallet(cardId).identity
      }
    ]);
    expect(kept?.walletEntropy).toHaveLength(16);
  });

  it("asks nothing of a relay that does not serve them", async () => {
    resetRelayInfo();
    relay.payLink = false;
    jest.mocked(globalThis.fetch).mockClear();
    await pair();
    const puts = jest
      .mocked(globalThis.fetch)
      .mock.calls.filter(
        ([url, init]) => String(url).endsWith("/v1/channel") && init?.method === "PUT"
      )
      .map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
    expect(puts).not.toHaveLength(0);
    for (const body of puts) expect(body).not.toHaveProperty("pay");
  });

  it("gives the payer an invoice paid to the card's own wallet, committing to the links' metadata", async () => {
    const { answer, packet } = await payerAsks(21_000_000);
    await wake(packet);
    const { pr, routes } = (await answer) as { pr: string; routes: unknown[] };
    expect(routes).toEqual([]);
    expect(decodeBolt11(pr)).toMatchObject({
      network: "bc",
      amountMsat: 21_000_000n,
      descriptionHash: PAY_LINK_DESCRIPTION_HASH,
      description: null,
      expirySeconds: PAY_LINK_INVOICE_EXPIRY_SECS
    });
    // Made by the pay link wallet, released after, for the card's wallet, never connected for it.
    expect(sdk.fakeCardWallet(cardId).invoices.includes(pr)).toBe(true);
    expect(payLinkWallet().isConnected()).toBe(false);
    expect(cardWallet(cardId, 1).isConnected()).toBe(false);
    expect(sdk.settleReceivedInvoice(pr)).toBe(true);
    expect(sdk.fakeCardWallet(cardId).balanceSats).toBe(21_000n);
  });

  it("takes each packet once", async () => {
    const { answer, packet } = await payerAsks(5_000_000);
    await wake(packet);
    await expect(answer).resolves.toHaveProperty("pr");
    const invoices = sdk.fakeCardWallet(cardId).invoices.length;
    await wake(packet);
    expect(sdk.fakeCardWallet(cardId).invoices.length).toBe(invoices);
  });

  it("drops a packet too old to be waited for", async () => {
    const { packet } = await payerAsks(5_000_000);
    await wake(packet, Date.now() - PAY_WAKE_MAX_AGE_MS - 1);
    expect(sdk.fakeCardWallet(cardId).invoices.length).toBe(0);
  });

  it.each([
    ["a fraction of a sat", 1_500],
    ["nothing", 0],
    ["more than one bitcoin", 100_000_001_000]
  ])("refuses %s", async (_, amountMsat) => {
    const { answer, packet } = await payerAsks(amountMsat);
    await wake(packet);
    await expect(answer).resolves.toEqual({ status: "ERROR", reason: "Amount refused." });
    expect(sdk.fakeCardWallet(cardId).invoices.length).toBe(0);
  });

  it("refuses an invoice that would show the card's Spark address", async () => {
    sdk.fakeCardWallet(cardId).invoiceSparkAddress = true;
    const { answer, packet } = await payerAsks(5_000_000);
    await wake(packet);
    await expect(answer).resolves.toEqual({ status: "ERROR", reason: CANNOT_RECEIVE });
  });

  it("receives with the account closed, the app not shown, no pass of the card on this phone", async () => {
    startCardPaidNotices();
    const { answer, packet } = await payerAsks(5_000_000);
    closeAccount();
    const state = AppState as unknown as { currentState: unknown };
    const before = state.currentState;
    state.currentState = "background";
    try {
      await wake(packet);
    } finally {
      state.currentState = before;
    }
    const { pr } = (await answer) as { pr: string };
    expect(sdk.fakeCardWallet(cardId).invoices).toEqual([pr]);
    expect(notifications.notifications.scheduled.map((request) => request.content)).toEqual([
      expect.objectContaining({ title: "Incoming payment" })
    ]);
  });

  it("tells the payer the card cannot receive when this phone keeps no receiver for it", async () => {
    await deleteCardItem(CARD_PAY_RECEIVERS_KEY);
    const { answer, packet } = await payerAsks(5_000_000);
    await wake(packet);
    await expect(answer).resolves.toEqual({ status: "ERROR", reason: CANNOT_RECEIVE });
    expect(sdk.fakeCardWallet(cardId).invoices).toEqual([]);
  });

  it("tells the holder of an incoming payment, the app not shown", async () => {
    startCardPaidNotices();
    const state = AppState as unknown as { currentState: unknown };
    const before = state.currentState;
    state.currentState = "background";
    try {
      const { answer, packet } = await payerAsks(12_000_000);
      await wake(packet);
      await expect(answer).resolves.toHaveProperty("pr");
    } finally {
      state.currentState = before;
    }
    expect(notifications.notifications.scheduled.map((request) => request.content)).toEqual([
      expect.objectContaining({
        title: "Incoming payment",
        body: expect.stringMatching(/^12.000 sats to your card “.+”$/)
      })
    ]);
  });
});

describe("the pay links' invoices", () => {
  it("commit to the relay's metadata, the same for every card", () => {
    expect(PAY_LINK_METADATA).toBe('[["text/plain","BoltCard"]]');
    expect(PAY_LINK_DESCRIPTION_HASH).toBe(
      "03e39559286b475e3f07bd979738cb68f0408a524eeb398273b1753cacadbbd9"
    );
  });

  it("tell a Spark address carried in a route hint, and nothing proves an unreadable one has none", () => {
    const { paymentHash } = preimagePair(3);
    const plain = makeInvoice({ amountMsat: 1_000n, paymentHash, description: "x" });
    const spark = makeInvoice({
      amountMsat: 1_000n,
      paymentHash,
      description: "x",
      sparkAddress: `03${"22".repeat(32)}`
    });
    expect(carriesSparkAddress(plain)).toBe(false);
    expect(carriesSparkAddress(spark)).toBe(true);
    expect(carriesSparkAddress("lnbc1nothing")).toBe(true);
  });
});
