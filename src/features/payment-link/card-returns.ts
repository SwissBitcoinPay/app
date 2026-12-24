import { hexToBytes } from "@noble/hashes/utils.js";
import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import { openExternal } from "@/components/ui/external-link";
import { stripePaymentLinkUrl, stripePaymentUrl } from "@/config/tap-to-pay";
import { useOptionalNotifications } from "@/features/notifications/NotificationsProvider";
import { watchWhileActive } from "@/features/relays/live-watch";
import { invoiceNetwork } from "@/features/terminal/invoice";
import { logFailure } from "@/lib/log/log";
import { watchCardAnnouncements } from "@/lib/payment-link/card-announcement";
import type { SaleFinal } from "@/lib/payment-link/final";
import { watchLinkFinal } from "@/lib/payment-link/link";
import type { LinkCard } from "@/lib/payment-link/payload";
import {
  markPhoneCardSale,
  type PendingLink,
  type PhoneCardPayment
} from "@/lib/payment-link/pending";

import { readCard, type CardReading } from "./card-settle";
import type { PaidTwiceListener } from "./finalize";
import { byRelays } from "./owner-finals";

/*
 * The payers' returns from Stripe's page (card-announcement.ts), followed by the business's
 * devices: each has the link's bank card read at Stripe at once. A device that made a link and can
 * no longer read it there (no key any more) shows its payment "being validated" until the owner's
 * account settles it: such links are kept here, for the session, as the relays keep the
 * announcement.
 */

/** A link with a bank card whose payer's return is followed. */
export type CardLink = { id: string; key: Uint8Array; card: LinkCard; relays: readonly string[] };

/** After a return, Stripe is asked again this much later (ms) while it does not say paid. */
export const CARD_RETURN_READINGS_MS = [0, 5_000, 30_000] as const;

/**
 * Follows the returns of `links` while the app is in the foreground: `onReading` gets each reading
 * a return brings, until one says paid. Each link's return counts once. `links` keeps its identity
 * while it holds the same ones.
 */
export function useCardReturns(
  links: readonly CardLink[],
  onReading: (link: CardLink, reading: CardReading) => void
): void {
  const latest = useRef(onReading);
  useEffect(() => {
    latest.current = onReading;
  });
  // The relays send an announcement again at each subscription.
  const returned = useRef(new Set<string>());
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (links.length === 0) return;
    const read = (link: CardLink, attempt: number) => {
      const delay = CARD_RETURN_READINGS_MS[attempt];
      if (delay === undefined) return;
      const timer = setTimeout(() => {
        timers.current.delete(timer);
        void readCard(link.card, false).then((reading) => {
          latest.current(link, reading);
          if (reading !== "paid") read(link, attempt + 1);
        });
      }, delay);
      timers.current.add(timer);
    };
    return watchWhileActive(() => {
      const stops = byRelays(links).map((group) =>
        watchCardAnnouncements(
          group.map((link) => ({ key: link.key, back: link.card.back, link })),
          group[0]!.relays,
          ({ link }) => {
            if (returned.current.has(link.id)) return;
            returned.current.add(link.id);
            read(link, 0);
          }
        )
      );
      return () => stops.forEach((stop) => stop());
    });
  }, [links]);
}

const madeListeners = new Set<(onPhone: boolean) => void>();

/**
 * This device's links with a bank card are looked at again now (PendingLinksFinalizer): one was
 * just made, its screen left it, or a card held to the phone paid its sale (`onPhone`: before the
 * others).
 */
export function askCardLinks(onPhone = false): void {
  madeListeners.forEach((listener) => listener(onPhone));
}

/**
 * The sale `saleKey` (hex) was paid by a card held to this phone: the link it was shared as, if any,
 * is settled now, its Stripe page closed. Never rejects.
 */
export async function settlePhoneCardSale(
  saleKey: string,
  payment: PhoneCardPayment
): Promise<void> {
  try {
    await markPhoneCardSale(saleKey, payment);
  } catch (error) {
    logFailure("Keeping the card payment of a payment link failed", error);
  }
  askCardLinks(true);
}

/** Calls `listener` at each askCardLinks. Returns its removal. */
export function onCardLinksAsked(listener: (onPhone: boolean) => void): () => void {
  madeListeners.add(listener);
  return () => madeListeners.delete(listener);
}

/** The links whose card payment waits for the owner's account; true: the screen shown says it. */
let validating: ReadonlyMap<string, boolean> = new Map();
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Keeps link `id` among those being validated; `shown`: the screen in front says it already. */
export function markValidating(id: string, shown = false): void {
  if (validating.get(id) === shown) return;
  validating = new Map(validating).set(id, shown);
  listeners.forEach((listener) => listener());
}

export function unmarkValidating(id: string): void {
  if (!validating.has(id)) return;
  const next = new Map(validating);
  next.delete(id);
  validating = next;
  listeners.forEach((listener) => listener());
}

/** The links being validated, and whether the screen in front says it (markValidating). */
export function useValidatingLinks(): ReadonlyMap<string, boolean> {
  return useSyncExternalStore(
    subscribe,
    () => validating,
    () => validating
  );
}

/** Follows the final versions of `pending`, a link of this device another one may settle. */
export function watchPendingFinal(
  pending: PendingLink,
  onFinal: (final: SaleFinal) => void
): () => void {
  return watchWhileActive(() =>
    watchLinkFinal(
      {
        kind: "sale",
        author: pending.id,
        key: hexToBytes(pending.key),
        relays: [...pending.relays]
      },
      pending.payload.owner,
      invoiceNetwork(),
      (link) => {
        if (link.kind === "sale" && link.sale.final) onFinal(link.sale.final);
      }
    )
  );
}

/** Tests only. */
export function resetValidatingLinks(): void {
  validating = new Map();
}

/** Tells the merchant a sale was paid twice, by card at least once: a card is refunded in Stripe. */
export function usePaidTwiceNotice(): PaidTwiceListener {
  const { t } = useTranslation();
  const notifications = useOptionalNotifications();
  return useCallback(
    (card, byCards = false) => {
      const [reference, urlOf] =
        "paymentIntent" in card
          ? [card.paymentIntent, stripePaymentUrl]
          : [card.id, stripePaymentLinkUrl];
      notifications?.notify({
        tone: "warning",
        title: t("bankCard.links.twiceTitle"),
        body: t(byCards ? "bankCard.links.twiceCardsBody" : "bankCard.links.twiceBody", {
          reference
        }),
        key: `paid-twice-${reference}`,
        action: {
          label: t("bankCard.settings.keyStep.open"),
          icon: "arrow-right",
          onPress: () => openExternal(urlOf(reference, card.test === true))
        },
        // Money to give back: it stays until it is seen.
        duration: null
      });
    },
    [notifications, t]
  );
}
