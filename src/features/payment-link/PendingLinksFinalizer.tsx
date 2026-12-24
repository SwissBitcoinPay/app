import { hexToBytes } from "@noble/hashes/utils.js";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import {
  getAccountTeamKeys,
  getAccountWalletId,
  subscribeAccount
} from "@/features/account/session";
import { invoiceNetwork } from "@/features/terminal/invoice";
import { logFailure } from "@/lib/log/log";
import { parsePaymentLinkPayload, type SharedSale } from "@/lib/payment-link/payload";
import { loadPendingLinks, phoneCardOf, type PendingLink } from "@/lib/payment-link/pending";
import { nowUnix } from "@/lib/rates/snapshot";

import {
  markValidating,
  onCardLinksAsked,
  unmarkValidating,
  useCardReturns,
  usePaidTwiceNotice,
  useValidatingLinks,
  watchPendingFinal,
  type CardLink
} from "./card-returns";
import { readCard, type CardReading } from "./card-settle";
import { finalizePendingLink, isLinkFollowed, isLinkOwner } from "./finalize";
import { SaleSettler, type SettleResult } from "./SaleSettler";

/** How often the pending links are looked at, besides the app's start and its return to the front. */
export const FINALIZE_INTERVAL_MS = 15 * 60 * 1000;
/** A sale not settled yet (underpaid, being confirmed) is looked at again this much later. */
const UNSETTLED_RETRY_SECONDS = 3600;
/**
 * A sale that still lasts, not paid yet, is looked at again from the next round on: paid in full,
 * it is settled at once, not at its end (an invoice's, months away).
 */
const RUNNING_RETRY_SECONDS = FINALIZE_INTERVAL_MS / 1000 - 60;
/** A final version not published (relays out of reach) is tried again this much later. */
const FAILED_RETRY_SECONDS = 5 * 60;

/**
 * When a link whose outcome is not ready (finalizePendingLink's "notReady") is looked at again
 * (Unix seconds): once its outcome is final (`finalFrom`), or, when it is already, an hour later: a
 * sale its owner canceled waits for the owner's settlement (isProvisionalCancel), not for the next
 * round of 15 minutes.
 */
export function nextLookWhenNotReady(finalFrom: number, now: number): number {
  return finalFrom > now ? finalFrom : now + UNSETTLED_RETRY_SECONDS;
}

/**
 * When each pending link is to be looked at again (Unix seconds), for this session; one whose sale
 * a card held to the phone paid under a name of its own (lookOf): what was known before delays
 * nothing.
 */
const nextLook = new Map<string, number>();

/** Tests only. */
export function resetPendingLinksFinalizer(): void {
  nextLook.clear();
}

function lookOf(id: string, onPhone: boolean): string {
  return onPhone ? `${id}|phone` : id;
}

type Job = {
  pending: PendingLink;
  sale: SharedSale;
  key: Uint8Array;
  /** Its bank card was read paid at Stripe, as its round began; or `onPhone`. */
  cardPaid: boolean;
  /** A card held to the phone paid its sale (phoneCardOf). */
  onPhone: boolean;
};

/** A pending link that takes a bank card, whose payer's return is followed. */
type PendingCardLink = CardLink & { pending: PendingLink };

/**
 * The payment links this device made (src/lib/payment-link/pending.ts), settled once their screen
 * is gone: at the app's start, when it comes back to the front, and every
 * 15 minutes, each pending link is followed for a moment (SaleSettler), one after the other, and
 * its final version published once its sale is paid, whether it still lasts or not (an invoice
 * paid in full is settled at once), or 3 hours after it ended expired or
 * underpaid (once what paid its address is 3 blocks deep). A link whose invoice a screen shows is
 * left to that screen, but once a card held to the phone paid it: its Stripe page is closed and its
 * final version published at once, here only. Renders nothing.
 *
 * The links that take a bank card are read at Stripe as a round begins, and as soon as their payer
 * comes back from its page (useCardReturns). A link this device can no longer read there, whose
 * payer came back, is being validated (markValidating): the owner's account settles it, here once
 * it is open, or on another of its devices, whose final version is followed.
 */
export function PendingLinksFinalizer() {
  const [queue, setQueue] = useState<Job[]>([]);
  const [round, setRound] = useState(0);
  const running = useRef(false);
  // A round asked for a bank card while one runs: right after it.
  const missed = useRef(false);
  const [cardLinks, setCardLinks] = useState<readonly PendingCardLink[]>([]);
  const validating = useValidatingLinks();
  const onPaidTwice = usePaidTwiceNotice();

  // A round may follow each link for a minute: a sale just paid on the phone has it start again.
  const cut = useRef(false);

  const askNow = (onPhone = false) => {
    if (!running.current) {
      setRound((count) => count + 1);
      return;
    }
    missed.current = true;
    if (!onPhone) return;
    cut.current = true;
    setQueue((last) => (last.length > 0 ? [] : last));
  };
  useEffect(() => onCardLinksAsked(askNow), []);

  const onReading = (link: CardLink, reading: CardReading) => {
    const { id, pending } = link as PendingCardLink;
    if (isLinkFollowed(id)) return;
    if (reading === "gone" && !isLinkOwner(getAccountTeamKeys(), pending.payload.owner)) {
      markValidating(id);
    } else if (reading === "unpaid") {
      unmarkValidating(id);
    } else if (reading !== "unreachable") {
      // Being settled already: known now to be paid by card, it waits for nothing more.
      if (reading === "paid") {
        setQueue((last) =>
          last.map((job) => (job.pending.id === id ? { ...job, cardPaid: true } : job))
        );
      }
      nextLook.delete(id);
      askNow();
    }
  };
  useCardReturns(cardLinks, onReading);

  // Being validated: the account opened here settles them at once.
  const account = useSyncExternalStore(subscribeAccount, getAccountWalletId, () => null);
  const waiting = useMemo(
    () => cardLinks.filter(({ id }) => validating.has(id)),
    [cardLinks, validating]
  );
  const latest = useRef({ waiting, onReading });
  useEffect(() => {
    latest.current = { waiting, onReading };
  });
  useEffect(() => {
    if (account === null) return;
    for (const link of latest.current.waiting) {
      nextLook.delete(link.id);
      void readCard(link.card, false).then((reading) => latest.current.onReading(link, reading));
    }
  }, [account]);

  // Settled by the owner's account elsewhere: this device forgets them.
  useEffect(() => {
    if (waiting.length === 0) return;
    const stops = waiting.map(({ id, pending }) =>
      watchPendingFinal(pending, (final) => {
        void finalizePendingLink(pending, null).then((outcome) => {
          // Canceled by the owner, which its settlement may still replace: nothing to validate.
          if (final.status === "canceled" || outcome === "alreadyFinal") unmarkValidating(id);
        });
      })
    );
    return () => stops.forEach((stop) => stop());
  }, [waiting]);

  useEffect(() => {
    const timer = setInterval(() => setRound((count) => count + 1), FINALIZE_INTERVAL_MS);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") setRound((count) => count + 1);
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, []);

  // Free for the next round once the queue is through.
  useEffect(() => {
    if (queue.length > 0) return;
    running.current = false;
    if (!missed.current) return;
    missed.current = false;
    setRound((count) => count + 1);
  }, [queue]);

  useEffect(() => {
    // A round at a time: a round asked meanwhile waits for the next tick.
    if (running.current) return;
    running.current = true;
    cut.current = false;
    void (async () => {
      const jobs: Job[] = [];
      const cards: PendingCardLink[] = [];
      try {
        const network = invoiceNetwork();
        const now = nowUnix();
        for (const pending of await loadPendingLinks(network)) {
          const link = parsePaymentLinkPayload(pending.payload, network);
          const key = hexToBytes(pending.key);
          const { card } = pending.payload;
          const onPhone = (await phoneCardOf(pending.id)) !== null;
          if (card && !isLinkFollowed(pending.id)) {
            cards.push({ id: pending.id, key, card, relays: pending.relays, pending });
          }
          if (
            link?.kind !== "sale" ||
            // Not started yet (a clock behind the one that made it): nothing can have paid it.
            now < link.sale.startsAt ||
            // The invoice's screen settles it.
            (isLinkFollowed(pending.id) && !onPhone) ||
            (nextLook.get(lookOf(pending.id, onPhone)) ?? 0) > now
          ) {
            continue;
          }
          jobs.push({ pending, sale: link.sale, key, cardPaid: onPhone, onPhone });
        }
        // A sale just paid on the phone first: its payer's page still asks for it.
        jobs.sort((a, b) => Number(b.onPhone) - Number(a.onPhone));
        await Promise.all(
          jobs.map(async (job) => {
            if (!job.sale.card) return;
            const reading = await readCard(job.sale.card, job.onPhone || job.sale.endsAt <= now);
            job.cardPaid ||= reading === "paid";
            // The key is back on this device: it settles the link itself.
            if (reading === "paid" || reading === "unpaid") unmarkValidating(job.pending.id);
          })
        );
      } catch (error) {
        // No network in the app config: this build takes no payment, and has no link to settle.
        logFailure("Reading the pending payment links failed", error);
      }
      setCardLinks((last) =>
        last.length === cards.length && last.every(({ id }, index) => id === cards[index]!.id)
          ? last
          : cards
      );
      setQueue(cut.current ? [] : jobs);
    })();
  }, [round]);

  const job = queue[0];
  if (!job) return null;

  const onDone = (result: SettleResult) => {
    void (async () => {
      const { id } = job.pending;
      const look = lookOf(id, job.onPhone);
      if (result.kind === "pending" && !result.nothing) {
        const now = nowUnix();
        // Still lasting (nothing paid, or not all of it yet): looked at again at the next round,
        // as long as it lasts.
        const running = now < job.sale.endsAt;
        nextLook.set(look, now + (running ? RUNNING_RETRY_SECONDS : UNSETTLED_RETRY_SECONDS));
      } else if (!isLinkFollowed(id) || job.onPhone) {
        const settlement = result.kind === "settled" ? result.settlement : null;
        const outcome = await finalizePendingLink(
          job.pending,
          settlement,
          undefined,
          undefined,
          onPaidTwice
        );
        if (outcome === "notReady") {
          nextLook.set(look, nextLookWhenNotReady(settlement?.finalFrom ?? 0, nowUnix()));
        } else if (outcome === "failed") nextLook.set(look, nowUnix() + FAILED_RETRY_SECONDS);
        else unmarkValidating(id);
      }
      // Another round's queue by now, when this one was cut.
      setQueue((last) => last.filter((next) => lookOf(next.pending.id, next.onPhone) !== look));
    })();
  };

  return (
    <SaleSettler
      key={job.pending.id}
      sale={job.sale}
      saleKey={job.key}
      relays={job.pending.relays}
      tolerance={job.pending.tolerance}
      cardPaid={job.cardPaid}
      onDone={onDone}
    />
  );
}
