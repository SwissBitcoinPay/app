import { bytesToHex } from "@noble/hashes/utils.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { getPaymentLinkOrigin } from "@/config/payment-links";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { supportContactFields, type SupportContactFields } from "@/lib/contact/support-contact";
import { logFailure } from "@/lib/log/log";
import type { ImageView } from "@/lib/media/image";
import type { PayerNode } from "@/lib/onchain/node";
import { randomNostrKeys } from "@/lib/nostr/keys";
import { shareUrl } from "@/lib/payment-link/device";
import { shareWithSystem } from "@/lib/system-ui";
import {
  cardMissingReason,
  cardOfferOf,
  type CardMissing
} from "@/features/payment-link/card-link";
import { askCardLinks, usePaidTwiceNotice } from "@/features/payment-link/card-returns";
import { cardFinal } from "@/features/payment-link/card-settle";
import {
  finalizePendingLink,
  finalOf,
  followLink,
  isValidFinal
} from "@/features/payment-link/finalize";
import { recordLink } from "@/features/team/member";
import {
  createPaymentLink,
  finalLinkPayload,
  paymentLinkUrl,
  publishPaymentLink,
  type PaymentLink
} from "@/lib/payment-link/link";
import {
  linkLogos,
  linkRegistryEpoch,
  PAYMENT_LINK_VERSION,
  parsePaymentLinkPayload,
  type LinkCard,
  type PaymentLinkPayload
} from "@/lib/payment-link/payload";
import { pendingOf, savePendingLink, type PendingLink } from "@/lib/payment-link/pending";
import { deriveSaleKeys, type BusinessRegistry } from "@/lib/registry/registry";

import type { PointOfSaleProfile, Sale } from "./pos";
import { invoiceNetwork } from "./invoice";
import { addressPoolOf, keepAddressForLink } from "./onchain-pool";
import { usePosOptions } from "./options";
import type { Settlement } from "./useSale";

export type PaymentLinkFeedback =
  /** The browser has no share sheet: the link was copied instead. */
  | "copied"
  /** No relay took the link: the payer's page would not find it. Sharing again retries. */
  | "publishFailed"
  /** Neither the share sheet nor the clipboard took the link. */
  | "shareFailed";

/** The views of the business's full logo and of its light version a link carries (payload.ts). */
export type LinkLogos = { logo: ImageView | null; logoOnDark: ImageView | null };

const NO_LOGOS: LinkLogos = { logo: null, logoOnDark: null };

/**
 * What the payer's page needs of a sale to ask and declare its own invoices: the point of sale's
 * amount and names, its end, its on-chain address, and the business's registry (its key, the
 * public halves of its reading key and of its link owner key); and what it shows of the business:
 * its full logo and its contact, when the device knows them.
 */
export function paymentLinkPayload(
  offer: Pick<PaymentOffer, "address" | "endsAt">,
  sale: Sale,
  profile: PointOfSaleProfile,
  business: BusinessRegistry,
  /** Who took the sale (takerTag): the page's declarations carry it. */
  taker: string | null = null,
  /** The merchant's node, when the owner passes it on to the payers' pages (payerNodeOf). */
  payerNode: PayerNode | null = null,
  /** The business's full logo and its light version (the device's branding). */
  logos: LinkLogos = NO_LOGOS,
  /** How to reach the business (the device's options). */
  contact: SupportContactFields = {}
): PaymentLinkPayload {
  return {
    version: PAYMENT_LINK_VERSION,
    businessName: profile.businessName,
    lightningAddress: profile.lightningAddress,
    // In the sale's own currency (another than the reference one, or SATS_CURRENCY in sats).
    fiat: { minor: sale.minor, digits: sale.digits, currency: sale.currency },
    note: sale.note.trim(),
    onchainAddress: offer.address,
    endsAt: offer.endsAt,
    registryKey: bytesToHex(business.key),
    registryReader: business.reader,
    // The export epoch this device seals the registry at (payload.ts): the page seals at it too.
    ...linkRegistryEpoch(business.reader),
    owner: business.owner,
    ...(taker ? { taker } : {}),
    ...(payerNode ? { bitcoinNode: payerNode } : {}),
    ...linkLogos(logos.logo, logos.logoOnDark),
    ...supportContactFields(contact)
  };
}

/** What the screen asks the payer for, and so what "Share" shares. */
export type PaymentOffer = {
  /** The sale's on-chain address, null for a Lightning only sale. */
  address: string | null;
  /** Unix seconds: the end of the sale before any payment. */
  endsAt: number;
  /**
   * The QR's content, shared as is by a build without a web app for its links; null while the QR
   * shows none yet.
   */
  uri: string | null;
};

type Current = {
  /** The sale the link is of: another sale makes another link. */
  sale: Sale;
  /** Known before the link is made (paymentLinkUrl): what "Share" shares. */
  url: string;
  /** Null while its bank card is asked from Stripe. */
  link: PaymentLink | null;
  /** Resolves once its relays took the link's event; null before, or once they did not. */
  publication: Promise<void> | null;
  /** A receipt's link: records it, once its relays took it. */
  onPublished?: () => void;
};

/**
 * Publishes the link's event once it is made, unless a relay took it or is being asked; `onFailure`
 * when none took it (then the next call publishes it again).
 */
function publish(entry: Current, onFailure: () => void): void {
  const { link } = entry;
  if (link === null || entry.publication !== null) return;
  entry.publication = publishPaymentLink(link);
  entry.publication.then(entry.onPublished, (error: unknown) => {
    logFailure("Publishing the payment link failed", error);
    entry.publication = null;
    onFailure();
  });
}

/**
 * "Share" on the sale shown: a payment link (src/lib/payment-link/) made at the first tap and
 * shared again by the next ones, one per sale. The share sheet opens at once, while the link is
 * published: the merchant picks the recipient meanwhile. When no relay takes it, a notification says
 * so; sharing again publishes the same link, which the payer may already hold. The link carries the
 * sale, never an invoice: the payer's page asks and declares its own, hour by hour, so it works
 * while this screen is closed. It never expires.
 *
 * The link is kept on the device until its final version is published (pending.ts): at once when
 * this screen sees the sale paid (`settlement`), else by the pending links' worker once the screen
 * is gone (src/features/payment-link/PendingLinksFinalizer.tsx).
 *
 * When the business's links take a bank card (card-link.ts), the link waits for Stripe, a few
 * seconds at most, before it is sealed and published: its URL, shared meanwhile, does not depend on
 * it. Without a card, a notification says why.
 *
 * What became of it shows as a notification: the link copied (success), or why it does
 * not work yet (error, with "Try again", which shares again). A failed publication is not replaced
 * by a later "copied": the link does not work until it is published. Sharing again, another sale,
 * no request on screen (paid, expired, the next hour's invoice being asked) or leaving the screen
 * takes the message away.
 *
 * A build without a web app for its payment links (no RP ID: local, CI), or a device without the
 * business's registry key yet, shares the QR's content.
 */
export function usePaymentLink({
  offer,
  endsAt,
  sale,
  profile,
  business,
  taker = null,
  payerNode = null,
  logos = NO_LOGOS,
  tolerance,
  settlement
}: {
  /** What the screen asks for, null while it asks for nothing. */
  offer: PaymentOffer | null;
  /** Unix seconds: the end of the sale before any payment. */
  endsAt: number;
  sale: Sale;
  profile: PointOfSaleProfile;
  /** The business's registry on this device: no payment link without it. */
  business: BusinessRegistry | null;
  /** Who took the sale (takerTag of the sale's registry): the link carries it to its page. */
  taker?: string | null;
  /**
   * The merchant's node, when the owner passes it on to the payers' pages (payerNodeOf):
   * the link carries it, its page reads the chain there.
   */
  payerNode?: PayerNode | null;
  /** The business's full logo and its light version: the link carries their views to its page. */
  logos?: LinkLogos;
  /**
   * The sale's tolerance of on-chain underpayments (basis points, held from its start): kept with
   * the link on this device and in its record for the owner, who settle the sale with it. Never in
   * the link: its payer reads it.
   */
  tolerance: number;
  /**
   * The sale's settlement once it is paid, expired or underpaid past its end (useSale): its link's
   * final version, published here at once when paid.
   */
  settlement: Settlement | null;
}): {
  share: () => void;
  /**
   * The URL of the paid sale's page, for the code of its printed receipt, once its relays hold it:
   * the link it was shared as, else one made for the receipt. That one is its final version from
   * the start: it never asks anyone to pay, and nothing of it is left to follow. `cardPaidAt`:
   * when a bank card paid the sale, null for bitcoin. Null when there is none: a build without a
   * web app for its links, no registry key on this device, a payment whose proof is not known, or
   * no relay.
   */
  receiptPage: (cardPaidAt: Date | null) => Promise<string | null>;
  /** The sale's link as this device keeps it, once made; null before. */
  pending: PendingLink | null;
} {
  const { t } = useTranslation();
  const { notify, dismiss } = useNotifications();
  // Where the sale's on-chain address came from: it goes back there with the link's final version.
  const pool = useMemo(() => addressPoolOf(profile), [profile]);
  const current = useRef<Current | null>(null);
  // The sale whose request is shown: a message for another (a publication ending late) is dropped.
  const shownSale = useRef<Sale | null>(null);
  // The last message, for its sale.
  const last = useRef<{ sale: Sale; feedback: PaymentLinkFeedback; id: number } | null>(null);
  // Why the link shown takes no bank card, beside the last message.
  const cardNotice = useRef<number | null>(null);
  // "Try again" shares the sale shown when it is pressed.
  const shareAgain = useRef<() => void>(() => undefined);

  const show = useCallback(
    (forSale: Sale, feedback: PaymentLinkFeedback | null) => {
      if (forSale !== shownSale.current) return;
      if (feedback === null) {
        if (last.current) dismiss(last.current.id);
        last.current = null;
        return;
      }
      const id = notify({
        tone: feedback === "copied" ? "success" : "error",
        title: t(`pos.shareLink.${feedback}Title`),
        body: t(`pos.shareLink.${feedback}`),
        key: "payment-link",
        action:
          feedback === "copied"
            ? undefined
            : {
                label: t("pos.failed.retry"),
                icon: "arrow-rotate-right",
                onPress: () => shareAgain.current()
              }
      });
      last.current = { sale: forSale, feedback, id };
    },
    [notify, dismiss, t]
  );

  const showCardMissing = (forSale: Sale, missing: CardMissing) => {
    if (forSale !== shownSale.current) return;
    cardNotice.current = notify({
      tone: "warning",
      title: t("bankCard.links.shareTitle"),
      body: t("bankCard.links.shareBody", { reason: cardMissingReason(missing, t) }),
      key: "payment-link-card"
    });
  };

  // Another sale, or no request shown (paid, expired, the next hour's invoice being asked, left):
  // the last message goes. The link stays the same through the sale's hours.
  const asking = offer !== null ? sale : null;
  useEffect(() => {
    shownSale.current = asking;
    return () => {
      shownSale.current = null;
      if (last.current) dismiss(last.current.id);
      last.current = null;
      if (cardNotice.current !== null) dismiss(cardNotice.current);
      cardNotice.current = null;
    };
  }, [asking, dismiss]);

  // The sale's link, once made: this screen follows its sale, the pending links' worker leaves it.
  const [made, setMade] = useState<{ sale: Sale; pending: PendingLink } | null>(null);
  const pending = made?.sale === sale ? made.pending : null;
  useEffect(() => {
    if (pending === null) return;
    const unfollow = followLink(pending.id);
    return () => {
      unfollow();
      if (pending.payload.card) askCardLinks();
    };
  }, [pending]);
  const onPaidTwice = usePaidTwiceNotice();

  // Paid: the link's final version, at once, tried once here (an expired sale's waits 3 hours,
  // and a failure is tried again, by the worker once this screen is gone).
  const paidSettlement = settlement?.status === "paid" ? settlement : null;
  const finalized = useRef<string | null>(null);
  useEffect(() => {
    if (!paidSettlement || pending === null || finalized.current === pending.id) return;
    finalized.current = pending.id;
    void finalizePendingLink(pending, paidSettlement, undefined, undefined, onPaidTwice);
  }, [paidSettlement, pending, onPaidTwice]);

  const options = usePosOptions(profile);

  const payloadOf = (asked: Pick<PaymentOffer, "address" | "endsAt">, by: BusinessRegistry) =>
    paymentLinkPayload(asked, sale, profile, by, taker, payerNode, logos, options);
  // The owner can publish its final version if this device does not, and sees from any of its
  // devices that the sale is not final yet (an employee's, or one of its own devices).
  const record = (link: PaymentLink, by: BusinessRegistry, receiptOf?: string) =>
    recordLink(profile, {
      id: link.id,
      key: link.key,
      createdAt: link.event.created_at,
      onchainAddress: link.payload.onchainAddress,
      relays: link.relays,
      secretKey: link.secretKey,
      business: by,
      tolerance,
      receiptOf
    });

  const receiptPage = async (cardPaidAt: Date | null) => {
    let entry = current.current;
    if (entry?.sale !== sale) {
      const origin = getPaymentLinkOrigin();
      if (origin === null || business === null) return null;
      const author = randomNostrKeys();
      const final = cardPaidAt
        ? cardFinal(author.publicKey, Math.floor(cardPaidAt.getTime() / 1000))
        : paidSettlement && finalOf(paidSettlement, author.publicKey);
      if (final === null) return null;
      const payload = payloadOf({ address: null, endsAt }, business);
      if (!isValidFinal(payload, final)) {
        logFailure("Creating the page of a receipt failed: its payload is not valid");
        return null;
      }
      const made = createPaymentLink(
        finalLinkPayload(payload, final),
        origin,
        undefined,
        sale.key,
        sale.relays,
        author
      );
      entry = {
        sale,
        url: made.url,
        link: made,
        publication: null,
        onPublished: () => record(made, business, deriveSaleKeys(sale.key).nostr.publicKey)
      };
      current.current = entry;
    }
    const { url } = entry;
    publish(entry, () => undefined);
    return (
      entry.publication?.then(
        () => url,
        () => null
      ) ?? null
    );
  };

  const share = () => {
    if (!offer) return;
    const origin = getPaymentLinkOrigin();
    // No web app for the links, or no registry key on this device yet: the code itself.
    if (origin === null || business === null) {
      if (offer.uri !== null) void shareWithSystem({ message: offer.uri }).catch(() => undefined);
      return;
    }
    const feedback = (next: PaymentLinkFeedback | null) => show(sale, next);
    const publishEntry = (entry: Current) => publish(entry, () => feedback("publishFailed"));
    let entry = current.current;
    if (entry?.sale !== sale) {
      const payload = payloadOf(offer, business);
      // The payer's page would refuse it (a business name too long…): never shared.
      if (!parsePaymentLinkPayload(payload, invoiceNetwork())) {
        logFailure("Creating the payment link failed: its payload is not valid");
        feedback("shareFailed");
        return;
      }
      const author = randomNostrKeys();
      const made: Current = {
        sale,
        url: paymentLinkUrl(origin, author.publicKey, sale.key, sale.relays),
        link: null,
        publication: null
      };
      // Sealed with the sale's own key: the payer's page declares its invoices with the keys it
      // gives (src/lib/registry/).
      const make = (card: LinkCard | null) => {
        const link = createPaymentLink(
          card ? { ...payload, card } : payload,
          origin,
          undefined,
          sale.key,
          sale.relays,
          author
        );
        const linkPool = offer.address === null ? null : pool;
        made.link = link;
        // Another sale's may be shared since.
        if (current.current === made) {
          setMade({ sale, pending: pendingOf(link, linkPool, tolerance) });
        }
        // Kept until its final version is published, also after a restart; its on-chain address
        // goes back to the pool with it when nothing paid it (finalize.ts), never before.
        savePendingLink(link, linkPool, tolerance).then(
          // Left, or paid by a card held to the phone, while Stripe was asked: the pending links'
          // worker follows it from now.
          () => askCardLinks(),
          (error: unknown) => logFailure("Keeping the payment link failed", error)
        );
        record(link, business);
      };
      // Its payer may hold it as soon as it is shared, before it is made.
      if (offer.address !== null) keepAddressForLink(offer.address);
      current.current = made;
      entry = made;
      if (options && !options.cardLinks) {
        make(null);
      } else {
        void cardOfferOf(profile, payload).then(({ card, missing }) => {
          make(card);
          publishEntry(made);
          if (missing) showCardMissing(sale, missing);
        });
      }
    }
    feedback(null);
    // First, within the tap: browsers only open their share sheet right after a gesture.
    const sharing = shareUrl(entry.url);
    publishEntry(entry);
    // A failed publication keeps its message: the link does not work until it is published.
    const unlessUnpublished = (next: PaymentLinkFeedback) => {
      if (last.current?.sale === sale && last.current.feedback === "publishFailed") return;
      feedback(next);
    };
    sharing.then(
      (outcome) => {
        if (outcome === "copied") unlessUnpublished("copied");
      },
      (error: unknown) => {
        logFailure("Sharing the payment link failed", error);
        unlessUnpublished("shareFailed");
      }
    );
  };

  useEffect(() => {
    shareAgain.current = share;
  });

  return { share, receiptPage, pending };
}
