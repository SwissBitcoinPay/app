import { bankCardText } from "@/features/activity/format";
import type { ActivityItem } from "@/features/activity/model";
import type { Sale } from "@/features/terminal/pos";
import type { PaymentMethod, SaleState } from "@/features/terminal/useSale";
import { referenceOf, shortReference } from "@/features/wallet/model";
import type { Receipt, ReceiptCardLine } from "@/lib/receipt/model";
import { SATS_CURRENCY } from "@/lib/sats";
import type { BankCardReceipt } from "@/lib/tap-to-pay/terminal";
import { isMemberProfile, type TerminalProfile } from "@/lib/terminal/model";
import { posUnitOf } from "@/lib/terminal/pos-unit";

/*
 * The receipt (src/lib/receipt/model.ts) of a sale the point of sale just took, and of a paid row of
 * the history.
 */

/** Who took the sale, for its receipt: an employee's device says its name. */
export function takerOf(profile: TerminalProfile): string | null {
  return isMemberProfile(profile) ? profile.memberName : null;
}

function receiptOfSale(
  sale: Sale,
  profile: TerminalProfile,
  paid: Pick<Receipt, "paidAt" | "sats" | "rate" | "method" | "cardLines"> & {
    reference: string | null;
  }
): Receipt {
  return {
    businessName: profile.businessName,
    takenBy: takerOf(profile),
    lines: sale.lines ?? null,
    note: sale.note,
    // As the paid screen writes it: a sale typed in BTC in BTC.
    amount: { minor: sale.minor, digits: posUnitOf(sale.unit).digits, unit: sale.unit },
    kind: "sale",
    ...paid,
    reference: paid.reference && shortReference(paid.reference)
  };
}

/** A sale paid in bitcoin: `rate`, the price it was fixed at, null when not known. */
export function bitcoinReceipt(
  sale: Sale,
  profile: TerminalProfile,
  paid: {
    paidAt: Date;
    received: bigint;
    rate: number | null;
    method: PaymentMethod | null;
    reference: string | null;
  }
): Receipt {
  // Typed in sats or BTC: the amount is the bitcoin one already.
  const inBitcoin = sale.currency === SATS_CURRENCY;
  return receiptOfSale(sale, profile, {
    paidAt: paid.paidAt,
    sats: inBitcoin ? null : paid.received,
    rate: inBitcoin ? null : paid.rate,
    method: paid.method,
    cardLines: [],
    reference: paid.reference
  });
}

/** How a sale paid short was paid, and what its receipt refers to. */
export function underpaidPayment(
  state: Extract<SaleState, { phase: "underpaid" | "underpaidEnded" }>
): { method: PaymentMethod; reference: string | null } {
  const onchain =
    state.phase === "underpaid" ? state.txids : state.transactions.map(({ txid }) => txid);
  const lightning =
    state.phase === "underpaid"
      ? state.receipts.find((receipt) => receipt.kind === "lightning")
      : null;
  const byLightning = state.phase === "underpaid" ? lightning !== undefined : state.lightning > 0n;
  return {
    method: !byLightning ? "onchain" : onchain.length > 0 ? "mixed" : "lightning",
    reference: lightning?.paymentHash ?? onchain[0] ?? null
  };
}

/** What `receipt` tells of a card and its authorization: what it does not tell is left out. */
function cardLinesOf(
  receipt: Pick<BankCardReceipt, "brand" | "last4"> & Partial<BankCardReceipt>
): ReceiptCardLine[] {
  const told: [ReceiptCardLine["label"], string | null | undefined][] = [
    ["cardNumber", bankCardText(receipt)],
    ["application", receipt.applicationName],
    ["aid", receipt.aid],
    ["authorization", receipt.authorizationCode],
    ["response", receipt.authorizationResponseCode]
  ];
  return told.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}

/** A sale paid by bank card: `receipt`, what Stripe's SDK told of the card. */
export function cardReceipt(
  sale: Sale,
  profile: TerminalProfile,
  paid: { paidAt: Date; receipt: BankCardReceipt | null; reference: string | null }
): Receipt {
  return receiptOfSale(sale, profile, {
    paidAt: paid.paidAt,
    sats: null,
    rate: null,
    method: "card",
    cardLines: paid.receipt ? cardLinesOf(paid.receipt) : [],
    reference: paid.reference
  });
}

function methodOf({ payments }: ActivityItem): Receipt["method"] {
  const networks = new Set(payments.map(({ network }) => network));
  if (networks.size === 2 && networks.has("lightning") && networks.has("bitcoin")) return "mixed";
  if (networks.size !== 1) return null;
  return networks.has("lightning") ? "lightning" : networks.has("bitcoin") ? "onchain" : null;
}

/** The amount of a row of the history: in sats for a sale asked in bitcoin alone (saleFiatOf). */
function amountOf({ fiat, sats }: ActivityItem): Receipt["amount"] | null {
  if (fiat !== null) return { minor: fiat.minor, digits: fiat.digits, unit: fiat.currency };
  return sats === null ? null : { minor: Number(sats), digits: 0, unit: SATS_CURRENCY };
}

/**
 * The receipt of `item`, a row of the history, printed again; null for a row without one: it is a
 * sale of the point of sale, of a payment link or of a payment page, paid (a deposit whose sale is
 * not told proves none). Its basket and its rate are not kept.
 */
export function activityReceipt(item: ActivityItem, profile: TerminalProfile): Receipt | null {
  const { source, bankCard } = item;
  const sale =
    (source === "pos" || source === "link" || source === "page") &&
    !item.invoice &&
    !item.saleUntold;
  const amount = amountOf(item);
  if (!sale || item.state !== null || amount === null) return null;
  const common = {
    businessName: profile.businessName,
    takenBy: item.by?.kind === "member" ? item.by.name : takerOf(profile),
    paidAt: new Date(item.timestamp * 1000),
    lines: null,
    note: item.note,
    amount,
    rate: null,
    kind: "duplicate"
  } as const;
  if (bankCard) {
    return {
      ...common,
      sats: null,
      method: "card",
      cardLines: "paymentIntent" in bankCard ? cardLinesOf(bankCard) : [],
      reference: shortReference(
        "paymentIntent" in bankCard ? bankCard.paymentIntent : bankCard.paymentLink
      )
    };
  }
  const [payment] = item.payments;
  return {
    ...common,
    // The amount is the bitcoin one already without a fiat one.
    sats: item.fiat === null ? null : item.sats,
    method: methodOf(item),
    cardLines: [],
    reference: payment ? shortReference(referenceOf(payment)) : null
  };
}
