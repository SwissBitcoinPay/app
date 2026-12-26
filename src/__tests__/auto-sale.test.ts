import { DEFAULT_RELAYS } from "@/config/relays";
import { FEE_COLLECTION_RETRY_MS } from "@/config/fees";
import {
  closeAccount,
  getAccountSettings,
  getAccountTeamKeys,
  updateAccount,
  whenAccountSynced
} from "@/features/account/session";
import { accountSellFlow } from "@/features/sell/account-flow";
import {
  attemptAutoSale,
  closeAutoSaleQuestion,
  isAutoSaleAsked,
  resetAutoSale,
  sellAtUnlock,
  subscribeAutoSale,
  turnOnAutoSale,
  type AutoSaleResult
} from "@/features/sell/auto-sale";
import { readMtpSales } from "@/features/sell/sale-records";
import { getAppInfo } from "@/lib/app-info";
import { PasskeyError } from "@/lib/breez/errors";
import { signInWithPasskey } from "@/lib/breez/passkey";
import { connectWallet, disconnectWallet } from "@/lib/breez/wallet";
import { splitSaleTransferId } from "@/lib/fees/fee-id";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { splitWindowOf } from "@/lib/mtpelerin/split";
import type { SettingsPatch } from "@/lib/settings/merchant";
import { deriveFeeKey } from "@/lib/team/keys";
import type { OwnerTerminalProfile } from "@/lib/terminal/model";

import {
  TEST_WALLET_ID,
  changeOnOtherDevice,
  openMerchantAccount,
  reopenAccount,
  testBackupKey,
  testSeed
} from "../../jest/account";
import type * as BreezFake from "../../jest/breez-sdk";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as MtPelerinFake from "../../jest/mtpelerin";
import type * as RelaysFake from "../../jest/nostr-relays";
import { majorityOf } from "../../jest/relay-lists";

/*
 * The split's sale made by itself at the unlock (src/features/sell/auto-sale.ts): the real wallet
 * layer over the fake SDK, which pays the invoices of the fake Mt Pelerin (84 318 CHF a bitcoin),
 * the records on the fake relays. No fee in this build: they are fee-collect.test.ts's.
 */

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { extra: { breezNetwork: "mainnet" } } }
}));
jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: jest.fn()
}));
jest.mock("../lib/breez/passkey", () => ({
  createPasskeyWallet: jest.fn(),
  preparePasskeys: jest.fn(async () => undefined),
  passkeysReady: jest.fn(() => true),
  signInWithPasskey: jest.fn()
}));

const sdk = jest.requireMock<typeof BreezFake>("@breeztech/breez-sdk-spark-react-native");
const fake = jest.requireMock<typeof MtPelerinFake>("@/lib/mtpelerin/transport");
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");
const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
const signIn = jest.mocked(signInWithPasskey);
const apiKey = process.env.EXPO_PUBLIC_BREEZ_API_KEY;

const ADDRESS = "sattleme02c6047f94@breez.tips";
const owner = {
  version: 2,
  role: "owner",
  walletId: TEST_WALLET_ID,
  backupKey: testBackupKey(),
  lightningAddress: ADDRESS,
  businessName: "Example Studio",
  currency: "CHF"
} as unknown as OwnerTerminalProfile;

/** How far the device's clock was moved on. */
let shiftMs = 0;
const realNow = Date.now.bind(Date);
const nowSeconds = () => Math.floor(Date.now() / 1000);

const events: AutoSaleResult[] = [];
let unsubscribe = () => {};

let made = 0;
function receive(amountSats: number) {
  sdk.fakeWallet.balanceSats += BigInt(amountSats);
  sdk.fakeWallet.payments = [
    {
      id: `received-${(made += 1)}`,
      paymentType: sdk.PaymentType.Receive,
      status: sdk.PaymentStatus.Completed,
      amount: BigInt(amountSats),
      fees: 0n,
      timestamp: BigInt(nowSeconds() - 300),
      method: sdk.PaymentMethod.Lightning,
      details: {
        tag: sdk.PaymentDetails_Tags.Lightning,
        inner: {
          invoice: "lnbc1",
          destinationPubkey: "02ef",
          htlcDetails: { paymentHash: `h${made}` }
        }
      }
    },
    ...sdk.fakeWallet.payments
  ];
}

const sales = () =>
  sdk.fakeWallet.payments
    .filter(({ paymentType }) => paymentType === sdk.PaymentType.Send)
    .map(({ id, amount }) => ({ id: String(id), sats: Number(amount) }));

/** The id of the sale's payment number `seq`, the window its order says it counted. */
function saleId(seq = 0) {
  const oids = fake
    .mtPelerin()
    .ordersOfUser()
    .map(({ options }) => String((options as { oid?: string } | null)?.oid));
  const checkpoint = splitWindowOf(oids.at(-1)!)!.checkpoint;
  return splitSaleTransferId(deriveFeeKey(getAccountTeamKeys()!), TEST_WALLET_ID, checkpoint, seq);
}

/** Logged in to Mt Pelerin in `scenario`'s state, its bank account the settings'. */
async function logIn(scenario: Parameters<typeof fake.startScenario>[0] = "ready") {
  const server = fake.startScenario(scenario, ADDRESS);
  const flow = accountSellFlow({
    owner,
    language: "fr",
    own: () => true,
    saleId: () => {
      throw new Error("Nothing is paid by a login");
    }
  })!;
  await flow.start();
  await flow.submitPhone("079 123 45 67");
  await flow.submitCode(server.smsCode);
  flow.close();
  const bank = server.accountsOfUser().find(({ type }) => type === "external");
  await updateAccount({ payoutCurrency: "CHF", payoutAccountId: bank ? String(bank.id) : null });
  return server;
}

/** A merchant's account that converts 20 % of what it receives, its split an hour old. */
async function open(settings: SettingsPatch = {}) {
  await openMerchantAccount({ bitcoinPercent: 80 });
  await updateAccount({ splitSince: nowSeconds() - 3600, saleMode: "auto", ...settings });
}

beforeEach(() => {
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = "test-api-key";
  jest.mocked(getAppInfo).mockReturnValue({
    variant: "production",
    version: "3.0.0",
    buildNumber: "3000000",
    commit: null,
    updates: null
  });
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  shiftMs = 0;
  jest.spyOn(Date, "now").mockImplementation(() => realNow() + shiftMs);
  signIn.mockReset().mockRejectedValue(new PasskeyError("cancelled", "Dismissed"));
  closeAccount();
  fileSystem.resetFileSystem();
  relays.resetRelays();
  fake.resetMtPelerin();
  resetAutoSale();
  events.length = 0;
  unsubscribe = subscribeAutoSale((event) => events.push(event));
  // The SDK reads any invoice of the fake Mt Pelerin's.
  jest.spyOn(sdk.fakeSend.inputs, "get").mockImplementation((text) => {
    const invoice = decodeBolt11(text);
    if (invoice === null) return undefined;
    const { amountMsat, description, expirySeconds, paymentHash, timestamp } = invoice;
    return {
      tag: sdk.InputType_Tags.Bolt11Invoice,
      inner: [
        {
          amountMsat,
          description,
          expiry: BigInt(expirySeconds),
          invoice: { bolt11: text, source: {} },
          network: sdk.BitcoinNetwork.Bitcoin,
          paymentHash,
          timestamp: BigInt(timestamp)
        }
      ]
    };
  });
});

afterEach(async () => {
  unsubscribe();
  await disconnectWallet();
  closeAccount();
  process.env.EXPO_PUBLIC_BREEZ_API_KEY = apiKey;
  jest.restoreAllMocks();
});

describe("at the unlock", () => {
  it("sells what waits without the passkey, to the settings' bank account, and tells it", async () => {
    await open();
    const server = await logIn();
    receive(60_000);
    receive(40_000);
    await sellAtUnlock(owner);
    expect(sales()).toEqual([{ id: saleId(), sats: 20_000 }]);
    expect(events).toEqual([
      { kind: "sold", sats: 20_000n, amount: expect.anything(), currency: "CHF" }
    ]);
    expect(signIn).not.toHaveBeenCalled();
    // Its record is on the relays, its order at the bank account chosen.
    const [order] = server.ordersOfUser();
    const { sales: records } = await readMtpSales([String(order!.hash)]);
    expect(records.get(String(order!.hash))).toMatchObject({
      sats: 20_000n,
      account: { id: getAccountSettings()!.payoutAccountId }
    });

    // The next unlock: nothing waits, nothing is asked of Mt Pelerin.
    server.requests.length = 0;
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(1);
    expect(server.ordersOfUser()).toHaveLength(1);
  });

  it("sells nothing while each sale is accepted, nor at 100 % bitcoin, the wallet not even connected", async () => {
    await open({ saleMode: "manual" });
    await logIn();
    receive(100_000);
    const connections = sdk.accountConnections.count;
    await sellAtUnlock(owner);
    await updateAccount({ saleMode: "auto", bitcoinPercent: 100, payoutAccountId: null });
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(0);
    expect(events).toHaveLength(0);
    expect(sdk.accountConnections.count).toBe(connections);
  });

  it("asks a merchant who never chose, once an unlock, and sells nothing meanwhile", async () => {
    await open({ saleMode: "unset" });
    await logIn();
    receive(100_000);
    await sellAtUnlock(owner);
    expect(events).toEqual([{ kind: "ask" }]);
    expect(isAutoSaleAsked()).toBe(true);
    expect(sales()).toHaveLength(0);
    closeAutoSaleQuestion();
    expect(isAutoSaleAsked()).toBe(false);
    await sellAtUnlock(owner);
    expect(isAutoSaleAsked()).toBe(true);
  });

  it("asks nothing while the sale is not set up", async () => {
    await open({ saleMode: "unset" });
    await logIn("noBank");
    receive(100_000);
    await sellAtUnlock(owner);
    expect(events).toHaveLength(0);
    expect(isAutoSaleAsked()).toBe(false);
  });

  it("sells to no other bank account than the settings'", async () => {
    await open();
    await logIn();
    await updateAccount({ payoutAccountId: "0".repeat(24) });
    receive(100_000);
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(0);
    expect(events).toHaveLength(0);
  });

  it("sells nothing past the limits without an identity verification", async () => {
    await open();
    const server = await logIn();
    server.seedSale("+41791234567", { sats: 1_185_000n, at: Date.now() });
    receive(100_000);
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(0);
  });

  it('leaves the sale due when Mt Pelerin or the relays do not answer: "Wallet" makes it', async () => {
    await open();
    const server = await logIn();
    receive(100_000);
    server.offline = true;
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(0);
    server.offline = false;
    await connectWallet(testSeed());
    for (const relay of majorityOf(DEFAULT_RELAYS)) relays.unreachable.add(relay);
    await attemptAutoSale(owner, () => true);
    // No majority to keep its record: its payment never leaves.
    expect(sales()).toHaveLength(0);
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    await attemptAutoSale(owner, () => true);
    expect(sales()).toHaveLength(1);
    // Made: this unlock's attempt is over.
    receive(100_000);
    await attemptAutoSale(owner, () => true);
    expect(sales()).toHaveLength(1);
  });

  it("sells the share of the split a majority of the relays holds, never of this device's copy alone", async () => {
    await open();
    await logIn();
    receive(100_000);
    await changeOnOtherDevice({ bitcoinPercent: 90 });
    for (const relay of DEFAULT_RELAYS) relays.unreachable.add(relay);
    await reopenAccount();
    await whenAccountSynced();
    expect(getAccountSettings()?.bitcoinPercent).toBe(80);
    // The relays answer again: the sale is of the other device's split.
    for (const relay of DEFAULT_RELAYS) relays.unreachable.delete(relay);
    await sellAtUnlock(owner);
    expect(sales().map(({ sats }) => sats)).toEqual([10_000]);
  });

  it('makes no attempt of its own in "Wallet", without an unlock', async () => {
    await open();
    await logIn();
    receive(100_000);
    await connectWallet(testSeed());
    await attemptAutoSale(owner, () => true);
    expect(sales()).toHaveLength(0);
  });

  it("never pays twice: a sale another device pays meanwhile is left to it", async () => {
    await open();
    await logIn();
    receive(100_000);
    await sellAtUnlock(owner);
    const [sale] = sales();
    // Another device's payment, under the same id, whose record the relays do not hold.
    relays.resetRelays();
    await sellAtUnlock(owner);
    expect(sales()).toEqual([sale]);
  });

  it("keeps the payment's id after a failure, and takes the next one once the wallet never had it", async () => {
    await open();
    await logIn();
    receive(100_000);
    sdk.fakeSend.sendError = new Error("No route");
    await sellAtUnlock(owner);
    expect(sales()).toHaveLength(0);
    expect(events).toHaveLength(0);
    // Too soon to know the first one never left: the same id.
    sdk.fakeSend.sendError = null;
    shiftMs = 60_000;
    await sellAtUnlock(owner);
    expect(sales()).toEqual([{ id: saleId(), sats: 20_000 }]);
  });

  it("takes the next number once a failure is old enough", async () => {
    await open();
    await logIn();
    receive(100_000);
    sdk.fakeSend.sendError = new Error("No route");
    await sellAtUnlock(owner);
    sdk.fakeSend.sendError = null;
    shiftMs = FEE_COLLECTION_RETRY_MS + 1000;
    await sellAtUnlock(owner);
    expect(sales()).toEqual([{ id: saleId(1), sats: 20_000 }]);
  });
});

describe("turned on", () => {
  it("asks for the passkey, saves the choice, and sells at once", async () => {
    await open({ saleMode: "unset" });
    await logIn();
    receive(100_000);
    await expect(turnOnAutoSale(owner)).resolves.toBe(false);
    expect(getAccountSettings()?.saleMode).toBe("unset");
    signIn.mockResolvedValue({ seed: testSeed(), credentialId: null, userHandle: null });
    const sold = new Promise<void>((resolve) => {
      subscribeAutoSale(({ kind }) => kind === "sold" && resolve());
    });
    await expect(turnOnAutoSale(owner)).resolves.toBe(true);
    expect(getAccountSettings()?.saleMode).toBe("auto");
    await sold;
    expect(sales()).toHaveLength(1);
  });
});
