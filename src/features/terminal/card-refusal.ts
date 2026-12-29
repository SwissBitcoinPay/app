import type { TFunction } from "i18next";

import { LnurlError } from "@/lib/lightning/lnurl";
import type { NfcStartFailure } from "@/lib/nfc/reader-start";
import { cleanServiceReason } from "@/lib/text";

// Shared with the wallet's LNURL-withdraw (src/lib/breez/withdraw-input.ts).
export { MAX_REFUSAL_LENGTH, cleanServiceReason } from "@/lib/text";

/** Why a card did not pay the invoice, as the point of sale shows it over its code. */
export type CardRefusal = {
  title: string;
  /**
   * The card's service's reason as it came, cleaned (cleanServiceReason): the words of the
   * holder's app, in its holder's language, for a card of sattle.me; another service's own.
   * Otherwise the point of sale's own sentence.
   */
  message: string;
  /**
   * What the payer can do about it, in the point of sale's own words; none when nothing helps but
   * the code, nor after a service's reason, which may say it itself.
   */
  next?: string;
};

/**
 * What the point of sale says of a card that did not pay: the reason its service gave, as it gave
 * it; without one, what the point of sale itself knows, in its own language. A service's text is
 * always shown under "Card declined", never as anything else: a service that wrote "Payment
 * accepted" would still read as a refusal, and only the invoice's own check says "Paid".
 */
export function cardRefusalOf(error: unknown, t: TFunction): CardRefusal {
  if (error instanceof LnurlError) {
    switch (error.code) {
      case "service": {
        const title = t("pos.boltcard.refusal.refused");
        const reason = cleanServiceReason(error.reason ?? "");
        if (reason !== "") return { title, message: reason };
        return {
          title,
          message: t("pos.boltcard.refusal.noReason"),
          next: t("pos.boltcard.refusal.noReasonNext")
        };
      }
      case "outOfRange":
        return {
          title: t("pos.boltcard.refusal.refused"),
          message: t("pos.boltcard.refusal.outOfRange")
        };
      case "network":
        return {
          title: t("pos.boltcard.refusal.interrupted"),
          message: t("pos.boltcard.refusal.noAnswer"),
          next: t("pos.boltcard.refusal.noAnswerNext")
        };
      default:
        break;
    }
  }
  // Not read (the NFC reading failed), not an LNURL-withdraw, or a service's answer out of shape.
  return {
    title: t("pos.boltcard.refusal.unread"),
    message: t("pos.boltcard.refusal.unreadable"),
    next: t("pos.boltcard.refusal.unreadableNext")
  };
}

/**
 * A card the iPhone's tap reading could not read, on a point of sale that takes bank cards with
 * Tap to Pay on iPhone: that reading reads BoltCards only, a bank card goes through the other
 * button.
 */
export function bankCardHintRefusal(t: TFunction): CardRefusal {
  return {
    title: t("pos.boltcard.refusal.unread"),
    message: t("pos.boltcard.refusal.bankCardHint")
  };
}

/**
 * What the point of sale says when its NFC reader did not start (NfcStartNotice): nothing of the
 * card, none was read.
 */
export function nfcStartRefusal(failure: NfcStartFailure, t: TFunction): Required<CardRefusal> {
  switch (failure) {
    case "refused":
      return {
        title: t("pos.boltcard.refusal.nfcRefused"),
        message: t("pos.boltcard.refusal.nfcRefusedWhy"),
        next: t("pos.boltcard.refusal.nfcRefusedNext")
      };
    case "off":
      return {
        title: t("pos.boltcard.refusal.nfcOff"),
        message: t("pos.boltcard.refusal.nfcOffWhy"),
        next: t("pos.boltcard.refusal.nfcOffNext")
      };
    case "unavailable":
      return {
        title: t("pos.boltcard.refusal.nfcUnavailable"),
        message: t("pos.boltcard.refusal.nfcUnavailableWhy"),
        next: t("pos.boltcard.refusal.nfcUnavailableNext")
      };
  }
}
