import { bytesToHex } from "@noble/hashes/utils.js";
import { renderHook, waitFor } from "@testing-library/react-native";

import { cardFinal, readCard, settleCard } from "@/features/payment-link/card-settle";
import { finalizePendingLink } from "@/features/payment-link/finalize";
import {
  findOwnerFinalJobs,
  linkHolders,
  publishOwnerFinal
} from "@/features/payment-link/owner-finals";
import { useShownCardSale } from "@/features/payment-link/useShownCardSale";
import { cancelLink, cancelOpenLinks } from "@/features/team/cancel-links";
import { FINAL_DELAY_SECONDS, type Settlement } from "@/features/terminal/useSale";
import { encodeWalletSecret } from "@/lib/breez/secret";
import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { newCardReturn } from "@/lib/payment-link/card-announcement";
import {
  createPaymentLink,
  fetchPaymentLink,
  publishPaymentLink,
  type PaymentLink
} from "@/lib/payment-link/link";
import type { LinkCard, PaymentLinkPayload } from "@/lib/payment-link/payload";
import {
  clearPendingLinks,
  loadPendingLinks,
  markPhoneCardSale,
  pendingOf,
  savePendingLink
} from "@/lib/payment-link/pending";
import { createPaymentLink as createStripeLink } from "@/lib/tap-to-pay/stripe-api";
import {
  deriveLinkOwner,
  deriveMemberKeys,
  deriveRegistryKey,
  deriveRegistryReader,
  deriveTeamKeys,
  memberSecret
} from "@/lib/team/keys";
import { linkEvent, publishMemberRecord } from "@/lib/team/member-records";

import { makeInvoice, metadataHash, preimagePair } from "../../jest/lightning";
import type * as RelaysFake from "../../jest/nostr-relays";
import {
  addStripeAccount,
  ALL_PERMISSIONS,
  payStripeLink,
  revokeStripeKey,
  stripeCalls,
  stripeOffline,
  stripePaymentLinks,
  TERMINAL_PERMISSIONS
} from "../../jest/stripe-api";
import { fakeStripeKey } from "../../jest/stripe-keys";

// Mainnet: invoices of "bc" (the app config has no network under Jest).
jest.mock("../lib/breez/config", () => ({
  ...jest.requireActual("../lib/breez/config"),
  getBreezNetwork: () => "mainnet"
}));

/** The Stripe key this device holds for the business, null without. */
let mockKey: string | null = null;
jest.mock("../features/payment-link/card-link", () => ({
  ...jest.requireActual("../features/payment-link/card-link"),
  stripeKeyOf: async () => mockKey
}));
jest.mock("../features/terminal/profile-cache", () => ({
  ...jest.requireActual("../features/terminal/profile-cache"),
  getTerminalProfile: async () => ({})
}));

const relays = jest.requireMock<typeof RelaysFake>("../lib/nostr/relay");

// A BIP-39 test mnemonic (all-zero entropy), never a real wallet's.
const MNEMONIC =
  "abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about";
const team = deriveTeamKeys(encodeWalletSecret({ mnemonic: MNEMONIC }));
const MEMBER = "0123456789abcdef0123456789abcdef";
const memberKeys = deriveMemberKeys(memberSecret(team, MEMBER));
const holders = linkHolders(
  team,
  [{ id: MEMBER, name: "Alice", role: "employee", invitedAt: 1789990000 }],
  []
);
const KEY = fakeStripeKey("rk", "live", "51FakeKeyOfTheBusiness");
const TEST_KEY = fakeStripeKey("rk", "test", "51FakeKeyOfTheBusiness");
const ADDRESS = "sattleme02c6047f94@breez.tips";
const ORIGIN = "https://web.example";
const START = Date.UTC(2026, 9, 3, 13, 10, 30) / 1000;
const END = START + 600;
const DURING = START + 120;
const FINAL = END + FINAL_DELAY_SECONDS;

const EXPIRED: Settlement = {
  status: "expired",
  received: 0n,
  accepted: false,
  due: null,
  point: null,
  lightning: [],
  onchain: null,
  finalFrom: FINAL
};

/** The sale paid over Lightning, at the point of 13:00 (50 000 CHF/BTC). */
function paidInBitcoin(): Settlement {
  const { paymentHash, preimage } = preimagePair(1);
  const pr = makeInvoice({
    amountMsat: 49_000_000n,
    paymentHash,
    descriptionHash: metadataHash(`[["text/plain","Fine Bakery"]]`),
    timestamp: START,
    expirySeconds: 600
  });
  return {
    ...EXPIRED,
    status: "paid",
    received: 49_000n,
    due: 49_000n,
    point: { hour: START - (START % 3600), rate: 50_000 },
    lightning: [
      {
        invoice: {
          pr,
          decoded: decodeBolt11(pr)!,
          verifyUrl: `https://breez.tips/verify/${paymentHash}`
        },
        preimage
      }
    ],
    finalFrom: START
  };
}

/** A Stripe Payment Link made with `key`, as the sale's link carries it. */
async function stripeCard(key = KEY): Promise<LinkCard> {
  const { back, secret } = newCardReturn();
  const { id, url, livemode } = await createStripeLink(
    { key },
    {
      amount: 2450,
      currency: "CHF",
      name: "Fine Bakery",
      description: "",
      returnUrl: `${ORIGIN}/pay?card=${secret}`
    }
  );
  return { id, url, back, ...(livemode ? {} : { test: true as const }) };
}

/** An employee's link with a bank card, on the relays, in its records and kept on its device. */
async function cardSale(card?: LinkCard) {
  const saleKey = new Uint8Array(32).fill(7);
  const payload: PaymentLinkPayload = {
    version: 3,
    businessName: "Fine Bakery",
    lightningAddress: ADDRESS,
    fiat: { minor: 2450, digits: 2, currency: "CHF" },
    note: "Table 4",
    onchainAddress: null,
    endsAt: END,
    registryKey: bytesToHex(deriveRegistryKey(team)),
    registryReader: deriveRegistryReader(team).publicKey,
    owner: deriveLinkOwner(team).publicKey,
    card: card ?? (await stripeCard())
  };
  const link = createPaymentLink(payload, ORIGIN, START + 30, saleKey);
  await publishPaymentLink(link);
  await publishMemberRecord(
    memberKeys,
    linkEvent(memberKeys, {
      version: 1,
      link: link.id,
      saleKey: bytesToHex(saleKey),
      createdAt: START + 30,
      onchainTag: null,
      relays: [...link.relays],
      sealedKey: "A".repeat(200)
    }),
    link.relays
  );
  await savePendingLink(link);
  return { link, pending: pendingOf(link), card: payload.card! };
}

/** The final version a payer's page shows of `link`; null without one. */
async function shownFinal(link: PaymentLink) {
  const better = jest.fn();
  const lookup = await fetchPaymentLink({ kind: "sale", author: link.id, key: link.key }, "bc", {
    onBetter: better
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const last = better.mock.calls.at(-1)?.[0] ?? (lookup.status === "found" ? lookup.value : null);
  return last?.kind === "sale" ? last.sale.final : null;
}

const isOpen = (id: string) => stripePaymentLinks().find((link) => link.id === id)?.active;

beforeEach(() => {
  relays.resetRelays();
  mockKey = KEY;
  addStripeAccount({ key: KEY, permissions: [...ALL_PERMISSIONS] });
});

describe("a payment link's bank card, read at Stripe", () => {
  it("is paid only once Stripe says so, and closes on demand in the same answer", async () => {
    const card = await stripeCard();
    expect(await readCard(card, false)).toBe("unpaid");
    expect(isOpen(card.id)).toBe(true);
    expect(await readCard(card, true)).toBe("unpaid");
    expect(isOpen(card.id)).toBe(false);
    expect(payStripeLink(card.id)).toBe(false);

    const other = await stripeCard();
    expect(payStripeLink(other.id)).toBe(true);
    expect(await readCard(other, false)).toBe("paid");
  });

  it("is unreachable without an answer, gone when this device cannot tell", async () => {
    const card = await stripeCard();
    stripeOffline();
    expect(await readCard(card, true)).toBe("unreachable");
    stripeOffline(false);

    // The permission withdrawn, the key revoked, another account's, none.
    revokeStripeKey(KEY);
    addStripeAccount({ key: KEY, permissions: [...TERMINAL_PERMISSIONS] });
    expect(await readCard(card, false)).toBe("gone");
    revokeStripeKey(KEY);
    expect(await readCard(card, false)).toBe("gone");
    addStripeAccount({ key: KEY, permissions: [...ALL_PERMISSIONS] });
    expect(await readCard(card, false)).toBe("gone");
    mockKey = null;
    const calls = stripeCalls.length;
    expect(await readCard(card, false)).toBe("gone");
    expect(stripeCalls).toHaveLength(calls);
  });

  it("never reads a live link with a test key, nor the reverse", async () => {
    const live = await stripeCard();
    addStripeAccount({ key: TEST_KEY, permissions: [...ALL_PERMISSIONS] });
    const test = await stripeCard(TEST_KEY);
    expect(test.test).toBe(true);
    expect(await readCard(test, false)).toBe("gone");
    mockKey = TEST_KEY;
    expect(await readCard(test, false)).toBe("unpaid");
    expect(await readCard(live, false)).toBe("gone");
  });
});

describe("what it makes of the final version", () => {
  const verdict = async (
    card: LinkCard | undefined,
    settlement: Settlement | null,
    now: number,
    owner = false
  ) => settleCard({ card, endsAt: END }, settlement, now, owner);

  it("without a card, waits for the sale's settlement alone", async () => {
    expect(await verdict(undefined, null, DURING)).toBe("notReady");
    expect(await verdict(undefined, EXPIRED, END + 60)).toBe("notReady");
    expect(await verdict(undefined, EXPIRED, FINAL)).toBe("usual");
    expect(stripeCalls).toEqual([]);
  });

  it("unpaid, leaves the page open while the sale lasts, closes it from its end on", async () => {
    const card = await stripeCard();
    expect(await verdict(card, null, DURING)).toBe("notReady");
    expect(isOpen(card.id)).toBe(true);
    expect(await verdict(card, EXPIRED, END)).toBe("notReady");
    expect(isOpen(card.id)).toBe(false);
    expect(await verdict(card, EXPIRED, FINAL)).toBe("usual");
  });

  it("paid, settles the sale at once, twice when bitcoin came too", async () => {
    const card = await stripeCard();
    payStripeLink(card.id);
    expect(await verdict(card, null, DURING)).toBe("card");
    expect(await verdict(card, EXPIRED, END + 60)).toBe("card");
    expect(await verdict(card, paidInBitcoin(), DURING)).toBe("paidTwice");
    // Its transactions not deep enough yet: they come first.
    expect(await verdict(card, { ...paidInBitcoin(), finalFrom: FINAL }, DURING)).toBe("notReady");
  });

  it("out of reach, never tells an unpaid sale; a bitcoin payment is told all the same", async () => {
    const card = await stripeCard();
    stripeOffline();
    expect(await verdict(card, null, DURING)).toBe("failed");
    expect(await verdict(card, EXPIRED, FINAL)).toBe("failed");
    expect(await verdict(card, EXPIRED, FINAL, true)).toBe("failed");
    expect(await verdict(card, paidInBitcoin(), DURING)).toBe("usual");
  });

  it("gone, leaves an unpaid sale to the owner, whose account settles it as without a card", async () => {
    const card = await stripeCard();
    mockKey = null;
    expect(await verdict(card, EXPIRED, FINAL)).toBe("notReady");
    expect(await verdict(card, EXPIRED, FINAL, true)).toBe("usual");
    expect(await verdict(card, null, DURING, true)).toBe("notReady");
    expect(await verdict(card, paidInBitcoin(), DURING)).toBe("usual");
  });
});

describe("what a card held to the phone makes of the final version", () => {
  const verdict = async (card: LinkCard | undefined, settlement: Settlement | null = null) =>
    settleCard({ card, endsAt: END }, settlement, DURING, false, true);

  it("settles the sale at once, its page closed while it lasts", async () => {
    const card = await stripeCard();
    expect(await verdict(card)).toBe("card");
    expect(isOpen(card.id)).toBe(false);
    expect(await verdict(undefined)).toBe("card");
    expect(await verdict(card, EXPIRED)).toBe("card");
  });

  it("tells the sale paid twice, by its own card or in bitcoin", async () => {
    const card = await stripeCard();
    expect(await verdict(card, paidInBitcoin())).toBe("paidTwice");
    expect(await verdict(card, { ...paidInBitcoin(), finalFrom: FINAL })).toBe("notReady");
    const paid = await stripeCard();
    payStripeLink(paid.id);
    expect(await verdict(paid)).toBe("cardTwice");
  });

  it("waits for Stripe to close its page, but where this device can no longer", async () => {
    const card = await stripeCard();
    stripeOffline();
    expect(await verdict(card)).toBe("failed");
    stripeOffline(false);
    mockKey = null;
    expect(await verdict(card)).toBe("card");
  });
});

describe("the final version of a link whose sale a card held to the phone paid", () => {
  const PHONE = { paymentIntent: "pi_Fake1" };
  afterEach(() => clearPendingLinks());

  it("is published once its page is closed, the link then forgotten", async () => {
    const { link, pending, card } = await cardSale();
    await markPhoneCardSale(pending.key, PHONE);
    const twice = jest.fn();
    stripeOffline();
    expect(await finalizePendingLink(pending, null, DURING, null, twice)).toBe("failed");
    expect(await shownFinal(link)).toBeNull();
    expect(await loadPendingLinks("bc")).toHaveLength(1);
    stripeOffline(false);
    expect(await finalizePendingLink(pending, null, DURING, null, twice)).toBe("published");
    expect(isOpen(card.id)).toBe(false);
    expect(await shownFinal(link)).toMatchObject({ status: "expired", card: { at: DURING } });
    expect(await loadPendingLinks("bc")).toEqual([]);
    expect(twice).not.toHaveBeenCalled();
  });

  it("tells when the card paid, however late it is published", async () => {
    const { link, pending } = await cardSale();
    await markPhoneCardSale(pending.key, { ...PHONE, paidAt: DURING });
    expect(await finalizePendingLink(pending, EXPIRED, FINAL, null)).toBe("published");
    expect(await shownFinal(link)).toMatchObject({ status: "expired", card: { at: DURING } });
  });

  it("names the card to refund: its own, or the phone's once bitcoin paid it", async () => {
    const twice = jest.fn();
    const own = await cardSale();
    payStripeLink(own.card.id);
    await markPhoneCardSale(own.pending.key, PHONE);
    await finalizePendingLink(own.pending, null, DURING, null, twice);
    expect(twice).toHaveBeenLastCalledWith(own.card, true);

    relays.resetRelays();
    const bitcoin = await cardSale();
    await finalizePendingLink(bitcoin.pending, paidInBitcoin(), DURING, null, twice);
    expect(twice).toHaveBeenLastCalledWith(PHONE);
    expect(await shownFinal(bitcoin.link)).toMatchObject({ status: "paid", received: 49_000n });
  });
});

describe("the final version of a link paid by card", () => {
  it("is published by the device that made it, while its sale lasts, without the owner", async () => {
    const { link, pending, card } = await cardSale();
    expect(await finalizePendingLink(pending, null, DURING, null)).toBe("notReady");
    expect(await shownFinal(link)).toBeNull();

    payStripeLink(card.id);
    expect(await finalizePendingLink(pending, null, DURING, null)).toBe("published");
    expect(await shownFinal(link)).toMatchObject({
      status: "expired",
      received: 0n,
      card: { at: DURING },
      link: link.id
    });
    expect(await loadPendingLinks("bc")).toEqual([]);
  });

  it("waits on a device without the key, until the owner's account publishes it", async () => {
    const { link, pending, card } = await cardSale();
    payStripeLink(card.id);
    mockKey = null;
    expect(await finalizePendingLink(pending, EXPIRED, FINAL, null)).toBe("notReady");
    expect(await shownFinal(link)).toBeNull();

    mockKey = KEY;
    // Between the sale's end and its device's time to settle it: a card is settled all the same.
    const [job] = (await findOwnerFinalJobs(team, holders, ADDRESS, END + 60))!;
    expect(await publishOwnerFinal(team, job!, null, END + 60)).toBe("published");
    expect(await shownFinal(link)).toMatchObject({ status: "expired", card: { at: END + 60 } });

    mockKey = null;
    expect(await finalizePendingLink(pending, null, END + 90, null)).toBe("alreadyFinal");
    expect(await loadPendingLinks("bc")).toEqual([]);
  });

  it("is never told unpaid while Stripe is out of reach", async () => {
    const { link, pending, card } = await cardSale();
    payStripeLink(card.id);
    stripeOffline();
    expect(await finalizePendingLink(pending, EXPIRED, FINAL, null)).toBe("failed");
    const [job] = (await findOwnerFinalJobs(team, holders, ADDRESS, FINAL + 3600))!;
    expect(await publishOwnerFinal(team, job!, EXPIRED, FINAL + 3600)).toBe("failed");
    expect(await shownFinal(link)).toBeNull();
    stripeOffline(false);
    expect(await publishOwnerFinal(team, job!, EXPIRED, FINAL + 3600)).toBe("published");
    expect(await shownFinal(link)).toMatchObject({ card: { at: FINAL + 3600 } });
  });

  it("unpaid, is the usual one, its page closed", async () => {
    const { link, pending, card } = await cardSale();
    expect(await finalizePendingLink(pending, EXPIRED, FINAL, null)).toBe("published");
    expect(isOpen(card.id)).toBe(false);
    const final = await shownFinal(link);
    expect(final).toMatchObject({ status: "expired" });
    expect(final).not.toHaveProperty("card");
  });

  it("paid in bitcoin too, is the bitcoin payment's, and the merchant is told", async () => {
    const { link, pending, card } = await cardSale();
    payStripeLink(card.id);
    const twice = jest.fn();
    expect(await finalizePendingLink(pending, paidInBitcoin(), DURING, null, twice)).toBe(
      "published"
    );
    expect(twice).toHaveBeenCalledWith(card);
    expect(await shownFinal(link)).toMatchObject({ status: "paid", received: 49_000n });
  });

  it("paid in bitcoin alone, closes its page and tells nothing", async () => {
    const { link, card } = await cardSale();
    const [job] = (await findOwnerFinalJobs(team, holders, ADDRESS, DURING))!;
    const twice = jest.fn();
    expect(await publishOwnerFinal(team, job!, paidInBitcoin(), DURING, twice)).toBe("published");
    expect(twice).not.toHaveBeenCalled();
    expect(isOpen(card.id)).toBe(false);
    expect(await shownFinal(link)).toMatchObject({ status: "paid" });
  });

  it("names its author and the time Stripe was read", () => {
    expect(cardFinal("ab".repeat(32), DURING)).toEqual({
      status: "expired",
      received: "0",
      due: null,
      point: null,
      lightning: [],
      onchain: null,
      link: "ab".repeat(32),
      card: { at: DURING }
    });
  });
});

describe("the bank card of the sale shown", () => {
  it("settles its link only once all its bitcoin payments answered", async () => {
    const { link, pending, card } = await cardSale();
    payStripeLink(card.id);
    const { result, rerender } = await renderHook(
      ({ answered }: { answered: boolean }) =>
        useShownCardSale(pending, { waiting: true, answered, ended: false, shown: true }),
      { initialProps: { answered: false } }
    );
    await waitFor(() => expect(result.current).toMatchObject({ phase: "paid" }));
    expect(await shownFinal(link)).toBeNull();
    expect(await loadPendingLinks("bc")).toHaveLength(1);
    await rerender({ answered: true });
    await waitFor(async () =>
      expect(await shownFinal(link)).toMatchObject({ card: { at: expect.any(Number) } })
    );
  });
});

describe("canceling a link that takes a bank card", () => {
  const ref = (link: PaymentLink) => ({ author: link.id, key: link.key, relays: link.relays });

  it("closes its page before it cancels it", async () => {
    const { link, card } = await cardSale();
    expect(await cancelLink(team, ref(link), DURING)).toBe("canceled");
    expect(isOpen(card.id)).toBe(false);
    expect(await shownFinal(link)).toMatchObject({ status: "canceled" });
  });

  it("finds it paid by card: received, now and when asked again", async () => {
    const { link, card } = await cardSale();
    payStripeLink(card.id);
    expect(await cancelLink(team, ref(link), DURING)).toBe("received");
    expect(await shownFinal(link)).toMatchObject({ status: "expired", card: {} });
    expect(await cancelLink(team, ref(link), DURING)).toBe("received");
  });

  it("cancels nothing while Stripe is out of reach", async () => {
    const { link } = await cardSale();
    stripeOffline();
    expect(await cancelLink(team, ref(link), DURING)).toBe("unreachable");
    expect(await cancelOpenLinks(team, holders[0]!, { now: DURING })).toBe("unreachable");
    expect(await shownFinal(link)).toBeNull();
  });

  it("cancels it as any other once Stripe is disconnected", async () => {
    const { link } = await cardSale();
    mockKey = null;
    expect(await cancelLink(team, ref(link), DURING)).toBe("canceled");
  });

  it("removes an employee whose link was paid by card, its final version kept", async () => {
    const { link, card } = await cardSale();
    payStripeLink(card.id);
    expect(await cancelOpenLinks(team, holders[0]!, { now: DURING })).toBe("canceled");
    expect(await shownFinal(link)).toMatchObject({ card: {} });
  });
});
