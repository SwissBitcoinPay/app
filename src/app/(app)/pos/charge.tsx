import { useFocusEffect, useIsFocused, useNavigation, useRouter } from "expo-router";
import type { TFunction } from "i18next";
import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type Ref
} from "react";
import { useTranslation } from "react-i18next";
import {
  Platform,
  ScrollView,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
  type StyleProp,
  type ViewInstance,
  type ViewStyle
} from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { AmountBlock, SatsAmount } from "@/components/ui/AmountBlock";
import { BusinessLogo } from "@/components/ui/BusinessLogo";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { CodePlate } from "@/components/ui/CodePlate";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Countdown } from "@/components/ui/Countdown";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Icon, type IconName } from "@/components/ui/Icon";
import { prepareQrCodes, type QrMark } from "@/components/ui/qr-modules";
import { StatusPill } from "@/components/ui/StatusPill";
import { Text } from "@/components/ui/Text";
import { VerifiedDomainBadge } from "@/components/ui/VerifiedDomainBadge";
import { WaitingIndicator } from "@/components/ui/WaitingIndicator";
import { useShownDomain } from "@/features/domain-proof/device-domain";
import { useOptionalNotifications } from "@/features/notifications/NotificationsProvider";
import type { ReceiptPage } from "@/features/receipt/print";
import { PrintReceiptButton } from "@/features/receipt/PrintReceiptButton";
import { bitcoinReceipt, cardReceipt, underpaidPayment } from "@/features/receipt/receipts";
import { AutoReturnRing } from "@/features/terminal/AutoReturnRing";
import {
  BankCardBusyLine,
  BankCardButton,
  BankCardUnresolved,
  TapToPayButton,
  bankCardReceiptText,
  bankCardRefusalOf,
  brandName,
  notOfferedRefusal,
  shareBankCardReceipt
} from "@/features/tap-to-pay/BankCardParts";
import { useRememberedRefusal } from "@/features/tap-to-pay/device-refusal";
import { useReaderState } from "@/features/tap-to-pay/reader-state";
import { testBankCardSalesRecorded } from "@/features/tap-to-pay/sale-record";
import {
  useBankCardPayment,
  type BankCardDevice,
  type BankCardOffer,
  type BankCardState
} from "@/features/tap-to-pay/useBankCardPayment";
import { useBankCardSetup } from "@/features/tap-to-pay/useBankCardSetup";
import { useUnlocked } from "@/features/navigation/lock";
import { useShellUnlock } from "@/features/navigation/unlock-context";
import { Arriving } from "@/features/payment-link/page-moves";
import { useShownCardSale } from "@/features/payment-link/useShownCardSale";
import { BoltCardReader } from "@/features/terminal/BoltCardReader";
import type { CardRefusal } from "@/features/terminal/card-refusal";
import { CardRefusalVeil } from "@/features/terminal/CardRefusalVeil";
import {
  codeMark,
  codeUri,
  hasCodeChoice,
  saleCodes,
  type CodeKind
} from "@/features/terminal/code-kind";
import { CodeKindSwitch } from "@/features/terminal/CodeKindSwitch";
import { CodeRing } from "@/features/terminal/CodeRing";
import { CONTACTLESS_LINE, ContactlessButtons } from "@/features/terminal/Contactless";
import { EntryStage, useEntryTarget, useKeypadEntry } from "@/features/terminal/KeypadEntry";
import { NfcStartNotice } from "@/features/terminal/NfcStartNotice";
import { useNoticeMotion } from "@/features/terminal/notice-motion";
import {
  ArrivalStage,
  isWaitingPhase,
  useCodeVeil,
  usePaidArrival,
  type OutcomeArrival,
  type WaitingLeave
} from "@/features/terminal/PaidArrival";
import { PhoneTapButton, PhoneTapLine } from "@/features/terminal/PhoneTap";
import {
  PosFrame,
  POS_COLUMN_WIDTH,
  posColumn,
  type HeaderAction
} from "@/features/terminal/PosFrame";
import { SaleNote } from "@/features/terminal/SaleNote";
import { ReceivedTransactions } from "@/features/onchain/ReceivedTransactions";
import { UnderpaidChain } from "@/features/onchain/UnderpaidChain";
import {
  usePointOfSale,
  usePos,
  usePosProfile,
  type InvoiceWait,
  type Sale
} from "@/features/terminal/pos";
import { useBusinessRegistry } from "@/features/terminal/registry-key";
import { useSaleAcceptance } from "@/features/terminal/useSaleAcceptance";
import { useClockOffset } from "@/features/terminal/useClockOffset";
import { usePhoneTap } from "@/features/terminal/usePhoneTap";
import { acceptsOnchain } from "@/config/onchain";
import { useSaleRecord } from "@/features/team/useSaleRecord";
import { useTakerKey } from "@/features/team/useTakerKey";
import { INVOICE_EXPIRY_SECONDS } from "@/features/terminal/invoice";
import {
  EndedRequest,
  LateCountdown,
  lateCheckTime,
  SettlingPayment
} from "@/features/terminal/LateCheck";
import { addressPoolOf, type OnchainUnavailable } from "@/features/terminal/onchain-pool";
import { usePosOptions, type PosOptions } from "@/features/terminal/options";
import { isTakingsSuspended } from "@/features/recovery-check/policy";
import { useCharge, type ChargeState, type PaymentMethod } from "@/features/terminal/useCharge";
import { useBranding } from "@/features/terminal/branding";
import {
  usePaymentLink,
  type LinkLogos,
  type PaymentOffer
} from "@/features/terminal/usePaymentLink";
import { WAITING_ROWS, waitingLayout } from "@/features/terminal/waiting-layout";
import { formatDate } from "@/lib/locale/date";
import { formatInteger } from "@/lib/locale/format";
import { issuerSeconds } from "@/lib/clock";
import type { NfcStartFailure } from "@/lib/nfc/reader-start";
import { paymentUri } from "@/lib/onchain/bip21";
import { explorerName } from "@/lib/onchain/tx-page";
import { payerNodeOf, type BitcoinNode } from "@/lib/onchain/node";
import { saleRegistry, takerTag } from "@/lib/registry/registry";
import { secureRandomBytes } from "@/lib/random";
import { currentRelays } from "@/lib/relays/current";
import { SATS_CURRENCY } from "@/lib/sats";
import type { Receipt } from "@/lib/receipt/model";
import { fiatToSats, formatFiat, formatSatsGrouped, splitFiat } from "@/lib/terminal/amount";
import { isMemberProfile, ownerProfile, profileAccount } from "@/lib/terminal/model";
import { posUnitOf } from "@/lib/terminal/pos-unit";
import {
  makeStyles,
  palette,
  type PaymentState,
  proseLineHeight,
  qr,
  radius,
  sans,
  tracked,
  type,
  useTheme
} from "@/theme";

/** The paid screen goes back to the keypad on its own after this delay. */
export const AUTO_RETURN_MS = 10_000;

const QR_MOBILE = 216;
const QR_DESKTOP = 340;
/**
 * The business's full logo on the code's screen: its box, by layout (BusinessLogo). On a phone,
 * the header's centre (64 high); on a computer, the amount's column (360 wide).
 */
const LOGO_BOX = { mobile: { width: 180, height: 48 }, desktop: { width: 240, height: 64 } };

/** The paid and expired screens: the outcome's disc, and its icon. */
const DISC = { mobile: { size: 96, icon: 38 }, desktop: { size: 112, icon: 44 } };
/** An outcome's and an underpaid sale's space between their rows. */
const WAITING_GAP = 16;
/** France's card brands, under "Tap to Pay on iPhone". */
const TAP_TO_PAY_BRANDS = 31;

/** A code the sale showed: its network when it has one only, and whether another could show. */
type ShownCode = { uri: string; choice: boolean; mark: QrMark | null };

type WaitingState = Extract<ChargeState, { phase: "creating" | "open" | "checking" }>;

function isWaiting(state: ChargeState): state is WaitingState {
  return isWaitingPhase(state.phase);
}

/** What the waiting screen shows of `state` (its state is a new object at each render). */
function shownKey(state: WaitingState, sats: bigint): string {
  switch (state.phase) {
    case "creating":
      return `creating|${state.waitingForRate}|${sats}`;
    case "checking":
      return `checking|${state.bitcoin}|${state.paymentSeen}|${state.lateUntil}|${state.settling}|${sats}`;
    case "open":
      return `open|${state.invoice?.pr ?? ""}|${state.address ?? ""}|${state.onchainUnavailable}|${state.endsAt}|${sats}`;
  }
}

/**
 * Waiting for payment, payment detected, expiry, underpayment: the invoice of the
 * sale fixed on the keypad, its payment, or its end. Its QR carries both networks when the device
 * has an on-chain address left (BIP-21, src/features/terminal/onchain-pool.ts), else Lightning
 * only, Bitcoin not named under it. An on-chain payment shows "Confirming" until 3 blocks deep;
 * the screen stays there, without going back on its own.
 * Past the invoice's end, "Expired" waits for the 2 minutes a payment may still be reported in
 * ("Request expired" meanwhile), and until the address was read unpaid. Underpaid, the rest is
 * payable until the sale's end; past it, the sale stays "Underpaid".
 *
 * No "Cancel": a Lightning invoice cannot be revoked, it
 * stays open, payable, for its 10 minutes whatever the screen shows. "Back" only leaves this
 * screen, for the one the sale was charged from (the keypad, the scan, the basket); the invoice's
 * outcome shows in "Wallet" or "My activity".
 */
export default function ChargeScreen() {
  const { sale } = usePos();
  // A reload of the web app, a link, a sale paid while another destination showed: no sale to
  // charge.
  if (!sale) return <BackToKeypad />;
  return <Charge sale={sale} />;
}

/**
 * The frame of every phase of the sale: in the mobile layout, the point of sale's column (a
 * tablet); on desktop, its own layouts. One frame, so that a new phase cannot leave it out.
 */
function ChargeFrame({
  waiting = false,
  children,
  ...props
}: Omit<ComponentProps<typeof PosFrame>, "contentStyle" | "arrival"> & {
  /** The waiting screen: on a phone, the keypad gives way to it (KeypadEntry.tsx). */
  waiting?: boolean;
}) {
  const desktop = useIsDesktop();
  const entry = useKeypadEntry(waiting && !desktop);
  return (
    <PosFrame {...props} arrival={entry.header} contentStyle={desktop ? undefined : posColumn}>
      {desktop ? children : <EntryStage entry={entry}>{children}</EntryStage>}
    </PosFrame>
  );
}

/**
 * Back to the keypad once this screen shows. Not `Redirect`: its `replace` puts a second keypad in
 * place of this screen, over the one below.
 */
function BackToKeypad() {
  const router = useRouter();
  useFocusEffect(() => {
    router.dismissTo("/pos");
  });
  return null;
}

/**
 * Whether a sale in this phase was paid, even in part (every phase listed: a new one must be
 * placed); undefined while a payment is checked, the sale then as it was before.
 */
function paidIn(phase: ChargeState["phase"]): boolean | undefined {
  switch (phase) {
    // An on-chain payment being confirmed: the customer has paid.
    case "paid":
    case "unconfirmed":
      return true;
    // Paid in part, before or past its end: charging its whole amount again would charge the
    // customer too much.
    case "underpaid":
    case "underpaidEnded":
      return true;
    // A payment came, which another sale declared too: charging again could charge it twice.
    case "disputed":
      return true;
    case "checking":
      return undefined;
    case "creating":
    case "open":
    case "expired":
    case "failed":
      return false;
  }
}

/** What a sale in this phase still waits for (every phase listed: a new one must be placed). */
function invoiceWaitOf(phase: ChargeState["phase"]): InvoiceWait {
  switch (phase) {
    case "creating":
    case "open":
    case "checking":
    case "underpaid":
      return "open";
    // Paid on-chain, not confirmed yet: its transaction may still be replaced (RBF).
    case "unconfirmed":
      return "unconfirmed";
    // Past its end, nothing is asked any more: a transaction may still come, nothing waits for it.
    // Disputed: nothing is asked any more, the owner settles it.
    case "disputed":
    case "underpaidEnded":
    case "paid":
    case "expired":
    case "failed":
      return null;
  }
}

function Charge({ sale }: { sale: Sale }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const navigation = useNavigation();
  const desktop = useIsDesktop();
  const {
    profile,
    languageTag,
    unitRate,
    setSale,
    setMinor,
    setBasket,
    setNote,
    setInvoiceWait,
    reset
  } = usePointOfSale();
  // The owner's device in till mode: its passkey opens the account.
  const unlockPrompt = useShellUnlock();
  const locked = !useUnlocked(ownerProfile(profile)?.walletId ?? "");
  const shellUnlock = locked ? unlockPrompt : null;
  // The sale's own currency and digits (Sale): the till's unit when it was charged, whose rate is
  // `unitRate` (another unit or reference currency since ends the sale: pos.tsx). A sale typed in
  // sats or BTC is recorded in sats, at the constant price of 1 BTC in sats (src/lib/rates/): its
  // amount due is the sats typed, at every hour.
  const { digits } = sale;
  const saleFiat = { minor: sale.minor, digits, currency: sale.currency };
  const rate = unitRate;
  // Shown in the unit it was typed in: "1 000 sats", "0.00001 BTC", "24.50 CHF".
  const currency = sale.unit;
  const bitcoin = sale.currency === SATS_CURRENCY;
  const shownDigits = bitcoin ? posUnitOf(sale.unit).digits : digits;
  // Its sats under the amount, but for an amount already in bitcoin (sats or BTC).
  const satsShown = !bitcoin;
  const [attempt, setAttempt] = useState(0);
  const [rateMissing, setRateMissing] = useState(false);
  const business = useBusinessRegistry(profile);
  // The business's full logo and its light version (the device's branding): shown over the code,
  // and carried by the sale's payment link to its page.
  const branding = useBranding(profile);
  const brandLogo = branding?.fullLogo ?? null;
  const brandLogoOnDark = branding?.fullLogoOnDark ?? null;
  const logos = useMemo(
    (): LinkLogos => ({ logo: brandLogo, logoOnDark: brandLogoOnDark }),
    [brandLogo, brandLogoOnDark]
  );
  // Who takes the sale, for the owner: its declarations say it.
  const takerKey = useTakerKey(profile);
  // The sale's keys, derived once: undefined while the device's registry and its key that marks
  // who took the sale are read, null without a registry.
  const registry = useMemo(() => {
    if (business === undefined || business === null || takerKey === undefined) {
      return business === null ? null : undefined;
    }
    const keys = saleRegistry(business, sale.key, sale.relays);
    return takerKey === null
      ? keys
      : { ...keys, taker: takerTag(takerKey, keys.saleKeys.nostr.publicKey) };
  }, [business, takerKey, sale.key, sale.relays]);
  // The sale's start on the issuer's clock: it follows the correction an invoice's date brings.
  const offset = useClockOffset();
  const startedAt = issuerSeconds(sale.tappedAt, offset);
  // The business's choice of on-chain payments ("On-chain payments", its settings) and its
  // tolerance of on-chain underpayments, held for the sale once read: a change meanwhile (an
  // employee's channel read again) neither drops the address the sale shows, which a payer may
  // have paid, nor gives it one, nor changes how its payment is judged (a sale keeps the
  // tolerance of its creation, src/lib/onchain/tolerance.ts). "Create the request again" follows them.
  const optionsNow = usePosOptions(profile);
  const saleId = `${sale.tappedAt}|${attempt}`;
  const [optionsHeld, setOptionsHeld] = useState<{ sale: string; options: PosOptions } | null>(
    null
  );
  if (optionsNow !== undefined && optionsHeld?.sale !== saleId) {
    setOptionsHeld({ sale: saleId, options: optionsNow });
  }
  const options = optionsHeld?.sale === saleId ? optionsHeld.options : optionsNow;
  // Started past the deadline of the owner's check of the 12 words (its options held), the sale is
  // not created (suspension.tsx): no invoice asked, no address taken, nothing declared. "Charge"
  // is off then; this holds for a deadline that came meanwhile. One started before goes on to its
  // end. Undefined while the options are read: nothing asked either.
  const refused =
    options === undefined ? undefined : isTakingsSuspended(options.suspendedFrom, startedAt);
  const onchain = options?.onchain;
  const tolerance = options?.onchainTolerance ?? 0;
  // The merchant's node this device reads the chain on (null: mempool.space), held with the sale's
  // options: its transactions' links lead to their pages there (TxLink).
  const chainNode = options?.bitcoinNode ?? null;
  // The owner's wallet's addresses, or the lot the owner gave an employee (src/features/team/);
  // none when the business accepts Lightning only, nor while its choice is read: the explorer is
  // not even asked about the pool's next address (useCharge).
  const pool = useMemo(
    () => (onchain === true && refused === false ? addressPoolOf(profile) : null),
    [onchain, refused, profile]
  );
  const { state, reached, now, dueNow, settlement, answered, lightningProofs } = useCharge({
    pool,
    lightningAddress: profile.lightningAddress,
    fiat: saleFiat,
    note: sale.note,
    attempt,
    tappedAt: sale.tappedAt,
    startedAt,
    rate:
      rate.rate !== undefined && rate.hour !== undefined
        ? { hour: rate.hour, rate: rate.rate }
        : null,
    // Nothing asked before the business's choice of on-chain payments is read either: the first
    // invoice would take an address of the pool meanwhile. Nor ever for a sale refused.
    registry: onchain === undefined || refused !== false ? undefined : registry,
    tolerance
  });
  // Which code the sale shows, chosen for this sale only: the next one, and this one created again,
  // show both networks.
  const [chosen, setChosen] = useState<{ sale: number; kind: CodeKind } | null>(null);
  const codeKind = chosen?.sale === sale.tappedAt ? chosen.kind : "both";
  // The code drawn follows in a render of its own: the switch answers the tap first.
  const drawnKind = useDeferredValue(codeKind);
  // What the screen asks for, and what "Share" shares (offerOf).
  const offer = offerOf(state, startedAt + INVOICE_EXPIRY_SECONDS, drawnKind);
  // The code shown last for this sale (its invoice, or an underpayment's rest): kept, blurred under
  // the spinner (on mobile, after VEIL_DELAY_MS sharp: useCodeVeil), while a payment seen is being
  // checked (Waiting).
  const shownCode = offer?.uri ?? null;
  const [lastCode, setLastCode] = useState<({ sale: number } & ShownCode) | null>(null);
  if (shownCode !== null && (lastCode?.sale !== sale.tappedAt || lastCode.uri !== shownCode)) {
    setLastCode({
      sale: sale.tappedAt,
      uri: shownCode,
      choice: state.phase === "open" && hasCodeChoice(state),
      mark: state.phase === "open" ? codeMark(state, drawnKind) : null
    });
  }
  const keptCode = lastCode?.sale === sale.tappedAt ? lastCode : null;
  // The sale's other codes, made before they are chosen.
  const open = state.phase === "open" ? state : null;
  useEffect(() => {
    if (open) return prepareQrCodes(saleCodes(open));
    // Again only for another request: `state` is a new object at each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open?.address, open?.invoice?.pr, open?.sats]);
  // The amount shown: due at the point of the hour, what was paid once it is, else the amount of
  // the hour the sale was charged in, until the next hour's is known.
  const sats =
    state.phase === "open"
      ? state.sats
      : state.phase === "paid" || state.phase === "unconfirmed"
        ? state.received
        : state.phase === "underpaidEnded"
          ? state.due
          : (dueNow ?? sale.sats);

  // The paid screen arriving (mobile, PaidArrival.tsx): the waiting screen leaves as it was last
  // shown (adjusted while rendering).
  const arrival = usePaidArrival(state.phase, desktop);
  const [shown, setShown] = useState<{ key: string; state: WaitingState; sats: bigint } | null>(
    null
  );
  if (isWaiting(state)) {
    const key = shownKey(state, sats);
    if (key !== shown?.key) setShown({ key, state, sats });
  }

  // Paid, even in part (paidIn): the keypad underneath (or the basket, for a sale charged from it)
  // starts afresh at once, and the sale is dropped once this screen is left, so that leaving it any
  // way (system back, swipe, then the browser's "forward") can never charge the same sale again.
  // A payment's transaction may still be replaced before it confirms (RBF): the sale then goes back
  // to its invoice, and the keypad gets its amount back (the basket its lines), as if it had never
  // been paid. While a payment is checked, the sale stays as it was.
  const paidNow = paidIn(state.phase);
  const [paidHeld, setPaidHeld] = useState(false);
  if (paidNow !== undefined && paidNow !== paidHeld) setPaidHeld(paidNow);
  const paymentLink = usePaymentLink({
    offer,
    endsAt: startedAt + INVOICE_EXPIRY_SECONDS,
    sale,
    profile,
    business: business ?? null,
    taker: registry?.taker ?? null,
    // The merchant's node, when the owner passes it on to the payers' pages.
    payerNode: payerNodeOf(chainNode),
    logos,
    tolerance,
    settlement
  });
  // The bank card of its payment link, on Stripe's page: read while nothing came in bitcoin.
  const focused = useIsFocused();
  const late = state.phase === "checking" && !state.paymentSeen;
  // A card held to the phone paid it (`onPhoneFor`, below): nothing more is awaited of its page.
  const [onPhoneFor, setOnPhoneFor] = useState<number | null>(null);
  const linkCard = useShownCardSale(paymentLink.pending, {
    waiting:
      onPhoneFor !== sale.tappedAt &&
      (late ||
        state.phase === "creating" ||
        state.phase === "open" ||
        state.phase === "expired" ||
        state.phase === "failed"),
    answered,
    ended: late || state.phase === "expired",
    shown: focused
  });
  // The sale's bank card payment (src/features/tap-to-pay/), apart from its bitcoin payments:
  // offered while nothing reached it in bitcoin; a card reading is stopped once a bitcoin payment
  // is seen before the card is presented.
  const bankCard = useBankCardPayment({
    profile,
    sale,
    // Paid on Stripe's page by its link: no other payment either.
    bitcoinPaid: (paidNow ?? paidHeld) || linkCard?.phase === "paid",
    bitcoinSeen: (state.phase === "checking" && state.paymentSeen) || linkCard?.phase === "paid"
  });
  if (bankCard.state.phase === "paid" && onPhoneFor !== sale.tappedAt) setOnPhoneFor(sale.tappedAt);
  const paidByCard = bankCard.state.phase === "paid" || linkCard?.phase === "paid";
  // A receipt being shared from the paid sale: the system's sheet stays over it, so the screen
  // no longer returns to the point of sale by itself.
  const [receiptSharedFor, setReceiptSharedFor] = useState<number | null>(null);
  const receiptShared = receiptSharedFor === sale.tappedAt;
  // Its receipt is printing, or did not print: the screen stays.
  const [printHeldFor, setPrintHeldFor] = useState<number | null>(null);
  const printHeld = printHeldFor === sale.tappedAt;
  // Paid by card: the sale is over as if paid in bitcoin (its keypad or basket emptied).
  const paid = (paidNow ?? paidHeld) || paidByCard;
  const counted = useRef(false);
  useEffect(() => {
    if (paid === counted.current) return;
    counted.current = paid;
    // A basket's sale leaves the keypad's amount as it was: not part of it.
    if (sale.basket === null) setMinor(paid ? 0 : sale.minor);
    else setBasket(paid ? [] : sale.basket);
    setNote(paid ? "" : sale.note);
  }, [paid, sale.minor, sale.basket, sale.note, setMinor, setBasket, setNote]);
  useEffect(
    () => () => {
      if (counted.current) setSale(null);
    },
    [setSale]
  );

  // The owner's acceptance of the sale, looked for while it shows "Underpaid" (useSaleAcceptance):
  // on the sale's relays, signed by the owner's key of the sale (its business's link owner key).
  const acceptance = useSaleAcceptance(
    business ? { saleKey: sale.key, owner: business.owner, relays: sale.relays } : null,
    state.phase === "underpaid" || state.phase === "underpaidEnded"
  );
  const accepted =
    acceptance !== null &&
    (state.phase === "underpaid" || state.phase === "underpaidEnded") &&
    state.received >= acceptance.received;
  // What its sale still waits for: the navigation's dot on "Charge", seen from another
  // destination (an invoice left open there shows again as it was); nothing once accepted.
  // A sale refused (suspended) waits for nothing.
  const wait = accepted || refused === true || paidByCard ? null : invoiceWaitOf(state.phase);
  useEffect(() => {
    setInvoiceWait(wait);
  }, [wait, setInvoiceWait]);
  useEffect(() => () => setInvoiceWait(null), [setInvoiceWait]);

  const amount = formatFiat(sale.minor, shownDigits, languageTag);
  const satsLine = satsShown ? formatSatsGrouped(sats) : undefined;
  const satsLabel = satsShown
    ? t("pos.satsLabel", { sats: formatInteger(sats, languageTag) })
    : undefined;
  // The price the sale was paid at, for its receipt: its settlement's, else the one shown when it
  // is the one that made the sats paid.
  const saleRate =
    settlement?.point?.rate ??
    (rate.rate !== undefined && fiatToSats(sale.minor, digits, rate.rate) === sats
      ? rate.rate
      : null);
  const printButton = (receipt: Receipt, page: ReceiptPage) => (
    <PrintReceiptButton
      key={sale.tappedAt}
      receipt={receipt}
      page={page}
      label={t("receipts.print")}
      rise
      paidSale={{ tappedAt: sale.tappedAt, focused }}
      onHold={(held) => setPrintHeldFor(held ? sale.tappedAt : null)}
    />
  );
  // To the keypad, past the scan and the basket the sale may have been charged from.
  const backToKeypad = () =>
    router.canGoBack() ? router.dismissTo("/pos") : router.replace("/pos");
  // "Back": back to the screen the sale was charged from, the keypad, the scan or the basket,
  // as it was left (an article forgotten is scanned, the sale charged again).
  // A sale paid, even in part, is over (its basket emptied above): the next
  // one starts at the keypad; its invoice shows in "Wallet" or "My activity".
  const leave = () =>
    paid ? backToKeypad() : router.canGoBack() ? router.back() : router.replace("/pos");

  const afterPayment = () => {
    reset();
    // Left for another destination (desktop side bar) meanwhile: the merchant stays there; without
    // a sale, this screen gives way to the keypad when the point of sale is shown again.
    if (navigation.isFocused()) backToKeypad();
  };

  /** A new sale of the same fiat amount, from now, at the point of the hour. */
  const recreate = () => {
    const current = rate.current();
    if (current === undefined) {
      setRateMissing(true);
      return;
    }
    setRateMissing(false);
    setSale({
      ...sale,
      sats: fiatToSats(sale.minor, digits, current),
      tappedAt: Date.now(),
      key: secureRandomBytes(32),
      relays: currentRelays()
    });
    setAttempt((a) => a + 1);
  };

  useSaleRecord({
    // What the payments reached: a disputed payment is shown, the records stay as they were.
    state: reached,
    sale,
    profile,
    startsAt: startedAt,
    endsAt: startedAt + INVOICE_EXPIRY_SECONDS,
    tolerance,
    declared: registry !== undefined && registry !== null,
    taker: registry?.taker ?? null,
    lightningProofs
  });

  // The header keeps the point of sale's own lines: the sale's note shows under its amount
  // (SaleNote).
  const subtitle = t("pos.subtitle");
  const back: HeaderAction = {
    icon: "arrow-left",
    label: t("common.back"),
    onPress: leave,
    testID: "charge-back"
  };
  const share: HeaderAction = {
    icon: "share-nodes",
    label: t("pos.share"),
    onPress: paymentLink.share,
    testID: "share"
  };
  // The business's full logo, shown to the customer on the code's screen only: in the phone's
  // header, between "Back" and "Share"; on a computer, at the top of the amount's column.
  const businessLogo = (box: { width: number; height: number }, align?: "left") =>
    logos.logo ? (
      <BusinessLogo
        logo={logos.logo}
        logoOnDark={logos.logoOnDark}
        channel="account"
        name={profile.businessName}
        width={box.width}
        height={box.height}
        align={align}
        testID="pos-business-logo"
      />
    ) : undefined;
  const headerLogo = desktop ? undefined : businessLogo(LOGO_BOX.mobile);
  const waitingScreen = (waiting: WaitingState, waitingSats: bigint) => (
    <Waiting
      state={waiting}
      now={now}
      endsAt={startedAt + INVOICE_EXPIRY_SECONDS}
      kept={keptCode}
      codeKind={codeKind}
      onCodeKind={(kind) => setChosen({ sale: sale.tappedAt, kind })}
      desktop={desktop}
      amount={amount}
      currency={currency}
      satsLine={satsShown ? formatSatsGrouped(waitingSats) : undefined}
      satsLabel={
        satsShown
          ? t("pos.satsLabel", { sats: formatInteger(waitingSats, languageTag) })
          : undefined
      }
      note={sale.note}
      member={isMemberProfile(profile)}
      explorer={explorerName(chainNode)}
      plateRef={arrival.plateRef}
      leaving={arrival.waiting}
      logo={desktop ? businessLogo(LOGO_BOX.desktop, "left") : undefined}
      bankCard={bankCard}
      cardChecking={linkCard?.phase === "checking" && !late}
      owner={!isMemberProfile(profile)}
      receipt={(paidCard) =>
        shareBankCardReceipt(
          bankCardReceiptText({
            t,
            languageTag,
            businessName: profile.businessName,
            amount: `${amount} ${currency}`,
            at: new Date(),
            paid: paidCard,
            receipt: bankCard.state.phase === "declined" ? bankCard.state.receipt : null,
            reference: null
          })
        )
      }
      languageTag={languageTag}
    />
  );

  // Paid by card, on this phone or on Stripe's page by its link (which tells no card).
  const cardPaid =
    bankCard.state.phase === "paid"
      ? bankCard.state
      : linkCard?.phase === "paid"
        ? {
            payment: null,
            paidAt: linkCard.paidAt,
            test: paymentLink.pending?.payload.card?.test === true
          }
        : null;
  if (cardPaid) {
    const { payment, paidAt } = cardPaid;
    const simulated = cardPaid.test && !testBankCardSalesRecorded();
    const reference = payment?.paymentIntentId || paymentLink.pending?.payload.card?.id || null;
    const card = [
      brandName(payment?.brand ?? null),
      payment?.last4 ? `•••• ${payment.last4}` : null
    ]
      .filter(Boolean)
      .join(" ");
    const time = formatDate(paidAt, languageTag, { timeStyle: "medium" });
    return (
      <ChargeFrame subtitle={subtitle}>
        <Outcome
          desktop={desktop}
          state="settled"
          icon="check"
          pill={t("bankCard.pos.paidPill")}
          pillOnDesktop
          amount={amount}
          currency={currency}
          note={sale.note}
          detail={
            <View style={styles.paidLine} testID="bank-card-paid-line">
              <Icon name="credit-card" size={13} color={palette.orange} />
              <Text style={styles.paidText}>
                {card === "" ? time : t("bankCard.pos.paidLine", { card, time })}
              </Text>
            </View>
          }
          notice={simulated ? t("bankCard.pos.testPaid") : undefined}
          footer={
            <>
              <Button
                variant="text"
                size="md"
                icon="share-nodes"
                onPress={() => {
                  setReceiptSharedFor(sale.tappedAt);
                  shareBankCardReceipt(
                    bankCardReceiptText({
                      t,
                      languageTag,
                      businessName: profile.businessName,
                      amount: `${amount} ${currency}`,
                      at: paidAt,
                      paid: true,
                      receipt: payment?.receipt ?? null,
                      reference
                    })
                  );
                }}
                testID="bank-card-receipt"
              >
                {t("bankCard.pos.receipt")}
              </Button>
              {printButton(
                cardReceipt(sale, profile, {
                  paidAt,
                  receipt: payment?.receipt ?? null,
                  reference
                }),
                // A payment only simulated is never told paid.
                async () => (simulated ? null : paymentLink.receiptPage(paidAt))
              )}
              <AutoReturnButton
                onReturn={afterPayment}
                label={t("pos.backToPos")}
                stopped={receiptShared || printHeld}
              />
            </>
          }
        />
      </ChargeFrame>
    );
  }

  // Its payer came back from Stripe's page: only the owner's account can check the payment here, or
  // Stripe has not answered yet once the sale is over.
  if (
    linkCard?.phase === "validating" ||
    (linkCard?.phase === "checking" && state.phase === "expired")
  ) {
    const validating = linkCard.phase === "validating";
    const newSale = (
      <Button
        key="new"
        variant={validating && shellUnlock ? "text" : "primary"}
        onPress={afterPayment}
        testID="card-new-sale"
      >
        {t("bankCard.links.newSale")}
      </Button>
    );
    const unlock =
      validating && shellUnlock ? (
        <Button
          key="unlock"
          icon="lock-open"
          onPress={() => void shellUnlock.unlock(null)}
          loading={shellUnlock.unlocking || shellUnlock.preparing}
          testID="card-unlock"
        >
          {t("bankCard.links.unlockToValidate")}
        </Button>
      ) : null;
    return (
      <ChargeFrame subtitle={subtitle} leading={back}>
        <Outcome
          desktop={desktop}
          state="unconfirmed"
          icon="hourglass-half"
          title={t(validating ? "bankCard.links.validating" : "bankCard.links.checking")}
          amount={amount}
          currency={currency}
          note={sale.note}
          notice={
            validating
              ? t(
                  shellUnlock
                    ? "bankCard.links.validatingLocked"
                    : "bankCard.links.validatingMember"
                )
              : undefined
          }
          footer={desktop ? [unlock, newSale] : [newSale, unlock]}
        />
      </ChargeFrame>
    );
  }

  if (refused === true) {
    return (
      <ChargeFrame
        subtitle={subtitle}
        leading={{ icon: "arrow-left", label: t("common.back"), onPress: leave }}
      >
        <Outcome
          desktop={desktop}
          state="canceled"
          icon="circle-exclamation"
          amount={amount}
          currency={currency}
          note={sale.note}
          notice={t(isMemberProfile(profile) ? "pos.suspended.member" : "pos.suspended.owner")}
          actions={[{ label: t("pos.backToPos"), onPress: backToKeypad, primary: true }]}
        />
      </ChargeFrame>
    );
  }

  // Paid short, and the owner accepted what it received: paid, at
  // that, while it still reaches what the sale had received when accepted.
  if (accepted && (state.phase === "underpaid" || state.phase === "underpaidEnded")) {
    // In sats, what was received itself; in fiat, its share of the amount (splitFiat).
    const receivedMinor = bitcoin
      ? Number(state.received)
      : splitFiat(sale.minor, acceptance.due, state.received).receivedMinor;
    return (
      <ChargeFrame
        subtitle={subtitle}
        leading={{ icon: "arrow-left", label: t("common.back"), onPress: backToKeypad }}
      >
        <Outcome
          desktop={desktop}
          state="settled"
          icon="check"
          pill={t("pos.paid.pill")}
          pillOnDesktop
          amount={formatFiat(receivedMinor, shownDigits, languageTag)}
          currency={currency}
          note={sale.note}
          satsLine={satsShown ? formatSatsGrouped(state.received) : undefined}
          satsLabel={
            satsShown
              ? t("pos.satsLabel", { sats: formatInteger(state.received, languageTag) })
              : undefined
          }
          notice={t("pos.accepted.notice")}
          footer={
            <>
              {printButton(
                bitcoinReceipt({ ...sale, minor: receivedMinor }, profile, {
                  paidAt: new Date(acceptance.at * 1000),
                  received: state.received,
                  rate: settlement?.point?.rate ?? null,
                  ...underpaidPayment(state)
                }),
                () => paymentLink.receiptPage(null)
              )}
              {/* Paid: the sale ends, as after a payment (its basket emptied). */}
              <Button onPress={afterPayment}>{t("pos.backToPos")}</Button>
            </>
          }
        />
      </ChargeFrame>
    );
  }

  switch (state.phase) {
    case "creating":
    case "open":
    case "checking":
      return (
        <ChargeFrame
          waiting
          subtitle={subtitle}
          title={headerLogo}
          leading={back}
          trailing={state.phase === "open" ? share : undefined}
          // Desktop: the header has no actions, "Share" is a button on its right.
          desktopAside={
            state.phase === "open" ? (
              <Button
                variant="secondary"
                icon="share-nodes"
                fullWidth={false}
                onPress={paymentLink.share}
                accessibilityHint={t("pos.shareLink.hint")}
                testID="share"
              >
                {t("pos.shareLink.button")}
              </Button>
            ) : undefined
          }
        >
          {desktop ? (
            waitingScreen(state, sats)
          ) : (
            <ArrivalStage
              stage={arrival.stage}
              stageRef={arrival.stageRef}
              waiting={waitingScreen(state, sats)}
            />
          )}
        </ChargeFrame>
      );
    case "paid": {
      const outcome = (
        <Outcome
          desktop={desktop}
          state="settled"
          icon="check"
          pill={t("pos.paid.pill")}
          amount={amount}
          currency={currency}
          note={sale.note}
          satsLine={satsLine}
          satsLabel={satsLabel}
          detail={
            <PaidLine method={state.method} paidAt={state.paidAt} languageTag={languageTag} />
          }
          footer={
            <>
              {printButton(
                bitcoinReceipt(sale, profile, {
                  paidAt: state.paidAt,
                  received: state.received,
                  rate: saleRate,
                  method: state.method,
                  reference:
                    state.invoice?.decoded.paymentHash ?? state.transactions[0]?.txid ?? null
                }),
                () => paymentLink.receiptPage(null)
              )}
              <AutoReturnButton
                onReturn={afterPayment}
                label={t("pos.backToPos")}
                stopped={printHeld}
              />
            </>
          }
          arrival={arrival.active ? arrival.outcome : undefined}
        />
      );
      // Arriving (mobile): the waiting screen leaves over it, with its header's actions.
      const leaving = arrival.active ? shown : null;
      return (
        <ChargeFrame
          subtitle={subtitle}
          // The logo leaves with the waiting screen's actions: the paid screen has none.
          title={
            leaving && headerLogo ? (
              <Animated.View style={arrival.header}>{headerLogo}</Animated.View>
            ) : undefined
          }
          leading={leaving ? back : undefined}
          trailing={leaving?.state.phase === "open" ? share : undefined}
          leavingActions={leaving ? arrival.header : undefined}
        >
          {desktop ? (
            outcome
          ) : (
            <ArrivalStage
              stage={arrival.stage}
              stageRef={arrival.stageRef}
              outcome={outcome}
              waiting={leaving ? waitingScreen(leaving.state, leaving.sats) : null}
              check={<Icon name="check" size={DISC.mobile.icon} color={colors.state.settled.fg} />}
            />
          )}
        </ChargeFrame>
      );
    }
    case "unconfirmed":
      return (
        <ChargeFrame subtitle={subtitle}>
          <Outcome
            desktop={desktop}
            state="unconfirmed"
            icon="hourglass-half"
            pill={t("pos.unconfirmed.pill")}
            // Desktop too: its mined chain shows the wait.
            pillOnDesktop
            amount={amount}
            currency={currency}
            note={sale.note}
            satsLine={satsLine}
            satsLabel={satsLabel}
            detail={
              <PaidLine method={state.method} paidAt={state.detectedAt} languageTag={languageTag} />
            }
            notice={t("pos.unconfirmed.notice")}
            // Without a ring: the screen waits for the confirmations.
            footer={
              <Button onPress={afterPayment} testID="back-to-pos">
                {t("pos.backToPos")}
              </Button>
            }
          />
        </ChargeFrame>
      );
    case "underpaid":
      return (
        <ChargeFrame
          subtitle={subtitle}
          leading={back}
          trailing={share}
          desktopAside={
            <Button
              variant="secondary"
              icon="share-nodes"
              fullWidth={false}
              onPress={paymentLink.share}
              accessibilityHint={t("pos.shareLink.hint")}
              testID="share"
            >
              {t("pos.shareLink.button")}
            </Button>
          }
        >
          <Underpaid
            state={state}
            now={now}
            endsAt={startedAt + INVOICE_EXPIRY_SECONDS}
            desktop={desktop}
            fiat={bitcoin ? null : saleFiat}
            sats={dueNow}
            languageTag={languageTag}
            amount={amount}
            currency={currency}
            note={sale.note}
            chainNode={chainNode}
          />
        </ChargeFrame>
      );
    case "expired":
      return (
        <ChargeFrame
          subtitle={subtitle}
          leading={{ icon: "arrow-left", label: t("common.back"), onPress: leave }}
        >
          <Outcome
            desktop={desktop}
            state="expired"
            icon="hourglass-end"
            pill={t("pos.expired.pill")}
            amount={amount}
            currency={currency}
            note={sale.note}
            notice={t("pos.expired.notice")}
            error={rateMissing ? t("pos.rateUnavailable") : null}
            actions={[
              { label: t("pos.expired.recreate"), onPress: recreate, primary: true },
              { label: t("pos.backToPos"), onPress: backToKeypad }
            ]}
          />
        </ChargeFrame>
      );
    case "underpaidEnded":
      return (
        <ChargeFrame
          subtitle={subtitle}
          leading={{ icon: "arrow-left", label: t("common.back"), onPress: leave }}
        >
          <Outcome
            desktop={desktop}
            state="underpaid"
            icon="circle-half-stroke"
            pill={t("pos.underpaidEnded.pill")}
            pillOnDesktop
            amount={amount}
            currency={currency}
            note={sale.note}
            satsLine={satsLine}
            satsLabel={satsLabel}
            detail={
              <View style={[styles.endedCards, desktop && styles.endedCardsDesktop]}>
                <UnderpaidChain
                  received={state.received}
                  rest={state.due - state.received}
                  sats={state.due}
                  fiat={bitcoin ? null : saleFiat}
                  languageTag={languageTag}
                  ended
                  node={chainNode}
                />
                <ReceivedTransactions
                  transactions={state.transactions}
                  lightning={state.lightning}
                  languageTag={languageTag}
                  node={chainNode}
                />
              </View>
            }
            notice={t("pos.underpaidEnded.notice", {
              missing: formatInteger(state.due - state.received, languageTag)
            })}
            // A new request of the whole amount would charge too much.
            actions={[{ label: t("pos.backToPos"), onPress: backToKeypad, primary: true }]}
          />
        </ChargeFrame>
      );
    case "disputed":
      // Another sale declared the payment too (SaleState "disputed"): received, never "Waiting for
      // the payment" nor a new code.
      return (
        <ChargeFrame
          subtitle={subtitle}
          leading={{ icon: "arrow-left", label: t("common.back"), onPress: leave }}
        >
          <Outcome
            desktop={desktop}
            state="underpaid"
            icon="triangle-exclamation"
            pill={t("pos.disputed.pill")}
            pillOnDesktop
            amount={amount}
            currency={currency}
            note={sale.note}
            notice={t(
              isMemberProfile(profile) ? "pos.disputed.noticeMember" : "pos.disputed.notice"
            )}
            actions={[{ label: t("pos.backToPos"), onPress: backToKeypad, primary: true }]}
          />
        </ChargeFrame>
      );
    case "failed":
      return (
        <ChargeFrame
          subtitle={subtitle}
          leading={{ icon: "arrow-left", label: t("common.back"), onPress: leave }}
        >
          <Outcome
            desktop={desktop}
            state="canceled"
            icon="circle-exclamation"
            amount={amount}
            currency={currency}
            note={sale.note}
            notice={failureNotice(
              state,
              isMemberProfile(profile),
              explorerName(chainNode),
              t,
              languageTag
            )}
            error={rateMissing ? t("pos.rateUnavailable") : null}
            actions={
              // Out of the bounds, another try asks the same: unless an address may come then.
              state.failure === "limits" && (state.onchain ?? "none") === "none"
                ? [{ label: t("pos.backToPos"), onPress: backToKeypad, primary: true }]
                : [
                    { label: t("pos.failed.retry"), onPress: recreate, primary: true },
                    { label: t("pos.backToPos"), onPress: backToKeypad }
                  ]
            }
          />
        </ChargeFrame>
      );
  }
}

/**
 * Why the sale could not be charged. Above the most the Lightning address accepts, the sale is paid
 * on-chain only: failed so, it says why no address could be shown,
 * as OnchainWarning does.
 */
function failureNotice(
  state: Extract<ChargeState, { phase: "failed" }>,
  member: boolean,
  /** The explorer the device reads the chain on, as named (explorerName). */
  explorer: string,
  t: TFunction,
  languageTag: string
): string {
  if (state.failure === "relays") {
    // An employee does not change the relays: the account owner does.
    return t(member ? "pos.failed.relaysMember" : "pos.failed.relays");
  }
  if (state.failure !== "limits" || !state.limits) {
    return t(state.failure === "network" ? "pos.failed.network" : "pos.failed.invalid");
  }
  const min = formatInteger(state.limits.min, languageTag);
  const max = formatInteger(state.limits.max, languageTag);
  switch (state.onchain) {
    case undefined:
      return t("pos.failed.limits", { min, max });
    case "none":
      return t("pos.failed.onchainOnly.none", { max });
    case "explorer":
      return t("pos.failed.onchainOnly.explorer", { max, explorer });
    case "empty":
      return t(member ? "pos.failed.onchainOnly.lot" : "pos.failed.onchainOnly.pool", { max });
    case "error":
      return t("pos.failed.onchainOnly.error", { max });
  }
}

/**
 * The QR of an underpaid sale: the rest over Lightning when the service made an invoice of it, and
 * on-chain from `MIN_ONCHAIN_SATS`. Null while there is
 * nothing to show (a small rest whose invoice is being asked).
 */
function restUri(underpaid: Extract<ChargeState, { phase: "underpaid" }>): string | null {
  // The next hour's point is not known yet: nothing to ask.
  if (underpaid.rest === null) return null;
  if (underpaid.address !== null && acceptsOnchain(underpaid.rest)) {
    return paymentUri({
      address: underpaid.address,
      sats: underpaid.rest,
      invoice: underpaid.topUp?.pr
    });
  }
  return underpaid.topUp ? `lightning:${underpaid.topUp.pr}` : null;
}

/**
 * What "Share" shares: the screen's request, while it shows one. `endsAt` is the sale's own
 * end. The link carries the sale, not the invoice shown: the payer's page asks its own
 * (useSharedInvoice.ts).
 */
function offerOf(state: ChargeState, endsAt: number, kind: CodeKind): PaymentOffer | null {
  switch (state.phase) {
    case "open":
      return { address: state.address, endsAt, uri: codeUri(state, kind) };
    case "underpaid":
      return { address: state.address, endsAt, uri: restUri(state) };
    default:
      return null;
  }
}

/**
 * The waiting screen: the amount, the code, which code (CodeKindSwitch), the contactless ways, and
 * what is awaited (without a cancel button). On a phone, the time left runs around the code
 * (CodeRing), and all of it fits without scrolling (waitingLayout); on a computer, it is a bar in
 * the amount's column. "Share", in the header, sends the payer a payment link; what became of it
 * shows as a notification (usePaymentLink). While the invoice is being created, the plate shows a
 * spinner instead of a code. Once the sale ended with nothing received (`checking` without
 * `paymentSeen`), the plate says the request expired, and the time counts down the 2 minutes its
 * invoices are still checked for a payment reported late (`lateUntil`, `lateCheckTime`), then gives
 * way while the sale is still checked (the address or the declarations not read, the LNURL server
 * failing). A payment seen but not counted yet, before the sale's end (`checking` with
 * `paymentSeen`: the registry read, when a transaction was sent…), keeps the code shown last,
 * blurred under the spinner (on mobile, after VEIL_DELAY_MS sharp: useCodeVeil), and the time
 * goes on: the sale goes on if the payment does not count (a BoltCard's payment checked must not
 * empty the plate nor set the time to 00:00). On mobile, its rows are grouped so that the code and
 * the rest leave apart (`leaving`, PaidArrival.tsx). A sale that should offer Bitcoin and shows no
 * address says why under its network (OnchainWarning). A card that did not pay says why over the
 * code for a few seconds (CardRefusalVeil); a payment seen blurs the code its own way, and
 * prevails. Android 15 and later: a button offers the invoice to the payer's phone instead of
 * reading cards (PhoneTap.tsx). Android's bank card button shows once Stripe is linked, but on a
 * phone Stripe refuses for good (device-refusal.ts). The business's verified domain, when proven,
 * shows with the amount (PosDomain): on a phone, under it, in one row with the sale's note. An NFC
 * reader that did not start (the web) says why under the code until "BoltCard" is pressed again
 * (NfcStartNotice), the rows closer meanwhile.
 */
function Waiting({
  state,
  now,
  endsAt,
  kept,
  codeKind,
  onCodeKind,
  desktop,
  amount,
  currency,
  satsLine,
  satsLabel,
  note,
  member,
  explorer,
  plateRef,
  leaving,
  logo,
  bankCard,
  cardChecking,
  owner,
  receipt,
  languageTag
}: {
  state: WaitingState;
  now: number;
  /** Unix seconds: the end of the sale, whatever invoice of the hour is shown. */
  endsAt: number;
  /** The code shown last for the sale (the open invoice's while it shows), null before any. */
  kept: ShownCode | null;
  codeKind: CodeKind;
  onCodeKind: (kind: CodeKind) => void;
  desktop: boolean;
  amount: string;
  currency: string;
  /** The sats under the amount; none for an amount in sats or BTC. */
  satsLine?: string;
  satsLabel?: string;
  /** The sale's note, under its amount (SaleNote); "" without one. */
  note: string;
  /** An employee's device: its addresses come from the lot the owner gives it. */
  member: boolean;
  /** The explorer the device reads the chain on, as named (explorerName). */
  explorer: string;
  /** The code's plate (mobile), whose place the paid screen's arrival starts from. */
  plateRef?: Ref<ViewInstance>;
  /** Mobile: the screen leaving while the paid screen arrives (`active`), at rest otherwise. */
  leaving?: WaitingLeave;
  /** Desktop: the business's full logo, at the top of the amount's column; none without one. */
  logo?: ReactNode;
  /** The sale's bank card payment (useBankCardPayment). */
  bankCard: {
    offer: BankCardOffer;
    state: BankCardState;
    device: BankCardDevice;
    start: () => void;
    dismiss: () => void;
    leftSale: string | null;
    forget: (saleKey: string) => Promise<void>;
  };
  /** The payer came back from Stripe's page (its link's bank card), which does not answer yet. */
  cardChecking: boolean;
  /** The owner's device (an employee's asks the owner what only the owner can do). */
  owner: boolean;
  /** Shares the receipt of a declined card payment. */
  receipt: (paid: boolean) => void;
  /** The device's locale, for the figures shown. */
  languageTag: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const domain = useSaleDomain();
  const open = state.phase === "open" ? state : null;
  const checking = state.phase === "checking";
  // A payment seen whose check lasts (`settling`): the plate says it was received, without a code.
  const settling = state.phase === "checking" && state.settling;
  const verifying = state.phase === "checking" && state.paymentSeen && now < endsAt && !settling;
  // Ended with nothing received: the plate says so, and the countdown counts down the checks of a
  // payment reported late.
  const late = state.phase === "checking" && !state.paymentSeen ? state : null;
  const updating = state.phase === "creating" && state.waitingForRate;
  const end = open ? open.endsAt : endsAt;
  const secondsLeft =
    checking && !verifying ? 0 : Math.max(0, Math.min(INVOICE_EXPIRY_SECONDS, end - now));
  const shownCode = open !== null || verifying ? kept : null;
  const value = shownCode?.uri ?? null;
  const veiled = useCodeVeil(verifying, value !== null, desktop, leaving?.active ?? false);
  // The last card's refusal, for the invoice it was tapped for: another invoice shows none.
  const [refused, setRefused] = useState<{ pr: string; refusal: CardRefusal; at: number } | null>(
    null
  );
  const pr = open?.invoice?.pr ?? null;
  const refusal = refused !== null && refused.pr === pr ? refused : null;
  // Why the NFC reader did not start, for the invoice it was asked for; null until it first fails,
  // then without a `failure` once asked again.
  const [nfcStart, setNfcStart] = useState<{ pr: string; failure: NfcStartFailure | null } | null>(
    null
  );
  const nfcFailure = nfcStart !== null && nfcStart.pr === pr ? nfcStart.failure : null;
  const [noticeHeight, setNoticeHeight] = useState(0);
  // A card being read or its payment confirmed: the code blurred under the spinner, the payment
  // methods' buttons gone meanwhile.
  const cardBusy = bankCard.state.phase === "reading" || bankCard.state.phase === "processing";
  const reader = useReaderState();
  const ios = bankCard.device === "iphone";
  const android = bankCard.device === "android";
  // Android: Stripe refuses this phone for good (remembered as soon as its reader tells it), or
  // that is not read yet: no bank card button nor detection, until a reader is ready.
  const rememberedRefusal = useRememberedRefusal();
  const deviceRefused = android && reader.status !== "ready" && rememberedRefusal !== null;
  const { offer } = bankCard;
  const unresolved = bankCard.state.phase === "unresolved" ? bankCard.state : null;
  const tapToPayBrands = ios && offer.kind === "offered" ? offer.brands : null;
  const frame = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // On a phone, the domain and the note's row, under the amount.
  const saleRow = domain !== null || note !== "";
  const { density, code: phoneCode } = waitingLayout({
    width: frame.width,
    height: frame.height - insets.top - insets.bottom,
    column: POS_COLUMN_WIDTH,
    buttons: Platform.OS === "android" ? "round" : "pair",
    saleRow,
    extra:
      (tapToPayBrands?.includes("cb") ? TAP_TO_PAY_BRANDS : 0) +
      (nfcFailure !== null ? Math.max(0, noticeHeight - CONTACTLESS_LINE) : 0)
  });
  const compact = density === "compact" && !desktop;
  const entryTarget = useEntryTarget(density);
  const size = desktop ? QR_DESKTOP : phoneCode;
  const plate = size + qr.quietZone * 2;
  const scrollRef = useRef<ScrollViewInstance>(null);
  const amountRef = useRef<ViewInstance>(null);
  const saleRef = useRef<ViewInstance>(null);
  const codeRef = useRef<ViewInstance>(null);
  const waysRef = useRef<ViewInstance>(null);
  const buttonsRef = useRef<ViewInstance>(null);
  useNoticeMotion(
    {
      scroll: scrollRef,
      amount: amountRef,
      sale: saleRef,
      code: codeRef,
      ways: waysRef,
      buttons: buttonsRef
    },
    nfcStart && { shown: nfcFailure !== null, height: noticeHeight }
  );
  // An employee's iPhone whose Tap to Pay is not turned on yet (Apple's terms, accepted on the
  // owner's iPhone): told over the screen as it shows, the code and the BoltCard still usable.
  const appleTerms =
    ios &&
    !owner &&
    offer.kind !== "none" &&
    reader.status === "failed" &&
    reader.reason === "appleTerms";
  const notifications = useOptionalNotifications();
  useEffect(() => {
    if (!appleTerms || !notifications) return;
    notifications.notify({
      key: "bank-card-apple-terms",
      tone: "warning",
      title: t("bankCard.pos.appleTermsTitle"),
      body: t("bankCard.failure.appleTerms.member")
    });
    // Told once each time it becomes true.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appleTerms]);
  // A bank card's refusal or failure, over the code until "Show the code" (its own key: shown
  // anew for each).
  const bankRefusal = bankCardRefusalOf(bankCard.state, owner, t);
  const bankRefusalAt =
    bankCard.state.phase === "declined" ||
    bankCard.state.phase === "failed" ||
    bankCard.state.phase === "blocked"
      ? bankCard.state.at
      : null;
  // Leaving (the sale paid): the line stays as it was, but no card pays the invoice any more.
  // A card pays an invoice: none above the most the Lightning address accepts.
  const cardInvoice = open?.invoice ?? null;
  /**
   * A bank card presented to a sale it cannot pay (Android's detection, iPhone's button), at `at`
   * (ms). iPhone without a link: Tap to Pay is not turned on yet, said once the link is known to
   * be absent (nothing while it is read): to ask the owner, or, the owner's passkey refused (below),
   * where to turn it on.
   */
  const refuseBankCard = (at: number) => {
    if (cardInvoice === null) return;
    const refusal: CardRefusal | null =
      offer.kind === "refused"
        ? notOfferedRefusal(offer.reason, offer.currency, t)
        : offer.kind === "notEnabled" && offer.known
          ? {
              title: t("bankCard.pos.notEnabledTitle"),
              message: t(
                owner ? "bankCard.pos.notEnabled.owner" : "bankCard.pos.notEnabled.member"
              ),
              next: t("bankCard.pos.notEnabled.next")
            }
          : null;
    if (refusal !== null) setRefused({ pr: cardInvoice.pr, refusal, at });
  };
  // A BoltCard asking its service to pay the invoice: no bank card payment starts meanwhile (the
  // sale is charged once).
  const [boltCardPaying, setBoltCardPaying] = useState(false);
  // The owner's iPhone without a link: "Bank card" of the settings opens over the sale.
  const setUpBankCard = useBankCardSetup(() => refuseBankCard(Date.now()));
  // The invoice offered to the payer's phone held to this one, once asked: only while it may be paid
  // on this screen, never once the sale is paid, ended or left (another screen over this one).
  const focused = useIsFocused();
  const phoneTap = usePhoneTap(
    cardInvoice && !cardBusy && !leaving?.active && focused ? `lightning:${cardInvoice.pr}` : null,
    () => {
      if (cardInvoice === null) return;
      const refusal = { title: t("pos.phoneTap.failedTitle"), message: t("pos.phoneTap.failed") };
      setRefused({ pr: cardInvoice.pr, refusal, at: Date.now() });
    }
  );
  const pressBankCard = async (at: number) => {
    if (boltCardPaying) return;
    // Stripe's reader needs this phone's reading back first.
    if (phoneTap.step !== null && !(await phoneTap.leave())) return;
    if (unresolved) {
      const refusal = {
        title: t("bankCard.pos.blockedTitle"),
        message: t("bankCard.pos.unresolved")
      };
      if (cardInvoice !== null) setRefused({ pr: cardInvoice.pr, refusal, at });
      return;
    }
    if (offer.kind === "offered") bankCard.start();
    else if (owner && offer.kind === "notEnabled" && offer.known) setUpBankCard();
    else refuseBankCard(at);
  };
  // "Checked in Stripe": the card payment left without Stripe's answer is forgotten once confirmed
  // (useBankCardPayment's `forget`). Its sale is taken when the merchant is asked: the blocked
  // veil goes by itself (CardRefusalVeil) while the dialog is open.
  const [forgetting, setForgetting] = useState<{ sale: string; working: boolean } | null>(null);
  const askForget = () => {
    if (bankCard.leftSale !== null) setForgetting({ sale: bankCard.leftSale, working: false });
  };
  const forgetLeft = () => {
    if (forgetting === null || forgetting.working) return;
    setForgetting({ ...forgetting, working: true });
    void bankCard.forget(forgetting.sale).finally(() => setForgetting(null));
  };
  const forgetDialog = (
    <ConfirmDialog
      visible={forgetting !== null}
      title={t("bankCard.pos.forgetTitle")}
      body={t("bankCard.pos.forgetBody")}
      confirmLabel={t("bankCard.pos.forgetConfirm")}
      cancelLabel={t("common.cancel")}
      onConfirm={forgetLeft}
      working={forgetting?.working ?? false}
      onCancel={() => setForgetting(null)}
      testID="bank-card-forget-dialog"
      confirmTestID="bank-card-forget-confirm"
    />
  );

  const codePlate = (
    <>
      <CodePlate
        value={value}
        size={size}
        mark={shownCode?.mark}
        blurred={veiled || cardBusy || cardChecking}
        ended={
          late ? (
            <EndedRequest desktop={desktop} plate={plate} />
          ) : settling ? (
            <SettlingPayment desktop={desktop} plate={plate} />
          ) : undefined
        }
        notice={
          bankRefusal && bankRefusalAt !== null ? (
            <CardRefusalVeil
              key={`bank-${bankRefusalAt}`}
              refusal={bankRefusal}
              plate={plate}
              onDone={bankCard.dismiss}
              // A declined card's receipt (Apple's requirement: accepted or declined); a payment
              // left unanswered that stops this one, forgotten once checked in Stripe.
              action={
                bankCard.state.phase === "declined"
                  ? {
                      label: t("bankCard.pos.receipt"),
                      icon: "share-nodes",
                      onPress: () => receipt(false),
                      testID: "bank-card-declined-receipt"
                    }
                  : bankCard.state.phase === "blocked"
                    ? {
                        label: t("bankCard.pos.checked"),
                        icon: "circle-check",
                        onPress: askForget,
                        testID: "bank-card-blocked-checked"
                      }
                    : undefined
              }
            />
          ) : refusal ? (
            <CardRefusalVeil
              key={refusal.at}
              refusal={refusal.refusal}
              plate={plate}
              onDone={() => setRefused(null)}
            />
          ) : undefined
        }
        plateRef={plateRef}
      />
      {forgetDialog}
    </>
  );
  // Its place kept while the code comes; nothing to choose once no code is awaited.
  const codeChoice =
    late || settling ? null : (
      <CodeKindSwitch
        choice={shownCode?.choice ?? false}
        mark={shownCode?.mark ?? null}
        kind={codeKind}
        onChange={onCodeKind}
        disabled={open === null || cardBusy || (leaving?.active ?? false)}
      />
    );
  const warning = open ? (
    <OnchainWarning reason={open.onchainUnavailable} member={member} explorer={explorer} />
  ) : null;
  // Stripe's answer never come: check in Stripe, no other card payment for the sale.
  const toCheck =
    unresolved && open && offer.kind !== "none" ? (
      <View style={styles.unresolved}>
        <BankCardUnresolved reference={unresolved.paymentIntentId} />
        <View style={styles.unresolvedAction}>
          <Button
            variant="text"
            size="sm"
            icon="circle-check"
            onPress={askForget}
            testID="bank-card-checked"
          >
            {t("bankCard.pos.checked")}
          </Button>
        </View>
      </View>
    ) : null;
  // While the reader is prepared and a card read.
  const busyLine =
    cardBusy && open && offer.kind !== "none" ? (
      <BankCardBusyLine reader={reader} languageTag={languageTag} />
    ) : undefined;
  // The iPhone's "Tap to Pay on iPhone", never hidden nor greyed (Apple's rules), Stripe linked or
  // not, even for a sale it cannot pay (its press says why, or opens "Bank card" of the owner's
  // settings).
  const tapToPay =
    ios && offer.kind !== "none" && open ? (
      <TapToPayButton
        brands={tapToPayBrands}
        compact={compact}
        onPress={() => void pressBankCard(Date.now())}
      />
    ) : undefined;
  // Android: a bank card presented to the BoltCard's reading is recognised (a ready Stripe link
  // only, on a phone Stripe does not refuse) and opens Stripe's screen, where it is presented
  // again.
  const boltCard = cardInvoice ? (
    <BoltCardReader
      invoice={cardInvoice}
      stopped={leaving?.active}
      paused={cardBusy || phoneTap.step !== null}
      bankCards={android && offer.kind !== "none" && reader.status !== "failed" && !deviceRefused}
      onBankCard={() => void pressBankCard(Date.now())}
      onPaying={setBoltCardPaying}
      bankCardHint={ios && offer.kind !== "none"}
      beside={tapToPay}
      busy={busyLine}
      compact={compact}
      onRefusal={(next) =>
        setRefused(next ? { pr: cardInvoice.pr, refusal: next, at: Date.now() } : null)
      }
      notice={
        nfcFailure !== null ? (
          <NfcStartNotice failure={nfcFailure} onHeight={setNoticeHeight} />
        ) : undefined
      }
      rowRef={buttonsRef}
      onStartFailure={(failure) =>
        setNfcStart((last) =>
          last === null && failure === null ? null : { pr: cardInvoice.pr, failure }
        )
      }
    />
  ) : null;
  // Android: the line that listens, then a round button for each other way; the line alone while a
  // bank card is read.
  const listening = busyLine ? (
    busyLine
  ) : phoneTap.available === null ? null : phoneTap.available && boltCard ? (
    <PhoneTapLine step={phoneTap.step} boltCard={boltCard} />
  ) : (
    boltCard
  );
  const bankCardButton =
    android && offer.kind === "offered" && !deviceRefused && open && !cardBusy && !unresolved ? (
      <BankCardButton brands={offer.brands} onPress={() => void pressBankCard(Date.now())} />
    ) : null;
  const phoneTapButton =
    phoneTap.available && boltCard && !cardBusy ? (
      <PhoneTapButton
        active={phoneTap.step !== null}
        disabled={boltCardPaying}
        onPress={() => {
          setRefused(null);
          phoneTap.enter();
        }}
        onBack={() => void phoneTap.leave()}
      />
    ) : null;
  const contactless = tapToPay ? (
    (boltCard ?? <ContactlessButtons line={busyLine}>{tapToPay}</ContactlessButtons>)
  ) : (
    <>
      {listening}
      {bankCardButton || phoneTapButton ? (
        <View style={styles.roundButtons}>
          {bankCardButton}
          {phoneTapButton}
        </View>
      ) : null}
    </>
  );
  const waiting = (
    <WaitingIndicator
      label={t(
        cardChecking
          ? "bankCard.links.checking"
          : open
            ? "pos.waiting"
            : checking
              ? state.bitcoin
                ? "pos.checking"
                : "pos.checkingPayment"
              : updating
                ? "pos.updatingRate"
                : "pos.creating"
      )}
    />
  );
  const time = {
    label: t("pos.expiresIn"),
    seconds: secondsLeft,
    progress: secondsLeft / INVOICE_EXPIRY_SECONDS,
    hidden: settling
  };
  if (desktop) {
    return (
      <View style={styles.desktopRow}>
        <View style={styles.desktopLeft}>
          {domain ? (
            <View style={styles.desktopIdentity}>
              {logo}
              <PosDomain domain={domain} desktop />
            </View>
          ) : (
            logo
          )}
          <View style={styles.amountWithNote}>
            <AmountBlock
              amount={amount}
              currency={currency}
              sats={satsLine}
              satsLabel={satsLabel}
              align="left"
              bold
            />
            <SaleNote note={note} align="left" testID="sale-note" />
          </View>
          {late ? <LateCountdown lateUntil={late.lateUntil} now={now} /> : <Countdown {...time} />}
          {waiting}
        </View>
        <View style={[styles.desktopRight, styles.desktopCode]}>
          {codePlate}
          {codeChoice}
          {warning}
          {toCheck}
          {cardChecking ? null : contactless}
        </View>
      </View>
    );
  }

  const rows = WAITING_ROWS[density];
  const group = [styles.waitingGroup, { gap: rows.gap }];
  const lateTime = late
    ? { label: t("pos.lateCheck.endsIn"), caption: true, ...lateCheckTime(late.lateUntil, now) }
    : null;
  return (
    // As laid out while it fits; scrolled otherwise, as the outcomes (a warning, a small phone,
    // larger text sizes).
    <ScrollView
      ref={scrollRef}
      style={styles.waitingScroll}
      contentContainerStyle={[
        styles.waitingContent,
        { gap: rows.gap, paddingTop: rows.top, paddingBottom: rows.bottom }
      ]}
      alwaysBounceVertical={false}
      showsVerticalScrollIndicator={false}
    >
      <Animated.View ref={saleRef} style={[styles.sale, { gap: rows.gap }, leaving?.others]}>
        <Arriving part="amount">
          <AmountBlock
            ref={amountRef}
            figureRef={entryTarget?.figure}
            symbolRef={entryTarget?.symbol}
            amount={amount}
            currency={currency}
            sats={satsLine}
            satsLabel={satsLabel}
            size={rows.amount}
            bold
            style={{ gap: rows.sats }}
          />
        </Arriving>
        {saleRow ? (
          <Arriving part="note">
            <View style={styles.saleRow} testID="sale-row">
              {domain ? (
                <PosDomain
                  domain={domain}
                  compact
                  style={[styles.saleDomain, note !== "" && styles.saleDomainWithNote]}
                />
              ) : null}
              <SaleNote note={note} compact testID="sale-note" />
            </View>
          </Arriving>
        ) : null}
      </Animated.View>
      <Animated.View ref={codeRef} style={[group, { marginTop: rows.ring }, leaving?.code]}>
        <Arriving part="code" style={group}>
          <CodeRing size={size} {...(lateTime ?? time)}>
            {codePlate}
          </CodeRing>
        </Arriving>
      </Animated.View>
      <Animated.View ref={waysRef} style={[group, leaving?.others]}>
        <Arriving part="wallet" style={group}>
          {codeChoice ? <View style={styles.codeChoice}>{codeChoice}</View> : null}
          {warning}
          {toCheck}
          {cardChecking ? null : contactless}
        </Arriving>
      </Animated.View>
      <View style={styles.fill} />
      <Animated.View style={[group, leaving?.others]}>
        <Arriving part="receipt" style={group}>
          {waiting}
        </Arriving>
      </Animated.View>
    </ScrollView>
  );
}

/**
 * Under the QR of an underpaid sale: how to pay it, then the networks its
 * code carries, "Lightning or Bitcoin". A network out of the code (under `MIN_ONCHAIN_SATS`, no
 * address left, an invoice of the rest being asked, Lightning above the most its address accepts)
 * is not named. While no code is shown, the lines keep their place, hidden: nothing moves when the
 * code comes.
 */
function Invitation({
  shown,
  lightning,
  bitcoin
}: {
  shown: boolean;
  lightning: boolean;
  bitcoin: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const networks: { icon: IconName; name: string }[] = [];
  if (lightning || !shown) networks.push({ icon: "bolt", name: t("pos.networks.lightning") });
  if (bitcoin && shown) networks.push({ icon: "bitcoin", name: t("pos.networks.bitcoin") });
  const or = t("pos.networks.or");
  return (
    <View
      style={[styles.invitation, !shown && styles.hidden]}
      aria-hidden={!shown}
      testID="invitation"
    >
      <Text style={styles.invitationText}>{t("pos.networks.scan")}</Text>
      {networks.length > 0 ? (
        <View
          style={styles.networks}
          accessible
          accessibilityLabel={networks.map((network) => network.name).join(` ${or} `)}
          testID="networks"
        >
          {networks.map((network, i) => (
            <View key={network.icon} style={styles.networksPart}>
              {i > 0 ? <Text style={styles.invitationText}>{or}</Text> : null}
              <View style={styles.network}>
                <Icon
                  name={network.icon}
                  size={network.icon === "bitcoin" ? 15 : 14}
                  color={palette.orange}
                />
                <Text style={styles.networkName}>{network.name}</Text>
              </View>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The business's domain, while its proof holds (device-domain.ts), as it was when the screen opened
 * (useShownDomain): nothing moves after. Null without one.
 */
function useSaleDomain(): string | null {
  const { profile } = usePosProfile();
  return useShownDomain(profileAccount(profile));
}

/**
 * The business's verified domain, over the sale's amount, right under its logo (the header's on a
 * phone, the amount column's on a computer, aligned to its start) or at the top without one, or
 * under that amount (a phone's waiting screen): the pill, without a (i), the payer never touching
 * the merchant's device.
 * Shown with the screen, as the amount: never hidden while the code comes.
 */
function PosDomain({
  domain,
  desktop = false,
  compact = false,
  style
}: {
  domain: string;
  desktop?: boolean;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={[styles.domain, desktop && styles.domainDesktop, style]} testID="pos-domain">
      <VerifiedDomainBadge
        domain={domain}
        label={t("paymentLink.domain.label", { domain })}
        compact={compact}
      />
    </View>
  );
}

/**
 * Why a sale that should offer Bitcoin shows no address, in the
 * underpaid ochre, under the network the code carries: only the causes the merchant can act on.
 * The explorer out of reach (mempool.space, or the merchant's node, named: the address's watch
 * reads it alone, no other one stands in), or no address left on the device: the owner's are
 * prepared at each unlocking, then after each address taken while the account stays open
 * (onchain-pool.ts, syncOnchainPool), an employee's lot is given when the owner invites it and
 * filled again when the owner unlocks the owner's app (owner-addresses.ts); the device reads it
 * again when a sale finds it empty (readEmptyLot). Stored addresses that could not be read or
 * written are not said: nothing the merchant can do about it. Never asked again for the sale
 * (useSale.ts): its code, and a link shared of it, would change.
 */
function OnchainWarning({
  reason,
  member,
  explorer
}: {
  reason: OnchainUnavailable | null;
  member: boolean;
  /** The explorer the device reads the chain on, as named (explorerName). */
  explorer: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  let text: string;
  switch (reason) {
    case "explorer":
      text = t("pos.onchainUnavailable.explorer", { explorer });
      break;
    case "empty":
      text = t(member ? "pos.onchainUnavailable.lot" : "pos.onchainUnavailable.pool");
      break;
    case "error":
    case null:
      return null;
  }
  return (
    <View style={styles.warning}>
      <Callout
        tone="warning"
        large
        title={t("pos.onchainUnavailable.title")}
        testID="onchain-unavailable"
      >
        {text}
      </Callout>
    </View>
  );
}

type Action = { label: string; onPress: () => void; primary?: boolean };

/** The paid and expired screens: a tinted disc, the state, the amount, then what to do. */
function Outcome({
  desktop,
  state,
  icon,
  pill,
  pillOnDesktop = false,
  title,
  amount,
  currency,
  satsLine,
  satsLabel,
  note,
  notice,
  error,
  actions,
  detail,
  footer,
  arrival
}: {
  desktop: boolean;
  state: PaymentState;
  icon: IconName;
  /** The state's pill, on mobile; on desktop too with `pillOnDesktop`. */
  pill?: string;
  pillOnDesktop?: boolean;
  /** In place of the pill: a state a pill cannot hold. */
  title?: string;
  amount: string;
  currency: string;
  satsLine?: string;
  satsLabel?: string;
  /** The sale's note, under its amount (SaleNote). */
  note: string;
  notice?: string;
  error?: string | null;
  actions?: Action[];
  /** Under the amount, above the notice (how and when it was paid). */
  detail?: ReactNode;
  /** In place of `actions`. */
  footer?: ReactNode;
  /** Mobile, paid: the screen arriving (PaidArrival.tsx). */
  arrival?: OutcomeArrival;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const disc = DISC[desktop ? "desktop" : "mobile"];
  const actionButtons = actions ? (
    <View style={desktop ? styles.actionsRow : styles.actionsColumn}>
      {(desktop ? [...actions].reverse() : actions).map((action) => (
        <Button
          key={action.label}
          variant={action.primary ? "primary" : "text"}
          size={action.primary && !desktop ? "lg" : "md"}
          icon={action.primary && state === "expired" ? "arrows-rotate" : undefined}
          fullWidth={!desktop}
          onPress={action.onPress}
          style={desktop ? styles.actionDesktop : undefined}
        >
          {action.label}
        </Button>
      ))}
    </View>
  ) : footer ? (
    <Animated.View style={[desktop ? styles.footerDesktop : styles.actionsColumn, arrival?.footer]}>
      {footer}
    </Animated.View>
  ) : null;

  const body = (
    <>
      <Animated.View style={arrival?.disc}>
        <View
          ref={arrival?.discRef}
          onLayout={arrival?.onDiscLayout}
          style={[
            styles.disc,
            {
              width: disc.size,
              height: disc.size,
              borderRadius: disc.size / 2,
              backgroundColor: colors.state[state].bg
            }
          ]}
        >
          <Icon name={icon} size={disc.icon} color={colors.state[state].fg} />
        </View>
      </Animated.View>
      {pill && (!desktop || pillOnDesktop) ? (
        <Animated.View style={[styles.pill, arrival?.pill]}>
          <StatusPill state={state} label={pill} />
        </Animated.View>
      ) : null}
      {title ? (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      <Animated.View
        style={[styles.outcomeAmount, { marginTop: desktop ? 30 : 24 }, arrival?.amount]}
      >
        <AmountBlock
          amount={amount}
          currency={currency}
          sats={satsLine}
          satsLabel={satsLabel}
          bold
        />
        <SaleNote note={note} testID="sale-note" />
      </Animated.View>
      {detail ? (
        <Animated.View style={[styles.detail, arrival?.detail]}>{detail}</Animated.View>
      ) : null}
      {notice ? (
        <View
          style={[
            styles.notice,
            { backgroundColor: colors.state[state].bg },
            desktop && styles.noticeDesktop
          ]}
        >
          <Icon
            name="circle-info"
            size={15}
            color={colors.state[state].fg}
            style={styles.noticeIcon}
          />
          <Text style={[styles.noticeText, { color: colors.state[state].fg }]}>{notice}</Text>
        </View>
      ) : null}
    </>
  );

  if (desktop) {
    return (
      <View style={styles.outcomeDesktop}>
        {body}
        {error ? <ErrorMessage style={styles.outcomeError}>{error}</ErrorMessage> : null}
        {actionButtons ? <View style={{ marginTop: 38 }}>{actionButtons}</View> : null}
      </View>
    );
  }
  return (
    <View style={styles.outcome}>
      {/* Centred while it fits, scrolled otherwise (an underpaid sale's payments, a small phone). */}
      <ScrollView
        style={styles.outcomeScroll}
        contentContainerStyle={styles.outcomeBody}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.push} />
        {body}
        <View style={styles.push} />
      </ScrollView>
      {error ? <ErrorMessage style={styles.outcomeError}>{error}</ErrorMessage> : null}
      {actionButtons}
    </View>
  );
}

const PAID_LINES = {
  lightning: "pos.paid.line",
  onchain: "pos.paid.onchainLine",
  mixed: "pos.paid.mixedLine"
} as const;

/** "Lightning · 14:32:07": how, and when the payment was seen. */
function PaidLine({
  method,
  paidAt,
  languageTag
}: {
  method: PaymentMethod;
  paidAt: Date;
  languageTag: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const time = formatDate(paidAt, languageTag, { timeStyle: "medium" });
  return (
    <View style={styles.paidLine}>
      <Icon name={method === "lightning" ? "bolt" : "bitcoin"} size={13} color={palette.orange} />
      <Text style={styles.paidText}>{t(PAID_LINES[method], { time })}</Text>
    </View>
  );
}

/**
 * Less than asked was paid on-chain. The amount and the code keep their place of the waiting
 * screen; the code asks for the rest (the same address, and an invoice of the rest when the service
 * makes one); the ochre tag gives the rest in sats; the chain below links what was received to
 * what is missing. Payable until the sale's end, no longer, without "Cancel".
 */
function Underpaid({
  state,
  now,
  endsAt,
  desktop,
  fiat,
  sats,
  languageTag,
  amount,
  currency,
  note,
  chainNode
}: {
  state: Extract<ChargeState, { phase: "underpaid" }>;
  now: number;
  /** Unix seconds: the end of the sale, which ends its rest too. */
  endsAt: number;
  desktop: boolean;
  /** The sale's fiat amount, whose shares its received steps show; null for a sale in sats. */
  fiat: { minor: number; digits: number; currency: string } | null;
  /** The amount due at the point of the hour, null until it is known. */
  sats: bigint | null;
  languageTag: string;
  amount: string;
  currency: string;
  /** The sale's note, under the rest (SaleNote). */
  note: string;
  /** The merchant's node this device reads the chain on; null for mempool.space. */
  chainNode: BitcoinNode | null;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const domain = useSaleDomain();
  // Null at the start of an hour, until its point is known: neither the rest nor its code yet.
  const rest = state.rest;
  const secondsLeft = Math.max(0, Math.min(INVOICE_EXPIRY_SECONDS, endsAt - now));
  const size = desktop ? QR_DESKTOP : QR_MOBILE;

  const head = (
    <View style={[styles.underpaidHead, desktop && styles.underpaidHeadDesktop]}>
      <AmountBlock
        amount={amount}
        currency={currency}
        size="large"
        align={desktop ? "left" : "center"}
        bold
      />
      {rest !== null ? (
        <View style={styles.restTag}>
          <Text style={styles.restTagLabel}>{t("pos.underpaid.rest")}</Text>
          <SatsAmount
            value={formatSatsGrouped(rest)}
            size={13.5}
            accessibilityLabel={t("pos.satsLabel", { sats: formatInteger(rest, languageTag) })}
          />
        </View>
      ) : null}
      <SaleNote note={note} align={desktop ? "left" : "center"} testID="sale-note" />
    </View>
  );
  const code = (
    <View style={styles.qrRow}>
      <CodePlate value={restUri(state)} size={size} />
    </View>
  );
  const networks = (
    <Invitation
      shown={restUri(state) !== null}
      // Not named while the invoice of the rest is asked (or asked again).
      lightning={state.topUp !== null}
      bitcoin={rest !== null && state.address !== null && acceptsOnchain(rest)}
    />
  );
  const chain =
    rest !== null && sats !== null ? (
      <UnderpaidChain
        received={state.received}
        rest={rest}
        sats={sats}
        fiat={fiat}
        languageTag={languageTag}
        receipts={state.receipts}
        now={now}
        node={chainNode}
      />
    ) : null;
  const countdown = (
    <Countdown
      label={t("pos.expiresIn")}
      seconds={secondsLeft}
      progress={secondsLeft / INVOICE_EXPIRY_SECONDS}
    />
  );

  if (desktop) {
    return (
      <View style={styles.desktopRow}>
        <View style={styles.desktopLeft}>
          {domain ? <PosDomain domain={domain} desktop /> : null}
          {head}
          {chain}
          {countdown}
        </View>
        <View style={styles.desktopRight}>
          {code}
          {networks}
        </View>
      </View>
    );
  }
  return (
    <View style={styles.waiting}>
      {domain ? <PosDomain domain={domain} /> : null}
      {head}
      {code}
      {networks}
      <View style={styles.push} />
      {chain}
      {countdown}
    </View>
  );
}

/**
 * "Back to the point of sale", pressed by itself once its ring is empty, unless `stopped`: it starts
 * again in full once it no longer is.
 */
function AutoReturnButton({
  onReturn,
  label,
  stopped = false
}: {
  onReturn: () => void;
  label: string;
  stopped?: boolean;
}) {
  const [secondsLeft, setSecondsLeft] = useState(AUTO_RETURN_MS / 1000);
  const [wasStopped, setWasStopped] = useState(stopped);
  if (wasStopped !== stopped) {
    setWasStopped(stopped);
    setSecondsLeft(AUTO_RETURN_MS / 1000);
  }
  useEffect(() => {
    if (stopped) return;
    const started = Date.now();
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((AUTO_RETURN_MS - (Date.now() - started)) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        clearInterval(timer);
        onReturn();
      }
    }, 250);
    return () => clearInterval(timer);
    // Started when the payment is seen, and each time nothing stops it any more.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopped]);
  return (
    <Button
      onPress={onReturn}
      accessibilityHint={label}
      swap={{ id: stopped ? "stopped" : "counting" }}
      accessory={
        stopped
          ? undefined
          : (color) => (
              <AutoReturnRing durationMs={AUTO_RETURN_MS} secondsLeft={secondsLeft} color={color} />
            )
      }
      testID="back-to-pos"
    >
      {label}
    </Button>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  waiting: { flex: 1, alignItems: "center", gap: WAITING_GAP, paddingTop: 6, paddingBottom: 4 },
  waitingScroll: { flex: 1, minHeight: 0 },
  waitingContent: { flexGrow: 1, alignItems: "center" },
  // Laid out as the rows were without it (its gap, WAITING_ROWS).
  waitingGroup: { alignSelf: "stretch", alignItems: "center" },
  sale: { alignSelf: "stretch" },
  // The domain and the note side by side: the domain as wide as it is, up to 60 % of the row, the
  // note in what is left.
  saleRow: { flexDirection: "row", justifyContent: "center", gap: 8 },
  saleDomain: { marginBottom: 0 },
  saleDomainWithNote: { maxWidth: "60%" },
  // Over the notice that comes down from under it (NfcStartNotice).
  codeChoice: { alignSelf: "stretch", zIndex: 1 },
  push: { flex: 1, minHeight: 4 },
  // As `push`, between rows whose gaps are enough.
  fill: { flex: 1 },
  qrRow: { alignSelf: "stretch", flexDirection: "row", justifyContent: "center" },
  invitation: { alignItems: "center", gap: 3 },
  hidden: { opacity: 0 },
  invitationText: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.secondary
  },
  networks: { flexDirection: "row", alignItems: "center", gap: 7 },
  networksPart: { flexDirection: "row", alignItems: "center", gap: 7 },
  network: { flexDirection: "row", alignItems: "center", gap: 5 },
  networkName: {
    ...sans(600),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary
  },
  // Over the amount: the screen's gap, and 2 more.
  domain: { maxWidth: "100%", flexDirection: "row", justifyContent: "center", marginBottom: 2 },
  domainDesktop: { justifyContent: "flex-start", marginBottom: 0 },
  warning: { alignSelf: "stretch" },
  // "Check in Stripe", then the action once checked, centred under it.
  unresolved: { alignSelf: "stretch", gap: 4 },
  unresolvedAction: { alignItems: "center" },
  roundButtons: { alignSelf: "stretch", flexDirection: "row", justifyContent: "space-evenly" },
  desktopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 72,
    flexWrap: "wrap"
  },
  desktopLeft: { width: 360, gap: 26 },
  // The logo, then the domain right under it.
  desktopIdentity: { gap: 12 },
  amountWithNote: { gap: WAITING_GAP },
  desktopRight: { alignItems: "center", gap: 20 },
  // As wide as the code's plate (CodePlate: the code and its quiet zone).
  desktopCode: { width: QR_DESKTOP + qr.quietZone * 2 },
  outcome: { flex: 1, alignItems: "center", paddingBottom: 4 },
  outcomeScroll: { alignSelf: "stretch" },
  outcomeBody: { flexGrow: 1, alignItems: "center" },
  endedCards: { marginTop: 20, alignSelf: "stretch", gap: 12 },
  endedCardsDesktop: { alignSelf: "center", width: 440, maxWidth: "100%" },
  outcomeDesktop: { width: POS_COLUMN_WIDTH, maxWidth: "100%", alignItems: "center" },
  // As wide as the column, not as its figure: on the web, the amount is scaled down to that width
  // (AmountBlock) instead of passing the screen's edge.
  // The note under the amount (SaleNote) as far from it as the waiting screen's rows.
  outcomeAmount: { alignSelf: "stretch", gap: WAITING_GAP },
  disc: { alignItems: "center", justifyContent: "center" },
  pill: { marginTop: 22 },
  title: {
    ...sans(700),
    marginTop: 22,
    maxWidth: 300,
    textAlign: "center",
    fontSize: type.title,
    lineHeight: 25,
    letterSpacing: tracked.title,
    color: colors.text.primary
  },
  // Laid out as the detail was without it (centred, or stretched: an underpaid sale's cards).
  detail: { alignSelf: "stretch", alignItems: "center" },
  notice: {
    marginTop: 24,
    width: "100%",
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    borderRadius: 16,
    paddingVertical: 15,
    paddingHorizontal: 17
  },
  noticeDesktop: { width: 440, marginTop: 28 },
  noticeIcon: { marginTop: (proseLineHeight - 15 * 1.15) / 2 },
  noticeText: { ...sans(600), flex: 1, fontSize: type.prose, lineHeight: proseLineHeight },
  footerDesktop: { width: 320 },
  paidLine: { marginTop: 14, flexDirection: "row", alignItems: "center", gap: 7 },
  paidText: { ...sans(500), fontSize: type.caption, color: colors.text.secondary },
  actionsColumn: { width: "100%", gap: 10 },
  actionsRow: { flexDirection: "row", gap: 12 },
  actionDesktop: { minWidth: 270 },
  outcomeError: { marginTop: 16, marginBottom: 12, alignSelf: "stretch" },
  underpaidHead: { alignItems: "center", gap: 11 },
  underpaidHeadDesktop: { alignItems: "flex-start" },
  restTag: {
    height: 28,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.warning.bg
  },
  restTagLabel: {
    ...sans(700),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.warning.fg
  }
}));
