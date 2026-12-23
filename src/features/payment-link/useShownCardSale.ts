import { hexToBytes } from "@noble/hashes/utils.js";
import { useEffect, useState, useSyncExternalStore } from "react";

import {
  getAccountTeamKeys,
  getAccountWalletId,
  subscribeAccount
} from "@/features/account/session";
import { watchWhileActive } from "@/features/relays/live-watch";
import { watchCardAnnouncements } from "@/lib/payment-link/card-announcement";
import type { PendingLink } from "@/lib/payment-link/pending";
import { nowUnix } from "@/lib/rates/snapshot";

import { markValidating, unmarkValidating, watchPendingFinal } from "./card-returns";
import { readCard, type CardReading } from "./card-settle";
import { finalizePendingLink, isLinkOwner } from "./finalize";

/** How often the bank card of the sale shown is read at Stripe. */
export const SHOWN_CARD_INTERVAL_MS = 5000;

/** What the bank card of the sale shown changes to it; null: nothing. */
export type ShownCardSale =
  | { phase: "paid"; paidAt: Date }
  /** Its payer came back from Stripe's page: only the owner's account can check the payment. */
  | { phase: "validating" }
  /** Stripe does not answer, whose answer the sale waits for: its payer came back, or it ended. */
  | { phase: "checking" };

/**
 * The bank card of the sale a screen shows, shared as the payment link `pending` (null: not
 * shared): read at Stripe every few seconds while `waiting` (nothing received in bitcoin), its page
 * closed once the sale `ended`. Paid, the link gets its final version as soon as all the sale's
 * bitcoin payments `answered` that none was received (useSale); left before, the pending links'
 * worker gives it. `shown`: the screen is in front.
 */
export function useShownCardSale(
  pending: PendingLink | null,
  {
    waiting,
    answered,
    ended,
    shown
  }: { waiting: boolean; answered: boolean; ended: boolean; shown: boolean }
): ShownCardSale | null {
  const card = pending?.payload.card;
  const id = card ? pending!.id : null;
  // Each of the link named: another sale starts afresh.
  const [returned, setReturned] = useState<string | null>(null);
  const [paid, setPaid] = useState<{ id: string; at: number } | null>(null);
  const [last, setLast] = useState<{ id: string; closed: boolean; reading: CardReading } | null>(
    null
  );
  const isReturned = id !== null && returned === id;
  const isPaid = id !== null && paid?.id === id;
  const following = card !== undefined && waiting && !isPaid;
  // Opened, the owner's account has the key.
  const account = useSyncExternalStore(subscribeAccount, getAccountWalletId, () => null);

  useEffect(() => {
    if (!following) return;
    return watchWhileActive(() =>
      watchCardAnnouncements(
        [{ key: hexToBytes(pending!.key), back: card.back }],
        pending!.relays,
        () => setReturned(pending!.id)
      )
    );
    // The link is named by its id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, following]);

  useEffect(() => {
    if (!following) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      const reading = await readCard(card, ended);
      if (!alive) return;
      setLast({ id: pending!.id, closed: ended, reading });
      if (reading === "paid") {
        setPaid({ id: pending!.id, at: nowUnix() });
      } else if (!ended || reading !== "unpaid") {
        timer = setTimeout(() => void read(), SHOWN_CARD_INTERVAL_MS);
      }
    };
    void read();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, following, ended, isReturned, account]);

  const reading = last !== null && last.id === id && last.closed === ended ? last.reading : null;
  const validating =
    following &&
    isReturned &&
    reading === "gone" &&
    // The owner's account without that Stripe account: as a link without a card.
    !(account !== null && isLinkOwner(getAccountTeamKeys(), pending!.payload.owner));
  useEffect(() => {
    if (!validating) return;
    return watchPendingFinal(pending!, (final) => {
      if (final.card) setPaid({ id: pending!.id, at: final.card.at });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, validating]);
  useEffect(() => {
    if (id === null || !validating) return;
    markValidating(id, shown);
    // Left as it is, the pending links' worker goes on with it.
    return () => markValidating(id);
  }, [id, validating, shown]);
  const settled = isPaid && waiting && answered;
  useEffect(() => {
    if (settled) void finalizePendingLink(pending!, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, settled]);
  useEffect(() => {
    if (id !== null && (isPaid || reading === "unpaid")) unmarkValidating(id);
  }, [id, isPaid, reading]);

  if (isPaid) return { phase: "paid", paidAt: new Date(paid.at * 1000) };
  if (!following) return null;
  if (validating) return { phase: "validating" };
  return (isReturned && reading === "unreachable") ||
    (ended && (reading === null || reading === "unreachable"))
    ? { phase: "checking" }
    : null;
}
