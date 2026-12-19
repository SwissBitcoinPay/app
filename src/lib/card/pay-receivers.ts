import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

import { secureRandomBytes } from "@/lib/random";

import { getCardItem, setCardItem } from "./card-keychain";

/*
 * What this phone needs to answer a payment to its cards' pay links (pay-link.ts) without any key
 * of a card: for each card whose channel asked for them, its channel (SHA-256 of its channel's
 * secret, as the relay names it in the wake packet) and its wallet's Spark identity public key,
 * the receiver of the invoice; and the words of the pay link wallet, which makes those invoices for
 * the cards' wallets and never holds anything (the receiver is the card's wallet:
 * `receiverIdentityPublicKey`, spark-sdk 0.32.0). None of it moves money: a card receives with the
 * app closed, its pass or not, the account open or not.
 *
 * Written by the app at each channel's full sync, the account open (relay-sync.ts); read by the
 * app and the iOS extension (card-keychain.ts). On this phone only, out of its backups; gone with
 * "Log out" (wipeDevice). Same API on the web, where cards never receive: pay-receivers.web.ts.
 */

/** IRREVERSIBLE: the secure store's key of the pay links' receivers. Never rename it. */
export const CARD_PAY_RECEIVERS_KEY = "card-pay-receivers";

const FORMAT_VERSION = 1;

/** A card's channel and the wallet its pay links' invoices go to. */
export type PayReceiver = {
  cardId: string;
  walletGeneration: number;
  relayHost: string;
  /** SHA-256 of its channel's secret on `relayHost`, 64 lowercase hex digits. */
  channel: string;
  /** Its wallet's Spark identity public key, 66 lowercase hex digits. */
  receiver: string;
};

export type PayReceivers = {
  walletId: string;
  /** The pay link wallet's entropy (16 bytes: keys.ts, walletPhraseOf). A copy: wipe it after use. */
  walletEntropy: Uint8Array;
  cards: PayReceiver[];
};

const CARD_ID = /^[0-9a-f]{32}$/;
const CHANNEL = /^[0-9a-f]{64}$/;
const IDENTITY = /^0[23][0-9a-f]{64}$/;

function parseReceiver(value: unknown): PayReceiver | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { cardId, walletGeneration, relayHost, channel, receiver } = value as Record<
    string,
    unknown
  >;
  if (
    typeof cardId !== "string" ||
    !CARD_ID.test(cardId) ||
    typeof walletGeneration !== "number" ||
    !Number.isSafeInteger(walletGeneration) ||
    walletGeneration < 1 ||
    typeof relayHost !== "string" ||
    relayHost.length === 0 ||
    typeof channel !== "string" ||
    !CHANNEL.test(channel) ||
    typeof receiver !== "string" ||
    !IDENTITY.test(receiver)
  ) {
    return null;
  }
  return { cardId, walletGeneration, relayHost, channel, receiver };
}

type Stored = { walletId: string; walletEntropy: Uint8Array; cards: PayReceiver[] };

/** What is stored; `newer` when a newer app wrote it (never written over), null when none. */
function parse(text: string | null): Stored | "newer" | null {
  if (text === null) return null;
  try {
    const value = JSON.parse(text) as Record<string, unknown>;
    if (typeof value.version === "number" && value.version > FORMAT_VERSION) return "newer";
    if (
      value.version !== FORMAT_VERSION ||
      typeof value.walletId !== "string" ||
      typeof value.walletEntropy !== "string" ||
      !/^[0-9a-f]{32}$/.test(value.walletEntropy) ||
      !Array.isArray(value.cards)
    ) {
      return null;
    }
    const cards = value.cards.flatMap((card) => parseReceiver(card) ?? []);
    return { walletId: value.walletId, walletEntropy: hexToBytes(value.walletEntropy), cards };
  } catch {
    return null;
  }
}

/** The receivers of `walletId`'s cards, null when none is kept for it (or unreadable). */
export async function loadPayReceivers(walletId: string): Promise<PayReceivers | null> {
  const stored = parse(await getCardItem(CARD_PAY_RECEIVERS_KEY));
  if (stored === null || stored === "newer") return null;
  if (stored.walletId.toLowerCase() !== walletId.toLowerCase()) {
    stored.walletEntropy.fill(0);
    return null;
  }
  return stored;
}

/** One write at a time: two cards' syncs never lose each other's receiver. */
let writing: Promise<unknown> = Promise.resolve();

/**
 * Keeps `entry` for `walletId`'s card (in place of what was kept for that card), the pay link
 * wallet's words made the first time. Another wallet's receivers are dropped; a newer app's are
 * left as they are.
 */
export function keepPayReceiver(walletId: string, entry: PayReceiver): Promise<void> {
  const write = writing.then(async () => {
    const stored = parse(await getCardItem(CARD_PAY_RECEIVERS_KEY));
    if (stored === "newer") return;
    const same = stored !== null && stored.walletId.toLowerCase() === walletId.toLowerCase();
    const entropy = same ? stored.walletEntropy : secureRandomBytes(16);
    const cards = (same ? stored.cards : []).filter((card) => card.cardId !== entry.cardId);
    try {
      await setCardItem(
        CARD_PAY_RECEIVERS_KEY,
        JSON.stringify({
          version: FORMAT_VERSION,
          walletId,
          walletEntropy: bytesToHex(entropy),
          cards: [...cards, entry]
        })
      );
    } finally {
      entropy.fill(0);
      if (stored !== null && !same) stored.walletEntropy.fill(0);
    }
  });
  writing = write.catch(() => undefined);
  return write;
}
