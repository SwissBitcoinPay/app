import { BUY_AWAITED_MS } from "@/config/mtpelerin";
import { createMtPelerinApi, type MtpRequest } from "@/lib/mtpelerin/api";
import { btcPriceOfSatsRate, cardTopUps, isTopUpEnded, topUpState } from "@/lib/mtpelerin/buy";
import { BuyLinkError, buyLink, withBuyOptions, type BuyLinkInput } from "@/lib/mtpelerin/buy-link";
import { readTransactionGroups } from "@/lib/mtpelerin/guards";
import type { MtpOrder } from "@/lib/mtpelerin/types";

/*
 * A card's top-up from the bank: the link to Mt Pelerin's page (buy-link.ts), and the top-ups read
 * back from its transactions and orders (buy.ts, guards.ts). Fictitious data, in the shape of
 * Mt Pelerin's API (`GET /transaction_groups`, `GET /orders/status`).
 */

const ADDRESS = "sbp02c6047f94@breez.tips";
const SIGNATURE = "d2a1f0".repeat(10);
const ACCOUNT = "65b1f2e8c9f1a2b3c4d5e6f7";
const OTHER_ACCOUNT = "65b1f2e8c9f1a2b3c4d5e6f8";
const NOW = Date.parse("2026-12-10T12:00:00.000Z");

const INPUT: BuyLinkInput = {
  address: ADDRESS,
  code: "4821",
  signature: SIGNATURE,
  means: "transfer",
  currency: "CHF",
  language: "fr",
  dark: false,
  phone: null
};

function paramsOf(url: string) {
  const parsed = new URL(url);
  expect(`${parsed.origin}${parsed.pathname}`).toBe("https://widget.mtpelerin.com/");
  return Object.fromEntries(parsed.searchParams);
}

describe("the link to Mt Pelerin's page that tops a card up", () => {
  it("buys sats to the card's Lightning address, proven by its wallet's signature, by bank transfer", () => {
    expect(paramsOf(buyLink(INPUT))).toEqual({
      _ctkn: "354c5694-8798-400c-9139-d4d4e9715fde",
      rfr: "cN9Kr3vP",
      type: "direct-link",
      tab: "buy",
      tabs: "buy",
      net: "lightning_mainnet",
      chain: "lightning_mainnet",
      dnet: "lightning_mainnet",
      nets: "lightning_mainnet",
      bdc: "sat",
      crys: "sat",
      addr: ADDRESS,
      code: "4821",
      hash: SIGNATURE,
      lang: "fr",
      bsc: "CHF"
    });
  });

  it("asks for a bank card in its currencies, the dark theme and the profile's phone number, digits only", () => {
    const params = paramsOf(
      buyLink({ ...INPUT, means: "card", currency: "USD", dark: true, phone: "+41791234567" })
    );
    expect(params).toMatchObject({
      pm: "card",
      curs: "CHF,EUR,GBP,USD",
      bsc: "USD",
      dnet: "lightning_mainnet",
      nets: "lightning_mainnet",
      crys: "sat",
      mode: "dark",
      phone: "41791234567"
    });
  });

  it("leaves a currency the means does not take, and a language Mt Pelerin has not, to its page", () => {
    const params = paramsOf(buyLink({ ...INPUT, means: "card", currency: "SEK", language: "fi" }));
    expect(params.bsc).toBeUndefined();
    expect(params.curs).toBe("CHF,EUR,GBP,USD");
    expect(params.lang).toBe("en");
    expect(paramsOf(buyLink({ ...INPUT, currency: "SEK" })).bsc).toBe("SEK");
    expect(paramsOf(buyLink({ ...INPUT, currency: "BRL" })).bsc).toBeUndefined();
    expect(paramsOf(buyLink({ ...INPUT, currency: null, language: "de-CH" }))).toMatchObject({
      lang: "de"
    });
    expect(paramsOf(buyLink({ ...INPUT, currency: null })).bsc).toBeUndefined();
    expect(paramsOf(buyLink(INPUT)).pm).toBeUndefined();
  });

  it("makes no link of an input out of shape", () => {
    for (const bad of [
      { address: "not an address" },
      { code: "0123" },
      { signature: "xyz" },
      { signature: "" },
      { phone: "0791234567" }
    ]) {
      expect(() => buyLink({ ...INPUT, ...bad })).toThrow(BuyLinkError);
    }
  });
});

describe("the Breez SDK's link to Mt Pelerin's page, shown as the app asks", () => {
  /** As the SDK makes it (spark-sdk 0.32.0, `buy/mtpelerin.rs`), to receive 1 sat. */
  const SDK_LINK =
    "https://widget.mtpelerin.com/?_ctkn=9008b03c-632f-495c-a922-50af0e2a8768&rfr=j9msVUQe" +
    `&type=direct-link&net=lightning_mainnet&bdc=sat&addr=${ADDRESS}&bda=1&code=2911&hash=${SIGNATURE}`;
  const OPTIONS = { means: "card", currency: "EUR", language: "de-CH", dark: true } as const;

  it("keeps Breez's token and the address's proof, its amount left to the page", () => {
    expect(paramsOf(withBuyOptions(SDK_LINK, { ...OPTIONS, phone: "+41791234567" }))).toEqual({
      _ctkn: "9008b03c-632f-495c-a922-50af0e2a8768",
      rfr: "j9msVUQe",
      type: "direct-link",
      net: "lightning_mainnet",
      bdc: "sat",
      addr: ADDRESS,
      code: "2911",
      hash: SIGNATURE,
      tab: "buy",
      tabs: "buy",
      lang: "de",
      dnet: "lightning_mainnet",
      nets: "lightning_mainnet",
      crys: "sat",
      pm: "card",
      curs: "CHF,EUR,GBP,USD",
      bsc: "EUR",
      mode: "dark",
      phone: "41791234567"
    });
  });

  it("drops a bank card and its currencies from a link asked by bank transfer", () => {
    const link = `${SDK_LINK}&pm=card&curs=CHF`;
    const params = paramsOf(withBuyOptions(link, { ...OPTIONS, means: "transfer", phone: null }));
    expect(params.pm).toBeUndefined();
    expect(params.curs).toBeUndefined();
    expect(params).toMatchObject({
      dnet: "lightning_mainnet",
      nets: "lightning_mainnet",
      crys: "sat"
    });
  });

  it("refuses a link that is not to Mt Pelerin's page", () => {
    for (const link of [
      "not a link",
      "https://widget.example.com/?_ctkn=x",
      "http://widget.mtpelerin.com/"
    ]) {
      expect(() => withBuyOptions(link, { ...OPTIONS, phone: null })).toThrow(BuyLinkError);
    }
    expect(() => withBuyOptions(SDK_LINK, { ...OPTIONS, phone: "0791234567" })).toThrow(
      BuyLinkError
    );
  });
});

/** A transaction of `GET /transaction_groups`, delivering to the card's account. */
function group(fields: Record<string, unknown> = {}) {
  return {
    id: "g1",
    current_status: "finished",
    in_status: "finished",
    out_status: "finished",
    tags: ["onramp", "bank"],
    dest_identifier: ACCOUNT,
    source_amount: "100.00",
    source_currency: "CHF",
    dest_amount: "123140",
    dest_currency: "sat",
    rate: "1231.4",
    creation_date: "2026-12-09T10:00:00.000Z",
    out_modification_date: "2026-12-09T10:05:00.000Z",
    ...fields
  };
}

/** A purchase of `GET /orders/status`, ordered on Mt Pelerin's page, delivering to the card. */
function order(fields: Partial<MtpOrder> = {}): MtpOrder {
  return {
    id: "o1",
    shortId: "Sa1B2c3D4",
    type: "buy",
    status: "pending",
    sourceCurrency: "CHF",
    sourceAmount: { units: 10000n, scale: 2 },
    destCurrency: "sat",
    destAmount: { units: 123140n, scale: 0 },
    sourceWithFees: null,
    rate: null,
    network: "lightning_mainnet",
    beneficiaryId: ACCOUNT,
    createdAt: Math.floor(NOW / 1000) - 3600,
    expiresAt: null,
    transactionStatus: null,
    oid: null,
    paymentHash: null,
    ...fields
  };
}

function topUpsOf(groups: unknown[], orders: MtpOrder[] = []) {
  return cardTopUps({
    groups: readTransactionGroups(groups),
    orders,
    accountId: ACCOUNT,
    nowMs: NOW
  });
}

describe("a card's top-ups, as Mt Pelerin tells them", () => {
  it("reads a delivered top-up: what was paid, the sats, the rate and when", () => {
    const { current, ended } = topUpsOf([group()]);
    expect(current).toEqual([]);
    expect(ended).toEqual([
      {
        id: "g1",
        state: "delivered",
        means: "transfer",
        paid: { amount: { units: 10000n, scale: 2 }, currency: "CHF" },
        sats: 123140n,
        rate: { units: 12314n, scale: 1 },
        createdAt: Date.parse("2026-12-09T10:00:00.000Z") / 1000,
        deliveredAt: Date.parse("2026-12-09T10:05:00.000Z") / 1000
      }
    ]);
    // 1 BTC at 100'000'000 / 1231.4 CHF, rounded half up.
    expect(btcPriceOfSatsRate(ended[0]!.rate!)).toBe(81_208n);
  });

  it("tells each state as Mt Pelerin's status page does, an unknown one never delivered", () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ current_status: "finished" }, "delivered"],
      [{ current_status: "refunded" }, "refunded"],
      [{ current_status: "waiting_refund" }, "refunding"],
      [{ current_status: "validated_refund" }, "refunding"],
      [{ current_status: "processing", in_status: "refunded", out_status: null }, "refunded"],
      [
        { current_status: "processing", in_status: "validated_refund", out_status: null },
        "refunding"
      ],
      [{ current_status: "rejected" }, "cancelled"],
      [{ current_status: "cancelled" }, "cancelled"],
      [{ current_status: "deleted" }, "cancelled"],
      [{ current_status: "processing", out_status: "delayed" }, "delayed"],
      [{ current_status: "onhold", out_status: null }, "review"],
      [{ current_status: "processing", in_status: "onhold", out_status: null }, "review"],
      [{ current_status: "pending", out_status: null }, "received"],
      [{ current_status: "something_new", out_status: null }, "inProgress"],
      [{ current_status: null, in_status: null, out_status: null }, "inProgress"]
    ];
    for (const [fields, state] of cases) {
      const [read] = readTransactionGroups([group(fields)]);
      expect([fields, topUpState(read!)]).toEqual([fields, state]);
    }
  });

  it("keeps the card's own purchases only, newest first, the bank card told from its tags", () => {
    const { current, ended } = topUpsOf([
      group({ id: "other", dest_identifier: OTHER_ACCOUNT }),
      group({ id: "sale", tags: ["offramp"] }),
      group({
        id: "card",
        tags: ["onramp", "card"],
        current_status: "pending",
        out_status: null,
        creation_date: "2026-12-10T09:00:00.000Z"
      }),
      group({ id: "untold", tags: [], current_status: "cancelled" })
    ]);
    expect(current.map((topUp) => [topUp.id, topUp.means, topUp.state])).toEqual([
      ["card", "card", "received"]
    ]);
    expect(ended.map((topUp) => [topUp.id, topUp.means, topUp.deliveredAt])).toEqual([
      ["untold", null, null]
    ]);
    expect(ended.every(isTopUpEnded)).toBe(true);
  });

  it("shows the last purchase ordered and not paid yet as its transfer awaited, one at most", () => {
    const { current } = topUpsOf(
      [group()],
      [
        order({ id: "older", createdAt: Math.floor(NOW / 1000) - 7200 }),
        order({ id: "latest" }),
        order({ id: "paid", transactionStatus: "pending" }),
        order({ id: "sale", type: "fixing" }),
        order({ id: "elsewhere", beneficiaryId: OTHER_ACCOUNT }),
        order({ id: "gone", status: "cancelled" })
      ]
    );
    expect(current).toEqual([
      {
        id: "latest",
        state: "awaited",
        means: "transfer",
        paid: { amount: { units: 10000n, scale: 2 }, currency: "CHF" },
        sats: null,
        rate: null,
        createdAt: Math.floor(NOW / 1000) - 3600,
        deliveredAt: null
      }
    ]);
  });

  it("awaits no transfer once a transaction of the card came after it, nor after a week", () => {
    const after = group({ creation_date: new Date(NOW - 1800_000).toISOString() });
    expect(topUpsOf([after], [order()]).current).toEqual([]);
    const old = order({ createdAt: Math.floor((NOW - BUY_AWAITED_MS) / 1000) - 1 });
    expect(topUpsOf([], [old]).current).toEqual([]);
  });

  it("refuses a list out of shape", () => {
    expect(() => readTransactionGroups({ groups: [] })).toThrow();
    expect(() => readTransactionGroups(Array.from({ length: 21 }, () => group()))).toThrow();
    expect(() => readTransactionGroups([group({ creation_date: "yesterday" })])).toThrow();
    expect(() => readTransactionGroups([group({ dest_amount: "a lot" })])).toThrow();
  });
});

describe("the card's transactions at Mt Pelerin", () => {
  it("lists the latest twenty, newest first", async () => {
    const requests: MtpRequest[] = [];
    const api = createMtPelerinApi(async (request) => {
      requests.push(request);
      return { status: 200, body: [group()] };
    });
    const groups = await api.listTransactionGroups("jwt");
    expect(groups.map((read) => read.id)).toEqual(["g1"]);
    expect(requests).toEqual([
      {
        method: "GET",
        path: "/transaction_groups",
        token: "jwt",
        query: {
          "filter[limit]": "20",
          "filter[skip]": "0",
          "filter[order]": "creation_date DESC"
        }
      }
    ]);
  });
});
