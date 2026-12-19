// The cards' receivers of their pay links kept on the phone (src/lib/card/pay-receivers.ts): what
// the app and the iOS extension answer a pay link's payment with, no key of a card needed.
import { bytesToHex } from "@noble/hashes/utils.js";

import { getCardItem, setCardItem } from "@/lib/card/card-keychain";
import {
  CARD_PAY_RECEIVERS_KEY,
  keepPayReceiver,
  loadPayReceivers,
  type PayReceiver
} from "@/lib/card/pay-receivers";

import type * as SecureStoreFake from "../../jest/expo-secure-store";

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

const WALLET = `02${"aa".repeat(32)}`;
const OTHER_WALLET = `03${"bb".repeat(32)}`;

function receiver(cardId: string, generation = 1): PayReceiver {
  return {
    cardId,
    walletGeneration: generation,
    relayHost: "relay.sattle.me",
    channel: cardId.repeat(2),
    receiver: `03${cardId.repeat(2).slice(0, 64)}`
  };
}

const CARD = "30c19d9bfae333c1cb42a5ce6e20debb";
const OTHER_CARD = "0123456789abcdef0123456789abcdef";

beforeEach(() => {
  secureStore.items.clear();
  secureStore.sharedItems.clear();
});

describe("the pay links' receivers", () => {
  it("keeps each card's receiver, one per card, with the pay link wallet's words made once", async () => {
    expect(await loadPayReceivers(WALLET)).toBeNull();
    await keepPayReceiver(WALLET, receiver(CARD));
    const first = await loadPayReceivers(WALLET);
    expect(first?.walletEntropy).toHaveLength(16);
    // Its card programmed again: in place of what was kept for it.
    await Promise.all([
      keepPayReceiver(WALLET, receiver(CARD, 2)),
      keepPayReceiver(WALLET, receiver(OTHER_CARD))
    ]);
    const kept = await loadPayReceivers(WALLET);
    expect(kept?.cards).toEqual([receiver(CARD, 2), receiver(OTHER_CARD)]);
    expect(bytesToHex(kept!.walletEntropy)).toBe(bytesToHex(first!.walletEntropy));
    expect(JSON.parse((await getCardItem(CARD_PAY_RECEIVERS_KEY))!)).toMatchObject({
      version: 1,
      walletId: WALLET
    });
  });

  it("are another wallet's for none, and dropped when this one keeps its own", async () => {
    await keepPayReceiver(OTHER_WALLET, receiver(OTHER_CARD));
    const before = await loadPayReceivers(OTHER_WALLET);
    expect(await loadPayReceivers(WALLET)).toBeNull();
    await keepPayReceiver(WALLET, receiver(CARD));
    const kept = await loadPayReceivers(WALLET);
    expect(kept?.cards).toEqual([receiver(CARD)]);
    expect(bytesToHex(kept!.walletEntropy)).not.toBe(bytesToHex(before!.walletEntropy));
    expect(await loadPayReceivers(OTHER_WALLET)).toBeNull();
  });

  it("are none when unreadable, and never written over when a newer app wrote them", async () => {
    await setCardItem(CARD_PAY_RECEIVERS_KEY, "{");
    expect(await loadPayReceivers(WALLET)).toBeNull();
    const newer = JSON.stringify({ version: 2, walletId: WALLET });
    await setCardItem(CARD_PAY_RECEIVERS_KEY, newer);
    expect(await loadPayReceivers(WALLET)).toBeNull();
    await keepPayReceiver(WALLET, receiver(CARD));
    expect(await getCardItem(CARD_PAY_RECEIVERS_KEY)).toBe(newer);
  });

  it("drops a receiver that is not one", async () => {
    await keepPayReceiver(WALLET, receiver(CARD));
    const stored = JSON.parse((await getCardItem(CARD_PAY_RECEIVERS_KEY))!) as {
      cards: Record<string, unknown>[];
    };
    stored.cards.push({ ...receiver(OTHER_CARD), receiver: "not a key" });
    await setCardItem(CARD_PAY_RECEIVERS_KEY, JSON.stringify(stored));
    expect((await loadPayReceivers(WALLET))?.cards).toEqual([receiver(CARD)]);
  });
});
