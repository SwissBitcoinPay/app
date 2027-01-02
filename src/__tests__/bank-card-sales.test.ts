import { bytesToHex } from "@noble/hashes/utils.js";

import { DEFAULT_RELAYS } from "@/config/relays";
import { bankCardText, type ActivityFormat } from "@/features/activity/format";
import { readOwnerRecords, withoutRemoved } from "@/features/activity/load";
import {
  memberActivity,
  ownerActivity,
  type ActivityItem,
  type BankCardSale,
  type DeclaredSale,
  type LinkInfo,
  type ReceiptLink,
  type RecordedSale
} from "@/features/activity/model";
import { netPartOf } from "@/features/activity/parts";
import { exportRows } from "@/features/wallet/export/rows";
import { encodeWalletSecret } from "@/lib/breez/secret";
import type { WalletPayment } from "@/lib/breez/types";
import { openRecord, sealRecord } from "@/lib/nostr/record";
import { deriveSaleKeys } from "@/lib/registry/registry";
import {
  deriveMemberKeys,
  deriveTeamKeys,
  memberSecret,
  ownerDeviceSecret,
  recordAddress
} from "@/lib/team/keys";
import {
  bankCardSaleEvent,
  fetchMemberRecords,
  memberRecordsOf,
  publishMemberRecord,
  saleEvent,
  type MemberBankCardSale,
  type MemberSale
} from "@/lib/team/member-records";
import type { TeamMember } from "@/lib/team/roster";

import type * as RelaysFake from "../../jest/nostr-relays";

// Mainnet: the network the owner's read names (the app config has no network under Jest).
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));

// The in-memory relays of jest.setup.ts.
const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

// A BIP-39 test mnemonic (all-zero entropy), never a real wallet's.
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const team = deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC }));
const MEMBER = "0123456789abcdef0123456789abcdef";
const DEVICE = "d1".repeat(16);
const member: TeamMember = { id: MEMBER, name: "Léa", role: "employee", invitedAt: 1789990000 };
const memberKeys = deriveMemberKeys(memberSecret(team, MEMBER));
const deviceKeys = deriveMemberKeys(ownerDeviceSecret(team, DEVICE));
const LEA = { kind: "member", id: MEMBER, name: "Léa" } as const;

const NOW = 1_790_000_000;
const CHF = (minor: number) => ({ minor, digits: 2, currency: "CHF" });
/** A PaymentIntent's id, as Stripe writes them (test data, no real payment). */
const PI = "pi_3QhTestPaymentIntent01";
const SALE_KEY = new Uint8Array(32).fill(5);
const SALE = deriveSaleKeys(SALE_KEY).nostr.publicKey;

const card: MemberBankCardSale = {
  version: 1,
  sale: SALE,
  saleKey: bytesToHex(SALE_KEY),
  fiat: CHF(2450),
  note: "Table 12",
  paidAt: NOW,
  stripe: { paymentIntent: PI, brand: "visa", last4: "4242" }
};

/** The invoice the point of sale showed for the same sale, before the card paid it. */
const shown: MemberSale = {
  version: 1,
  paymentHash: "ab".repeat(32),
  sats: "27700",
  fiat: CHF(2450),
  note: "Table 12",
  verifyUrl: `https://breez.tips/lnurlpay/verify/${"ab".repeat(32)}`,
  createdAt: NOW - 60,
  expiresAt: NOW + 540,
  paidAt: null,
  onchainAddress: null,
  onchainTag: null,
  sale: SALE,
  saleKey: bytesToHex(SALE_KEY)
};

beforeEach(() => relays.resetRelays());

describe("a sale paid by bank card's record (team-sale-card)", () => {
  it("is read back as written, one per payment, apart from the sale's invoices", async () => {
    const earlier: MemberBankCardSale = {
      ...card,
      sale: "ef".repeat(32),
      saleKey: "ee".repeat(32),
      fiat: { minor: 4200, digits: 2, currency: "EUR" },
      note: "",
      paidAt: NOW - 3600,
      // A payment of Stripe's test mode (the staging app's).
      stripe: { paymentIntent: "pi_3QhTestPaymentIntent02", brand: null, last4: null, test: true }
    };
    await publishMemberRecord(memberKeys, saleEvent(memberKeys, shown), DEFAULT_RELAYS);
    await publishMemberRecord(memberKeys, bankCardSaleEvent(memberKeys, earlier), DEFAULT_RELAYS);
    await publishMemberRecord(memberKeys, bankCardSaleEvent(memberKeys, card), DEFAULT_RELAYS);
    // The same payment recorded again (a device that resumed it): still one.
    await publishMemberRecord(memberKeys, bankCardSaleEvent(memberKeys, card), DEFAULT_RELAYS);

    const records = await fetchMemberRecords(memberKeys, NOW - 7200, DEFAULT_RELAYS);
    expect(records?.sales).toEqual([shown]);
    expect(records?.bankCardSales).toEqual([card, earlier]);
    // Dated when it was paid.
    expect(bankCardSaleEvent(memberKeys, card).created_at).toBe(NOW);
    // Read with the sales only.
    const events = [...(relays.stored.get(DEFAULT_RELAYS[0]) ?? [])];
    expect(
      memberRecordsOf(memberKeys, events, { sales: false, links: true }).bankCardSales
    ).toEqual([]);
    // Nothing of it shows on the relays: neither its payment, its card nor its note.
    for (const event of events) {
      for (const hidden of [PI, "4242", "Table 12"]) {
        expect(JSON.stringify(event.tags)).not.toContain(hidden);
        expect(event.content).not.toContain(hidden);
      }
    }
  });

  it("is of a type an app from before ignores, at an address of its PaymentIntent", () => {
    const fixed = deriveMemberKeys(new Uint8Array(32).fill(7));
    const event = bankCardSaleEvent(fixed, card);
    // Never change it: the records of every device are there.
    expect(event.tags).toContainEqual([
      "d",
      "69b9640a491f22d46d2189ba3af4144d5a9b0eb8dc40f75605b90af609d515d2"
    ]);
    // The member's records' address key, over the payment's id (src/lib/team/keys.ts).
    expect(recordAddress(fixed, `sale-card:${PI}`)).toBe(
      "69b9640a491f22d46d2189ba3af4144d5a9b0eb8dc40f75605b90af609d515d2"
    );
    // A reader of the bitcoin sales' types alone (an app from before) opens nothing of it.
    for (const type of ["team-sale", "team-sale-onchain"]) {
      expect(
        openRecord(event, {
          type,
          encryptionKey: fixed.records.encryptionKey,
          address: () => true,
          author: fixed.nostr.publicKey,
          parse: (value) => value
        })
      ).toBeNull();
    }
    expect(memberRecordsOf(fixed, [event]).sales).toEqual([]);
  });

  it("is left out when anything of it is not valid, or at another payment's address", async () => {
    const bad: unknown[] = [
      { ...card, fiat: CHF(0) },
      { ...card, fiat: { minor: 2450, digits: 5, currency: "CHF" } },
      { ...card, fiat: { minor: 2450, digits: 2, currency: "chf" } },
      // Never in sats: a card pays an amount in a currency.
      { ...card, fiat: { minor: 27_700, digits: 0, currency: "SAT" } },
      { ...card, note: "x".repeat(201) },
      { ...card, sale: "not hex" },
      { ...card, saleKey: undefined },
      { ...card, paidAt: -1 },
      { ...card, paidAt: NOW + 0.5 },
      { ...card, stripe: null },
      { ...card, stripe: { ...card.stripe, brand: "" } },
      { ...card, stripe: { ...card.stripe, brand: "<visa>" } },
      { ...card, stripe: { ...card.stripe, last4: "424" } },
      { ...card, stripe: { ...card.stripe, last4: 4242 } },
      { ...card, stripe: { ...card.stripe, brand: undefined } },
      // Its mode is marked `true` or not at all.
      { ...card, stripe: { ...card.stripe, test: false } },
      { ...card, stripe: { ...card.stripe, test: "true" } },
      { ...card, version: 2 }
    ];
    // Each at the address of a payment of its own, which it names: only what it says is wrong.
    for (const [n, value] of bad.entries()) {
      const paymentIntent = `pi_3QhBadRecord${n}`;
      const { stripe } = value as { stripe: object | null };
      await publishMemberRecord(
        memberKeys,
        sealRecord({
          type: "team-sale-card",
          value: { ...(value as object), stripe: stripe && { ...stripe, paymentIntent } },
          signer: memberKeys.nostr.secretKey,
          encryptionKey: memberKeys.records.encryptionKey,
          address: recordAddress(memberKeys, `sale-card:${paymentIntent}`),
          createdAt: NOW
        }),
        DEFAULT_RELAYS
      );
    }
    // A PaymentIntent's id of another kind of Stripe object, or none.
    for (const paymentIntent of ["ch_3QhTestCharge01", "pi_", "pi_3Qh/../x"]) {
      await publishMemberRecord(
        memberKeys,
        bankCardSaleEvent(memberKeys, { ...card, stripe: { ...card.stripe, paymentIntent } }),
        DEFAULT_RELAYS
      );
    }
    // Sealed at the address of another payment: not this record.
    await publishMemberRecord(
      memberKeys,
      sealRecord({
        type: "team-sale-card",
        value: card,
        signer: memberKeys.nostr.secretKey,
        encryptionKey: memberKeys.records.encryptionKey,
        address: recordAddress(memberKeys, "sale-card:pi_3QhAnotherPayment"),
        createdAt: NOW
      }),
      DEFAULT_RELAYS
    );
    // Signed by another member's key.
    const other = deriveMemberKeys(memberSecret(team, "fedcba9876543210fedcba9876543210"));
    const forged = bankCardSaleEvent(other, card);
    expect(memberRecordsOf(memberKeys, [forged]).bankCardSales).toEqual([]);

    const records = await fetchMemberRecords(memberKeys, 0, DEFAULT_RELAYS);
    expect(records?.bankCardSales).toEqual([]);
  });
});

describe("the owner's records, with the sales paid by bank card", () => {
  it("tell who took each: an employee, or one of the owner's devices", async () => {
    const own: MemberBankCardSale = {
      ...card,
      sale: "ef".repeat(32),
      paidAt: NOW - 60,
      stripe: { paymentIntent: "pi_3QhTestPaymentIntent03", brand: "mastercard", last4: "0005" }
    };
    await publishMemberRecord(memberKeys, bankCardSaleEvent(memberKeys, card), DEFAULT_RELAYS);
    await publishMemberRecord(deviceKeys, bankCardSaleEvent(deviceKeys, own), DEFAULT_RELAYS);

    const records = await readOwnerRecords(team, [member], NOW + 60, null, [
      { id: DEVICE, addedAt: 0 }
    ]);
    expect(records.unread).toBe(0);
    expect(records.sales).toEqual([]);
    expect(records.bankCardSales).toEqual(
      expect.arrayContaining([
        {
          sale: SALE,
          fiat: CHF(2450),
          note: "Table 12",
          paidAt: NOW,
          stripe: { paymentIntent: PI, brand: "visa", last4: "4242" },
          // No profile published: her initials.
          by: { ...LEA, avatar: null }
        },
        {
          sale: "ef".repeat(32),
          fiat: CHF(2450),
          note: "Table 12",
          paidAt: NOW - 60,
          stripe: own.stripe,
          by: { kind: "you" }
        }
      ])
    );
    expect(records.bankCardSales).toHaveLength(2);
    // An employee removed since: her records are no longer read, nor her card sales.
    expect(withoutRemoved(records, []).bankCardSales.map(({ by }) => by)).toEqual([
      { kind: "you" }
    ]);
  });
});

/** A link's final version paid in bitcoin. */
const PAID = { status: "paid", received: 27_700n, due: 27_700n, card: undefined } as const;

const ownerCard: BankCardSale = {
  sale: SALE,
  fiat: CHF(2450),
  note: "Table 12",
  paidAt: NOW - 100,
  stripe: { paymentIntent: PI, brand: "visa", last4: "4242" },
  by: LEA
};

/** The invoice shown for `sale`, not paid, open until after NOW. */
function openInvoice(sale: string, n: number): RecordedSale {
  return {
    paymentHash: n.toString(16).padStart(64, "0"),
    fiat: CHF(2450),
    note: "Table 12",
    sats: 27_700n,
    createdAt: NOW - 200,
    expiresAt: NOW + 400,
    paidAt: null,
    sale,
    underpaid: null,
    by: LEA
  };
}

function payment(over: Partial<WalletPayment> & { id: string }): WalletPayment {
  return {
    direction: "receive",
    status: "completed",
    amountSats: 19_999n,
    feeSats: 0n,
    timestamp: NOW - 300,
    network: "lightning",
    ...over
  };
}

describe("a sale paid by bank card in the activity", () => {
  it("is a row of its own for the owner: its amount, who took it, no sats nor wallet payment", () => {
    const yours: BankCardSale = {
      ...ownerCard,
      sale: "ef".repeat(32),
      note: "",
      paidAt: NOW - 50,
      stripe: { paymentIntent: "pi_3QhTestPaymentIntent03", brand: null, last4: null },
      by: { kind: "you" }
    };
    const items = ownerActivity({
      payments: [],
      declarations: new Map(),
      links: [],
      sales: [],
      // Read twice (two devices' records): one row.
      bankCardSales: [ownerCard, yours, ownerCard],
      now: NOW
    });
    expect(items).toEqual([
      {
        id: "bank-card:pi_3QhTestPaymentIntent03",
        source: "pos",
        timestamp: NOW - 50,
        note: "",
        fiat: CHF(2450),
        sats: null,
        state: null,
        rest: null,
        by: { kind: "you" },
        payments: [],
        link: null,
        bankCard: { paymentIntent: "pi_3QhTestPaymentIntent03", brand: null, last4: null }
      },
      {
        id: `bank-card:${PI}`,
        source: "pos",
        timestamp: NOW - 100,
        note: "Table 12",
        fiat: CHF(2450),
        sats: null,
        state: null,
        rest: null,
        by: LEA,
        payments: [],
        link: null,
        bankCard: { paymentIntent: PI, brand: "visa", last4: "4242" }
      }
    ]);
  });

  it("hides the invoice its point of sale showed for that sale, for the owner and the employee", () => {
    const other = openInvoice("cd".repeat(32), 2);
    const sales = [openInvoice(SALE, 1), other];
    const owner = ownerActivity({
      payments: [],
      declarations: new Map(),
      links: [],
      sales,
      bankCardSales: [ownerCard],
      now: NOW
    });
    expect(owner.map(({ id, state }) => [id, state])).toEqual([
      [`bank-card:${PI}`, null],
      [`sale:${other.paymentHash}`, "open"]
    ]);
    // Without its card's record (not read yet): the invoice shows open, as before.
    expect(
      ownerActivity({ payments: [], declarations: new Map(), links: [], sales, now: NOW }).map(
        ({ id }) => id
      )
    ).toEqual([`sale:${"1".padStart(64, "0")}`, `sale:${other.paymentHash}`]);

    const own = memberActivity({
      sales: sales.map((sale) => ({ ...sale, by: null })),
      links: [],
      bankCardSales: [{ ...ownerCard, by: null }],
      now: NOW
    });
    expect(own.map(({ id, state, by, sats }) => [id, state, by, sats])).toEqual([
      [`bank-card:${PI}`, null, null, null],
      [`sale:${other.paymentHash}`, "open", null, null]
    ]);
  });

  it("is the one row of a sale shared as a link too, but when the link was paid as well", () => {
    const link = (final: LinkInfo["final"]): LinkInfo => ({
      id: "aa".repeat(32),
      saleAuthor: SALE,
      key: SALE_KEY,
      relays: ["wss://relay.example"],
      createdAt: NOW - 190,
      fiat: CHF(2450),
      note: "Table 12",
      endsAt: NOW + 400,
      final,
      card: { id: "plink_Fake1", url: "https://buy.stripe.com/fake1", back: "bb".repeat(32) },
      by: LEA
    });
    const byCard = (at: number): LinkInfo["final"] => ({
      status: "expired",
      received: 0n,
      due: null,
      lightning: [],
      transactions: [],
      card: { at }
    });
    const rows = (final: LinkInfo["final"], bankCardSales = [ownerCard]) => [
      ownerActivity({
        payments: [],
        declarations: new Map(),
        links: [link(final)],
        sales: [openInvoice(SALE, 1)],
        bankCardSales,
        now: NOW
      }).map(({ id }) => id),
      memberActivity({
        sales: [openInvoice(SALE, 1)],
        links: [link(final)],
        bankCardSales,
        now: NOW
      }).map(({ id }) => id)
    ];
    const phone = `bank-card:${PI}`;
    const shared = `link:${"aa".repeat(32)}`;
    // Not settled yet, then settled by the phone's payment.
    expect(rows(null)).toEqual([[phone], [phone]]);
    expect(rows(byCard(NOW - 95))).toEqual([[phone], [phone]]);
    // Paid by its own card before, or in bitcoin.
    for (const [ids] of [rows(byCard(NOW - 150)), rows({ ...byCard(0)!, ...PAID })]) {
      expect([...ids!].sort()).toEqual([phone, shared].sort());
    }
    // Another sale's card hides nothing.
    expect(rows(null, [{ ...ownerCard, sale: "ef".repeat(32) }])[0]).toContain(shared);
  });

  it("keeps its row, with the link recorded for its printed receipt", () => {
    const receipt: ReceiptLink = {
      id: "aa".repeat(32),
      key: SALE_KEY,
      relays: ["wss://relay.example"],
      sale: SALE,
      by: LEA
    };
    const common = { sales: [], links: [], receiptLinks: [receipt], bankCardSales: [ownerCard] };
    for (const rows of [
      ownerActivity({ ...common, payments: [], declarations: new Map(), now: NOW }),
      memberActivity({ ...common, now: NOW })
    ]) {
      expect(rows).toMatchObject([
        { id: `bank-card:${PI}`, source: "pos", link: null, receiptLink: receipt }
      ]);
    }
  });

  it("leaves the wallet's figures as they were: sats, days' nets and the export", () => {
    const declared: DeclaredSale = {
      author: "s1",
      fiat: CHF(1800),
      note: "Table 4",
      taker: { kind: "you" }
    };
    const paid = payment({ id: "p1", paymentHash: "aa".repeat(32) });
    const base = {
      payments: [paid],
      declarations: new Map([[paid.paymentHash!, [declared]]]),
      links: [],
      sales: [],
      now: NOW
    };
    const without = ownerActivity(base);
    const withCard = ownerActivity({ ...base, bankCardSales: [ownerCard] });
    // The other rows unchanged, and what moved in sats too.
    expect(withCard.filter((item) => !item.bankCard)).toEqual(without);
    const sats = (items: readonly ActivityItem[]) =>
      items.reduce((total, item) => total + (item.sats ?? 0n), 0n);
    expect(sats(withCard)).toBe(sats(without));
    expect(sats(withCard)).toBe(19_999n);

    // Never in a day's net, even with its amount in the display currency.
    const format = {
      value: (item: ActivityItem) =>
        item.fiat
          ? { minor: BigInt(item.fiat.minor), digits: item.fiat.digits, currency: "CHF" }
          : null
    } as unknown as ActivityFormat;
    const card = withCard.find((item) => item.bankCard)!;
    expect(netPartOf(card, format)).toBeNull();
    expect(
      netPartOf(
        withCard.find((item) => !item.bankCard)!,
        format
      )
    ).toEqual({
      way: "in",
      sats: 19_999n,
      value: { minor: 1800n, digits: 2, currency: "CHF" }
    });

    // Never a line of "Export" (its money is in Stripe), nor a reason to refuse one.
    const range = { start: NOW - 3600, end: NOW };
    expect(exportRows(withCard, range).map(({ item }) => item.id)).toEqual(
      exportRows(without, range).map(({ item }) => item.id)
    );
    expect(exportRows([card], range)).toEqual([]);
  });
});

describe("bankCardText", () => {
  it("names the card by its brand, as the cards write it, and its last 4 digits", () => {
    expect(bankCardText({ brand: "visa", last4: "4242" })).toBe("Visa •••• 4242");
    expect(bankCardText({ brand: "cartes_bancaires", last4: "1001" })).toBe("CB •••• 1001");
    expect(bankCardText({ brand: "cartesBancaires", last4: null })).toBe("CB");
    expect(bankCardText({ brand: "AMEX", last4: "0005" })).toBe("American Express •••• 0005");
    // A brand it does not know: as the SDK names it. Nothing that an object's own keys hold.
    expect(bankCardText({ brand: "girocard", last4: "1234" })).toBe("girocard •••• 1234");
    expect(bankCardText({ brand: "constructor", last4: null })).toBe("constructor");
    expect(bankCardText({ brand: null, last4: "4242" })).toBe("•••• 4242");
    expect(bankCardText({ brand: null, last4: null })).toBeNull();
  });
});
