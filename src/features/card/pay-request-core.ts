import type { TFunction } from "i18next";

import { CARD_RELAY_TIMEOUT_MS } from "@/config/card";
import type { Wallet, WalletSeed } from "@/lib/breez/types";
import type { CardState } from "@/lib/card/card-record";
import { walletPhraseOf } from "@/lib/card/keys";
import {
  MAX_PAY_LINK_SATS,
  MIN_PAY_LINK_SATS,
  PAY_LINK_DESCRIPTION_HASH,
  PAY_LINK_INVOICE_EXPIRY_SECS
} from "@/lib/card/pay-link";
import type { loadPayReceivers } from "@/lib/card/pay-receivers";
import {
  openRelayPaySession,
  type CardPayRequest,
  type RelaySessionOptions
} from "@/lib/card/relay-session";
import type { CardPayWake } from "@/lib/card/wake-packet";
import { logFailure } from "@/lib/log/log";
import { within } from "@/lib/within";

import { cardAnswerMs, type PaidCard } from "./payment-core";

/*
 * A payment to one of the cards' pay links (pay-link.ts), from its wake packet to the phone's
 * answer: the relay's session opened, what is asked read, then the pay link wallet makes an
 * invoice of that amount, committing to the links' metadata, paid to the card's own wallet
 * (pay-receivers.ts), which the relay hands to the payer. No key of the card is needed: a card
 * receives the account open or not, with the app closed, its pass on this phone or not; nothing is
 * asked of the holder, and a paused card receives too.
 *
 * The card is the one whose channel the packet names, among the account's active cards on that
 * relay whose receiver this phone keeps (kept at each channel's sync, which asks the relay for the
 * pay links). None: the payer is told the card cannot receive now.
 *
 * What the relay sends is untrusted: the amount is a whole number of sats within the links' bounds,
 * else refused. The answer leaves within what the relay says the payer still waits, a margin kept
 * (cardAnswerMs): past it, nothing is sent. The invoice is checked by the wallet layer (its amount,
 * expiry, description hash, no Spark address: Wallet.receiveHashInvoice).
 *
 * Runs in the app (payments.ts) and, without React Native, in the iOS notification service
 * extension (src/lib/engine/card-wake.ts): what differs comes as ports (PayRequestPorts).
 */

/**
 * A pay link's packet older than this is dropped: its payer waits 30 s (sattleme/relay
 * `payWaitMs`), and a minute more, as for a tap (payments.ts): a notification's time is its
 * sender's, whose clock may differ from the device's.
 */
export const PAY_WAKE_MAX_AGE_MS = 30_000 + 60_000;

export type PayRequestFailure =
  /** The relay's session could not be opened, or sent nothing usable: nothing asked. */
  | "unreachable"
  /** An amount out of the links' bounds, or a fraction of a sat. */
  | "amount"
  /** None of the account's cards on the relay has that channel, as this phone keeps them. */
  | "notYourCard"
  /** The pay link wallet made no invoice it can give. */
  | "failed"
  /** No invoice within the time its payer waits: nothing sent. */
  | "late";

export type PayRequestOutcome =
  | { outcome: "invoiced"; amountSats: bigint; card: PaidCard }
  | { outcome: "refused"; failure: PayRequestFailure; amountSats: bigint | null };

/** What the account's cards are: whose, and those on the packet's relay. */
export type PayRequestContext = {
  walletId: string;
  /** The wallet's active cards on the packet's relay (paused ones included), as this phone keeps them. */
  cards: readonly CardState[];
};

/** What a pay link's payment reads and uses outside its own rules, by where it runs. */
export type PayRequestPorts = {
  /** The texts in the holder's language: what the payer is told of a refusal. */
  t: TFunction;
  /** The cards' receivers this phone keeps (pay-receivers.ts). */
  receivers: { load: typeof loadPayReceivers };
  /** The pay link wallet (connected nowhere else), and the seed of its words. */
  wallet: { wallet: Wallet; seedOf(phrase: string): WalletSeed };
};

export type PayRequestOptions = Pick<RelaySessionOptions, "createSocket">;

function paidCard({ cardId, uid, name, look, issuer }: CardState): PaidCard {
  return { cardId, uid, name, look, issuer };
}

/**
 * Answers the payment `wake` asks for: resolves with what it came to once the session is answered
 * or over, never rejects.
 */
export async function answerPayRequest(
  wake: CardPayWake,
  context: PayRequestContext,
  ports: PayRequestPorts,
  options: PayRequestOptions = {}
): Promise<PayRequestOutcome> {
  const session = openRelayPaySession(wake, {
    createSocket: options.createSocket,
    invoiceTimeoutMs: CARD_RELAY_TIMEOUT_MS
  });
  let request: CardPayRequest;
  try {
    request = await session.request;
  } catch {
    return { outcome: "refused", failure: "unreachable", amountSats: null };
  }
  const deadline = Date.now() + cardAnswerMs(request.waitMs);
  /** Ends the session, its payer told `reason` unless it is too late to tell anything. */
  const refuse = (
    failure: PayRequestFailure,
    amountSats: bigint | null,
    reason: string
  ): PayRequestOutcome => {
    if (Date.now() < deadline) session.answer({ ok: false, reason });
    session.close();
    return { outcome: "refused", failure, amountSats };
  };
  const sats = BigInt(request.amountMsat) / 1000n;
  if (request.amountMsat % 1000 !== 0 || sats < MIN_PAY_LINK_SATS || sats > MAX_PAY_LINK_SATS) {
    return refuse("amount", null, ports.t("card.decline.amountRefused"));
  }
  const unavailable = ports.t("card.decline.cannotReceive");
  let kept: Awaited<ReturnType<typeof loadPayReceivers>> = null;
  try {
    kept = await ports.receivers.load(context.walletId);
  } catch (error) {
    logFailure("Reading the pay links' receivers failed", error);
  }
  const entry = kept?.cards.find(
    (candidate) => candidate.channel === wake.channel && candidate.relayHost === wake.relay
  );
  const card =
    entry &&
    context.cards.find(
      (state) => state.cardId === entry.cardId && state.walletGeneration === entry.walletGeneration
    );
  if (!kept || !entry || !card) {
    kept?.walletEntropy.fill(0);
    return refuse("notYourCard", sats, unavailable);
  }
  // A JavaScript string cannot be wiped: the words go with the connection's closure. They hold
  // nothing: the invoices they make are paid to the card's wallet.
  const phrase = walletPhraseOf(kept.walletEntropy);
  kept.walletEntropy.fill(0);
  const invoice = await within(
    withPayLinkWallet(ports, phrase, (wallet) =>
      wallet.receiveHashInvoice(
        sats,
        PAY_LINK_DESCRIPTION_HASH,
        PAY_LINK_INVOICE_EXPIRY_SECS,
        entry.receiver
      )
    ).catch((error: unknown) => {
      logFailure("Making a pay link's invoice failed", error);
      return "failed" as const;
    }),
    deadline - Date.now()
  );
  if (invoice === null) return refuse("late", sats, unavailable);
  if (invoice === "failed") return refuse("failed", sats, unavailable);
  const sent = Date.now() < deadline && session.answer({ pr: invoice });
  session.close();
  return sent
    ? { outcome: "invoiced", amountSats: sats, card: paidCard(card) }
    : { outcome: "refused", failure: "late", amountSats: sats };
}

/** The pay link wallet's runs, one at a time: one SDK instance per storage (connection.ts). */
let running: Promise<unknown> = Promise.resolve();

/** Runs `run` with the pay link wallet connected with the words `phrase`, disconnected after. */
function withPayLinkWallet<T>(
  ports: PayRequestPorts,
  phrase: string,
  run: (wallet: Wallet) => Promise<T>
): Promise<T> {
  const { wallet, seedOf } = ports.wallet;
  const done = running.then(async () => {
    await wallet.connect(seedOf(phrase));
    try {
      return await run(wallet);
    } finally {
      await wallet.disconnect().catch((error: unknown) => {
        logFailure("Disconnecting the pay link wallet failed", error);
      });
    }
  });
  running = done.catch(() => undefined);
  return done;
}
