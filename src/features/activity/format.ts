import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";

import type { CalloutStep } from "@/components/ui/Callout";
import type { IconName } from "@/components/ui/Icon";
import type { PillSign } from "@/components/ui/StatusPill";
import { usePosProfile } from "@/features/terminal/pos";
import { useWalletFormat } from "@/features/wallet/format";
import {
  dayOf,
  formatSignedFiat,
  recipientOf,
  satsToFiatMinor,
  type Sign
} from "@/features/wallet/model";
import { followPaymentRates, knownPaymentRates } from "@/features/wallet/payment-rates";
import { MAX_DEPOSIT_CLAIM_FEE_SATS } from "@/lib/breez/config";
import { withCurrency } from "@/lib/locale/currency";
import { formatDate } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import type { PaymentRate } from "@/lib/rates/payment-rates";
import type { BankCardPaymentRef } from "@/lib/team/member-records";
import { currencyDigits, formatSatsGrouped, rescaleMinor, sumMinor } from "@/lib/terminal/amount";
import type { PaymentState } from "@/theme";

import {
  followUpAmount,
  type ActivityItem,
  type ActivitySource,
  type ActivityState,
  type Fiat,
  type FollowUp
} from "./model";

export const SOURCE_ICONS: Record<ActivitySource, IconName> = {
  pos: "calculator",
  link: "file-invoice",
  page: "qrcode",
  // As "Integrations" in the navigation.
  integration: "plug",
  receive: "arrow-down",
  send: "arrow-up",
  // Funds the operators' watchtower defended, back in the balance.
  recovered: "shield-halved",
  fees: "coins"
};

/** A row's icon: its source's, a card's for a sale paid by bank card. */
export function sourceIcon(item: Pick<ActivityItem, "source" | "bankCard">): IconName {
  return item.bankCard ? "credit-card" : SOURCE_ICONS[item.source];
}

/**
 * Card brands' names as the cards write them, never translated, by the Stripe SDK's name of the
 * brand in lower case without separators ("cartes_bancaires", "cartesBancaires": "cartesbancaires").
 */
const CARD_BRAND_NAMES: ReadonlyMap<string, string> = new Map([
  ["visa", "Visa"],
  ["mastercard", "Mastercard"],
  ["maestro", "Maestro"],
  ["amex", "American Express"],
  ["americanexpress", "American Express"],
  ["cartesbancaires", "CB"],
  ["interac", "Interac"],
  ["discover", "Discover"],
  ["jcb", "JCB"],
  ["unionpay", "UnionPay"],
  ["diners", "Diners Club"],
  ["dinersclub", "Diners Club"],
  ["eftpos", "eftpos"],
  ["eftposau", "eftpos"]
]);

/**
 * "Visa •••• 4242": the card that paid a sale (ActivityItem.bankCard), its brand's name (as the SDK
 * names it when not known) and its last 4 digits, each when told; null when neither is.
 */
export function bankCardText(card: Pick<BankCardPaymentRef, "brand" | "last4">): string | null {
  const brand =
    card.brand === null
      ? null
      : (CARD_BRAND_NAMES.get(card.brand.toLowerCase().replace(/[^a-z0-9]/g, "")) ?? card.brand);
  const digits = card.last4 === null ? null : `•••• ${card.last4}`;
  const parts = [brand, digits].filter((part): part is string => part !== null);
  return parts.length === 0 ? null : parts.join(" ");
}

/**
 * The pill of each state (theme `colors.state`): "Failed" and "Canceled" in the canceled red, as
 * the wallet.
 */
const PILL_STATES: Record<ActivityState, PaymentState> = {
  draft: "draft",
  open: "open",
  underpaid: "underpaid",
  unconfirmed: "unconfirmed",
  validating: "unconfirmed",
  expired: "expired",
  canceled: "canceled",
  inProgress: "open",
  failed: "canceled"
};

/**
 * The sign of a state's pill: "Open" the open state's pulsing dot, "Underpaid" the warning
 * triangle; in "To follow up" as on the rows and in their details. "Confirming" has its own
 * (StatusPill's ChainLoader), which a sign here would replace.
 */
export const PILL_SIGNS: Partial<Record<ActivityState, PillSign>> = {
  open: "pulse",
  underpaid: "warning",
  validating: "hourglass"
};

/**
 * The sign of a row "Paid" ("Wallet", an invoice's details): the warning's triangle, in the settled
 * green, when it is paid because the owner accepted what it received, short of its amount
 * (something out of the ordinary happened; its details say what); none otherwise.
 */
export function paidSign(item: Pick<ActivityItem, "acceptance"> | null): PillSign | undefined {
  return item?.acceptance?.status === "accepted" ? "warning" : undefined;
}

/** A row's pill: its state's colours, its label, and its sign. */
export type ActivityPill = { state: PaymentState; label: string; sign?: PillSign };

/** What a row done says of itself, by its source. */
const DONE = {
  pos: "paid",
  link: "paid",
  page: "paid",
  integration: "paid",
  receive: "received",
  send: "sent",
  recovered: "received",
  fees: "received"
} as const;

/**
 * What a row's "Status" is, whatever the app's language: its state, else what is done (`done:paid`,
 * `done:received`, `done:sent`). One key per label of `status`: the desktop table's filter of
 * "Status" keeps a value hidden across a change of language.
 */
export function statusKey(item: ActivityItem): StatusKey {
  return item.state ?? `done:${doneOf(item)}`;
}

/** What `item`, done, says of itself: of a payment page's deposit without its sale, "received". */
function doneOf({ source, saleUntold }: ActivityItem): (typeof DONE)[ActivitySource] {
  return saleUntold ? "received" : DONE[source];
}

export type StatusKey = ActivityState | `done:${(typeof DONE)[ActivitySource]}`;

/** The colour of a row's amount (`tone`). */
export type AmountTone = "muted" | "received" | "plain";

/** An empty cell: a sale without a note's "Description", "By" for nobody. */
export const EMPTY_CELL = "—";

/**
 * The digits `amountMinor` compares amounts with: the most a recorded amount carries (the readers
 * of sales, declarations and card movements accept up to 8), so that every one is rescaled up.
 */
const SORT_DIGITS = 8;

/**
 * `value` in minor units with SORT_DIGITS digits, rescaled up (exact), to compare amounts recorded
 * with other digits. Null with more digits than that: no common scale, so it sorts last.
 */
export function sortMinor(value: { minor: bigint; digits: number }): bigint | null {
  return value.digits > SORT_DIGITS ? null : rescaleMinor(value.minor, value.digits, SORT_DIGITS);
}

/** States whose amount was not received (a grey, unsigned amount). */
const UNPAID: readonly (ActivityState | null)[] = [
  "draft",
  "open",
  "expired",
  "canceled",
  "failed"
];

/** A row's value in minor units of `currency` (exact, unsigned): what `amount` writes. */
export type RowValue = { minor: bigint; digits: number; currency: string };

/**
 * The rate recorded at a row's payment (src/features/wallet/payment-rates.ts): its latest done, the
 * one the row is dated by (model.ts), as "Export" takes it (export/rows.ts' rowRate); null when
 * none is known.
 */
export function paidRate(
  item: ActivityItem,
  rates: ReadonlyMap<string, PaymentRate>
): PaymentRate | null {
  // A row copied from the v2 account (model.ts, `imported`): the price the v2 server recorded
  // nearest its date, never one of the wallet's own payments (it has none).
  if (item.imported) return item.imported.rate;
  let latest: ActivityItem["payments"][number] | null = null;
  for (const payment of item.payments) {
    if (payment.status !== "completed") continue;
    if (!latest || payment.timestamp > latest.timestamp) latest = payment;
  }
  return (latest && rates.get(latest.id)) ?? null;
}

/**
 * What the activity's rows write (model.ts), in the app's language and the device's number format.
 * A sale's amount is the one typed at the keypad, in its currency. What nobody typed in francs (a
 * transfer, a sale in sats alone) is valued at its payment once done (its value in fiat at the time
 * of payment): its sats at the rate recorded then (payment-rates.ts), in that rate's currency, none
 * while it is not known (its sats alone); still on its way, at the current rate of the point of
 * sale (wallet/format.ts), none during a rate outage.
 */
export function useActivityFormat() {
  const { t } = useTranslation();
  const wallet = useWalletFormat();
  const { languageTag, digits, shownRate } = usePosProfile();
  const rates = useSyncExternalStore(followPaymentRates, knownPaymentRates);

  const fiatText = (fiat: Fiat, sign: Sign = ""): string =>
    withCurrency(
      formatSignedFiat(BigInt(fiat.minor), fiat.digits, languageTag, ""),
      fiat.currency,
      languageTag,
      sign
    );

  /** "17,46 CHF", signed `sign`, with the currency's symbol (withCurrency). */
  const valueText = (value: RowValue, sign: Sign = ""): string =>
    withCurrency(
      formatSignedFiat(value.minor, value.digits, languageTag, ""),
      value.currency,
      languageTag,
      sign
    );

  /**
   * `value`, what `sats` are worth, as valueText writes it; "< 0,01 CHF" for less than half a minor
   * unit, never a value that says nothing moved.
   */
  const worthText = (value: RowValue, sats: bigint, sign: Sign = ""): string =>
    value.minor > 0n || sats === 0n
      ? valueText(value, sign)
      : `${sign}< ${valueText({ ...value, minor: 1n })}`;

  /**
   * What was sent is signed "−"; what came in is not signed: its amount is green once received
   * (`tone`).
   */
  const sign = (item: ActivityItem): Sign => {
    if (UNPAID.includes(item.state)) return "";
    return item.source === "send" ? "−" : "";
  };

  /**
   * The rate a row's sats are valued at (see above): done, the rate recorded at its payment; else
   * the current rate. Null when none is known.
   */
  const rateOf = (
    item: ActivityItem
  ): { rate: number; digits: number; currency: string } | null => {
    if (item.state === null) {
      const paid = paidRate(item, rates);
      if (paid === null) return null;
      return { rate: paid.rate, digits: currencyDigits(paid.currency), currency: paid.currency };
    }
    if (shownRate === undefined) return null;
    return { rate: shownRate, digits, currency: wallet.currency };
  };

  /**
   * A row's value (see above): the sale's amount; else its sats at the rate they are valued at
   * (rateOf). Null when none is known.
   */
  const value = (item: ActivityItem): RowValue | null => {
    if (item.fiat) {
      return {
        minor: BigInt(item.fiat.minor),
        digits: item.fiat.digits,
        currency: item.fiat.currency
      };
    }
    if (item.sats === null) return null;
    const at = rateOf(item);
    if (at === null) return null;
    return {
      minor: satsToFiatMinor(item.sats, at.digits, at.rate),
      digits: at.digits,
      currency: at.currency
    };
  };

  /**
   * "0,75 CHF": a send's fees, `sats`, at the rate its sats are valued at (rateOf), as `amount`
   * writes a value ("< 0,01 CHF" for less than half a minor unit); null when no rate is known. A
   * sale typed in francs too: its fees were never typed.
   */
  const feeText = (item: ActivityItem, sats: bigint): string | null => {
    const at = rateOf(item);
    if (at === null) return null;
    const shown = {
      minor: satsToFiatMinor(sats, at.digits, at.rate),
      digits: at.digits,
      currency: at.currency
    };
    return worthText(shown, sats);
  };

  /**
   * "17,46 CHF", "−142,20 CHF": the row's value (`value`); null without one. Sats worth less than
   * half a minor unit would read "0,00": "< 0,01 CHF" ("−< 0,01 CHF" sent), never a value that says
   * nothing moved; their sats, exact, under it or in its details. `as`: its sign, unless written
   * another way (unsigned, under its sats).
   */
  const amount = (item: ActivityItem, as: Sign = sign(item)): string | null => {
    const shown = value(item);
    if (shown === null) return null;
    return item.fiat || item.sats === null ? valueText(shown, as) : worthText(shown, item.sats, as);
  };

  /**
   * The amount `amount` writes, in minor units of the display currency with SORT_DIGITS digits,
   * signed (sent: negative), to sort the table by: exact (hard rule 3), whatever the digits it was
   * recorded with (another platform's, or before its currency had fewer). null when it writes none,
   * or in another currency (a sale typed in it, a rate recorded in a former display currency): such
   * rows come last.
   */
  const amountMinor = (item: ActivityItem): bigint | null => {
    const shown = value(item);
    if (shown === null || shown.currency !== wallet.currency) return null;
    const minor = sortMinor(shown);
    if (minor === null) return null;
    return sign(item) === "−" ? -minor : minor;
  };

  /** Not received: the amount in grey, without a sign. */
  const muted = (item: ActivityItem): boolean => UNPAID.includes(item.state);

  /**
   * The colour of a row's amount: grey when not received (`muted`), green once received (what its
   * pill says "Paid" or "Received" of, in the same green: a state proven, never one in progress),
   * else the text's own (what was sent, what is still on its way).
   */
  const tone = (item: ActivityItem): AmountTone => {
    if (muted(item)) return "muted";
    if (item.state === null && item.source !== "send") return "received";
    return "plain";
  };

  /**
   * "Description": the note (an integration's: its note, else its order's reference); a sale of the
   * point of sale or of an integration without one is "—", as "By" for nobody. A payment page's:
   * its customer's message, else the page's name.
   */
  const title = (item: ActivityItem): string => {
    // An invoice of "New invoice": its recipient.
    if (item.invoice) return item.invoice.recipient || item.invoice.number;
    if (item.note) return item.note;
    if (item.source === "pos" || item.source === "integration") return EMPTY_CELL;
    if (item.source === "link") return t("activity.titles.link");
    if (item.source === "page") return by(item) ?? source(item);
    if (item.source === "recovered") return t("activity.titles.recovered");
    // A sale to Mt Pelerin (its record read): "Sale in CHF", its currency, not the memo of its
    // invoice, Mt Pelerin's.
    if (item.mtpSale) {
      return t("activity.titles.mtpSale", { currency: item.mtpSale.received.currency });
    }
    // A sending to a contact: its name as it was then.
    if (item.contact) return item.contact.label;
    if (item.imported?.kind === "withdraw") return t("activity.titles.payout");
    if (item.imported?.kind === "referral") return t("activity.titles.referral");
    const [payment] = item.payments;
    return payment ? wallet.title(payment) : t(`activity.sources.${item.source}`);
  };

  /**
   * The title under a row's pill in its details: `title`, but none for a payment sent whose
   * "Recipient" says it already (recipientOf: the Lightning address paid, or "Withdrawal" beside the
   * address it paid), nor for a sending to a contact, whose "Contact" names it. A title of its own
   * (a sale to Mt Pelerin's) stays.
   */
  const detailTitle = (item: ActivityItem): string | null => {
    if (item.contact) return null;
    const text = title(item);
    const [payment] = item.payments;
    if (
      item.source === "send" &&
      item.payments.length === 1 &&
      payment &&
      recipientOf(payment) !== null &&
      text === wallet.title(payment)
    ) {
      return null;
    }
    return text;
  };

  /** Where a row comes from: its source, "Bank card" for a sale paid by bank card. */
  const source = (item: ActivityItem): string =>
    item.bankCard ? t("activity.bankCard.label") : t(`activity.sources.${item.source}`);

  const by = (item: ActivityItem): string | null => {
    if (!item.by) return null;
    return item.by.kind === "you" ? t("activity.you") : item.by.name;
  };

  const pill = (item: ActivityItem): ActivityPill | null =>
    item.state === null
      ? null
      : {
          state: PILL_STATES[item.state],
          label: t(`activity.states.${item.state}`),
          sign: PILL_SIGNS[item.state]
        };

  /**
   * The desktop table's "Status" and a row's details: its pill, else what is done, in green: "Paid"
   * for a sale or a link, "Received" for the wallet's own receptions, "Sent" for what it sent, with
   * a triangle when the owner accepted it paid short (paidSign). A mobile row keeps its second line
   * for its time and who took it (`pill`, `meta`).
   */
  const status = (item: ActivityItem): ActivityPill =>
    pill(item) ?? {
      state: "settled",
      label: t(`activity.done.${doneOf(item)}`),
      sign: paidSign(item)
    };

  /**
   * The second line of a mobile row, on one line: its time, then who took it (the device's name,
   * the integration's, "You"), its time alone when no record names one. Not where it comes from
   * ("Point of sale"…): its icon says it, its details too; but "Bank card" for a sale paid by bank
   * card, whose amount is not in the balance; and "Payment page" for a sale the page's name titles.
   */
  const meta = (item: ActivityItem): string => {
    const [payment] = item.payments;
    if ((item.source === "receive" || item.source === "send") && payment) {
      const kind = wallet.kind(payment);
      // No kind said (a transfer the SDK cannot tell): its time alone.
      if (kind === null) return wallet.time(item.timestamp);
      return t("wallet.meta", { time: wallet.time(item.timestamp), kind });
    }
    const when = item.bankCard
      ? t("wallet.meta", { time: wallet.time(item.timestamp), kind: source(item) })
      : wallet.time(item.timestamp);
    const taker = item.source === "page" && !item.note ? source(item) : by(item);
    return taker === null ? when : `${when} · ${taker}`;
  };

  /**
   * The desktop table's date: "Today · 14:32", "Yesterday · 18:20", "30.09 · 17:40", in the device
   * locale (wallet/format.ts' `day`).
   */
  const stamp = (item: Pick<ActivityItem, "timestamp">, now: Date): string => {
    // Calendar days, as the list's (wallet/model.ts): a day of 23 or 25 hours stays one.
    const when = dayOf(item.timestamp, now);
    let day: string;
    if (when === "today" || when === "yesterday") day = wallet.day(when);
    else {
      const options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit" };
      if (when.getFullYear() !== now.getFullYear()) options.year = "2-digit";
      day = formatDate(when, languageTag, options);
    }
    return t("activity.stamp", { day, time: wallet.time(item.timestamp) });
  };

  /**
   * The total of a state of "To follow up" (followUpAmount): in the display currency, the sats of a
   * transfer at the current rate. Sats when none of them has a fiat amount and there is no rate;
   * null when they cannot be added up (another currency, no rate for a transfer).
   */
  const total = (state: FollowUp, items: readonly ActivityItem[]): string | null => {
    // Nothing to add up: its count (0) says it.
    if (items.length === 0) return null;
    // Amounts recorded with more digits (before their currency had fewer) add up exactly, with them.
    const parts: { minor: bigint; digits: number }[] = [];
    let sats = 0n;
    let fiatCount = 0;
    let convertible = true;
    for (const item of items) {
      const value = followUpAmount(item);
      if (!value) continue;
      if ("fiat" in value) {
        fiatCount += 1;
        if (value.fiat.currency !== wallet.currency) convertible = false;
        else parts.push({ minor: BigInt(value.fiat.minor), digits: value.fiat.digits });
      } else {
        sats += value.sats;
        if (shownRate === undefined) convertible = false;
        else parts.push({ minor: satsToFiatMinor(value.sats, digits, shownRate), digits });
      }
    }
    let text: string | null;
    if (convertible) {
      const sum = sumMinor(parts, digits);
      text = fiatText({ minor: Number(sum.minor), digits: sum.digits, currency: wallet.currency });
    } else if (fiatCount === 0) text = `${formatSatsGrouped(sats)} sats`;
    else text = null;
    return text !== null && state === "underpaid" ? t("activity.rest", { amount: text }) : text;
  };

  /**
   * Why a sale paid on-chain is not in the balance yet (pendingCredit), for its details' callout:
   * received and confirmed (deep enough to claim: as many confirmations as that, or more, never
   * told as an exact count), then its credit, waiting; then why, with the claim's ceiling in the
   * device locale's grouping ("300 sats"): the most its claim will take from it, or the limit its
   * claim's price is above ("fees"), with that price when the row tells it (pendingCreditFeeSats,
   * "feesQuoted"). Null for any other row.
   */
  const creditCallout = (item: ActivityItem): { steps: CalloutStep[]; text: string } | null =>
    item.pendingCredit
      ? {
          steps: [
            {
              label: t("activity.pendingCredit.received"),
              detail: t("activity.pendingCredit.confirmed"),
              done: true
            },
            {
              label: t("activity.pendingCredit.credit"),
              detail: t("activity.pendingCredit.waiting"),
              done: false
            }
          ],
          text:
            item.pendingCredit === "fees" && item.pendingCreditFeeSats !== undefined
              ? t("activity.pendingCredit.feesQuoted", {
                  price: `${formatInteger(item.pendingCreditFeeSats, languageTag)} sats`,
                  fee: `${formatInteger(MAX_DEPOSIT_CLAIM_FEE_SATS, languageTag)} sats`
                })
              : t(`activity.pendingCredit.${item.pendingCredit}`, {
                  fee: `${formatInteger(MAX_DEPOSIT_CLAIM_FEE_SATS, languageTag)} sats`
                })
        }
      : null;

  return {
    ...wallet,
    fiatText,
    valueText,
    worthText,
    sign,
    value,
    amount,
    feeText,
    amountMinor,
    muted,
    tone,
    title,
    detailTitle,
    source,
    by,
    pill,
    status,
    meta,
    stamp,
    total,
    creditCallout
  };
}

export type ActivityFormat = ReturnType<typeof useActivityFormat>;
