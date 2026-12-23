import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import type { CardBrand } from "@/config/tap-to-pay";
import type { CardRefusal } from "@/features/terminal/card-refusal";
import { COMPACT_BUTTON, ContactlessLine, RoundButton } from "@/features/terminal/Contactless";
import { formatDate } from "@/lib/locale/date";
import { formatPercent } from "@/lib/locale/format";
import { shareWithSystem } from "@/lib/system-ui";
import type { BankCardFailure, BankCardReceipt, ReaderState } from "@/lib/tap-to-pay/terminal";
import { makeStyles } from "@/theme";

import { BrandMarks, TapToPayGlyph } from "./BrandMarks";
import type { BankCardNotOffered, BankCardState } from "./useBankCardPayment";

/*
 * The bank card's parts of the charge screen (charge.tsx): its buttons, its line while a card is
 * read, what a refusal says over the code, and the receipt shared from it.
 */

/** "Visa / Mastercard" (France: "CB / Visa / Mastercard"), its brands' marks before it. */
function brandsLabel(brands: readonly CardBrand[], t: TFunction): string {
  return brands.includes("cb") ? t("bankCard.pos.buttonFrance") : t("bankCard.pos.button");
}

/** Android: the bank card's round button, under the BoltCard's line. */
export function BankCardButton({
  brands,
  onPress
}: {
  brands: readonly CardBrand[];
  onPress: () => void;
}) {
  const { t } = useTranslation();
  return (
    <RoundButton
      label={brandsLabel(brands, t)}
      onPress={onPress}
      accessibilityHint={t("bankCard.pos.hint")}
      testID="bank-card-button"
    >
      {/* All in the disc, France's three smaller. */}
      {brands.length > 2 ? (
        <BrandMarks brands={brands} width={19} gap={-2} />
      ) : (
        <BrandMarks brands={brands} width={26} gap={-5} />
      )}
    </RoundButton>
  );
}

/**
 * iPhone: "Tap to Pay on iPhone", Apple's name in the device's language and its symbol (never
 * Apple's logo); France's brands under it, centred. Never greyed nor disabled, Stripe linked or
 * not, even while the reader is prepared (Apple's rules): pressed then, the busy line tells the
 * preparation.
 */
export function TapToPayButton({
  brands,
  compact = false,
  onPress
}: {
  brands: readonly CardBrand[] | null;
  /** A small phone: a lower button. */
  compact?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.tapColumn}>
      <Button
        variant="secondary"
        size="md"
        onPress={onPress}
        leading={(color) => <TapToPayGlyph color={color} />}
        accessibilityLabel={t("bankCard.pos.tapToPayLabel")}
        style={compact ? COMPACT_BUTTON : undefined}
        testID="tap-to-pay-button"
      >
        {t("bankCard.pos.tapToPay")}
      </Button>
      {brands && brands.includes("cb") ? (
        <View style={styles.marks}>
          <BrandMarks brands={brands} width={34} testID="tap-to-pay-brands" />
        </View>
      ) : null}
    </View>
  );
}

/** `text` followed by the reader's configuration progress when the SDK reports it ("… 42 %"). */
export function withConfigurationProgress(
  text: string,
  progress: number | undefined,
  languageTag: string
): string {
  return progress === undefined
    ? text
    : `${text} ${formatPercent(Math.round(progress * 100), languageTag)}`;
}

/**
 * While the card is read and its payment confirmed: "Card payment in progress…". Before, while
 * the reader is prepared, that it is (iPhone: "Preparing Tap to Pay on iPhone…", Apple's
 * initializing screen), with its configuration's progress once the SDK reports it.
 */
export function BankCardBusyLine({
  reader,
  languageTag
}: {
  reader: ReaderState;
  languageTag: string;
}) {
  const { t } = useTranslation();
  const text =
    reader.status === "preparing"
      ? withConfigurationProgress(
          t(Platform.OS === "ios" ? "bankCard.pos.preparingIos" : "bankCard.pos.preparing"),
          reader.progress,
          languageTag
        )
      : t("pos.boltcard.paying");
  return (
    <ContactlessLine rules={Platform.OS === "ios"} testID="bank-card-busy">
      {text}
    </ContactlessLine>
  );
}

/**
 * Stripe's answer never came: the merchant checks in Stripe before taking another payment, by the
 * PaymentIntent's id when the SDK gave it (Stripe's dashboard finds a payment by it).
 */
export function BankCardUnresolved({ reference }: { reference: string | null }) {
  const { t } = useTranslation();
  return (
    <Callout
      tone="warning"
      large
      title={t("bankCard.pos.blockedTitle")}
      testID="bank-card-unresolved"
    >
      {withReference(t("bankCard.pos.unresolved"), reference, t)}
    </Callout>
  );
}

/** `text`, then the payment's id when the SDK gave it. */
function withReference(text: string, reference: string | null, t: TFunction): string {
  return reference ? `${text} ${t("bankCard.pos.unresolvedReference", { id: reference })}` : text;
}

/** What a failure of the card's payment says, on this device (`owner`: the owner's), in two parts. */
function failureParts(
  failure: BankCardFailure,
  owner: boolean,
  t: TFunction
): Pick<CardRefusal, "message" | "next"> {
  switch (failure) {
    case "keyRefused":
    case "permission":
    case "locationUnknown":
    case "appleTerms":
      return {
        message: t(
          owner ? `bankCard.failure.${failure}.owner` : `bankCard.failure.${failure}.member`
        )
      };
    case "timedOut":
    case "network":
    case "other":
      return {
        message: t(`bankCard.failure.${failure}`),
        next: t(`bankCard.failure.${failure}Next`)
      };
    default:
      return { message: t(`bankCard.failure.${failure}`) };
  }
}

/** The same in one text, where there is no code to come back to (the settings' "Bank card"). */
export function failureMessage(failure: BankCardFailure, owner: boolean, t: TFunction): string {
  const { message, next } = failureParts(failure, owner, t);
  return next ? `${message} ${next}` : message;
}

/** What shows over the code once a card payment did not go through (CardRefusalVeil). */
export function bankCardRefusalOf(
  state: BankCardState,
  owner: boolean,
  t: TFunction
): CardRefusal | null {
  if (state.phase === "declined") {
    return {
      title: t("bankCard.pos.declinedTitle"),
      message: t("bankCard.pos.declined"),
      next: t("bankCard.pos.declinedNext")
    };
  }
  if (state.phase === "blocked") {
    const reference = state.left.paymentIntentId;
    return {
      title: t("bankCard.pos.blockedTitle"),
      message: t("bankCard.pos.blocked"),
      next: withReference(t("bankCard.pos.blockedNext"), reference, t)
    };
  }
  if (state.phase === "failed") {
    return {
      title: t(
        state.failure === "appleTerms"
          ? "bankCard.pos.appleTermsTitle"
          : state.failure === "timedOut"
            ? "bankCard.pos.timedOutTitle"
            : "bankCard.pos.failedTitle"
      ),
      ...failureParts(state.failure, owner, t)
    };
  }
  return null;
}

/** Why a bank card presented cannot pay this sale (a card detected, the iPhone's button). */
export function notOfferedRefusal(
  reason: BankCardNotOffered,
  currency: string | null,
  t: TFunction
): CardRefusal {
  return {
    title: t("bankCard.pos.notOfferedTitle"),
    message:
      reason === "currency" && currency
        ? t("bankCard.pos.notOffered.currency", { currency })
        : t(`bankCard.pos.notOffered.${reason === "currency" ? "amount" : reason}`)
  };
}

/**
 * The receipt of a card payment, accepted or declined, as text: the business, when, the amount,
 * the outcome, the card and its application (name and AID), the authorization, Stripe's
 * reference. What the SDK does not tell is left out.
 */
export function bankCardReceiptText({
  t,
  languageTag,
  businessName,
  amount,
  at,
  paid,
  receipt,
  reference
}: {
  t: TFunction;
  languageTag: string;
  businessName: string;
  /** Formatted with its currency ("24.50 CHF"). */
  amount: string;
  at: Date;
  paid: boolean;
  receipt: BankCardReceipt | null;
  reference: string | null;
}): string {
  const lines = [
    businessName,
    formatDate(at, languageTag, { dateStyle: "medium", timeStyle: "medium" }),
    t("bankCard.receipt.amount", { amount }),
    t(paid ? "bankCard.receipt.approved" : "bankCard.receipt.declined")
  ];
  if (receipt?.brand || receipt?.last4) {
    lines.push(
      t("bankCard.receipt.card", {
        card: [brandName(receipt.brand), receipt.last4 ? `•••• ${receipt.last4}` : null]
          .filter(Boolean)
          .join(" ")
      })
    );
  }
  if (receipt?.applicationName || receipt?.aid) {
    lines.push(
      t("bankCard.receipt.application", {
        application: [receipt.applicationName, receipt.aid ? `(${receipt.aid})` : null]
          .filter(Boolean)
          .join(" ")
      })
    );
  }
  if (receipt?.authorizationCode) {
    lines.push(t("bankCard.receipt.authorization", { code: receipt.authorizationCode }));
  }
  if (receipt?.authorizationResponseCode) {
    lines.push(t("bankCard.receipt.response", { code: receipt.authorizationResponseCode }));
  }
  if (reference) lines.push(t("bankCard.receipt.reference", { reference }));
  if (receipt?.receiptUrl) lines.push(receipt.receiptUrl);
  return lines.join("\n");
}

/** Shares a receipt (bankCardReceiptText) through the system's sheet: a message, a mail… */
export function shareBankCardReceipt(text: string): void {
  void shareWithSystem({ message: text }).catch(() => undefined);
}

/** A card brand as Stripe names it ("visa", "mastercard"…), as people write it. */
export function brandName(brand: string | null): string | null {
  if (!brand) return null;
  const names: Record<string, string> = {
    visa: "Visa",
    mastercard: "Mastercard",
    amex: "American Express",
    american_express: "American Express",
    cartes_bancaires: "CB",
    discover: "Discover",
    diners: "Diners Club",
    jcb: "JCB",
    interac: "Interac",
    eftpos_au: "eftpos",
    unionpay: "UnionPay",
    maestro: "Maestro",
    girocard: "girocard"
  };
  return names[brand.toLowerCase()] ?? brand;
}

const useStyles = makeStyles(() => ({
  tapColumn: { flex: 1, gap: 9 },
  marks: { flexDirection: "row", justifyContent: "center" }
}));
