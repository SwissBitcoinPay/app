import { Icon, type IconName } from "@/components/ui/Icon";
import { SparkMark } from "@/components/ui/SparkMark";
import type { SendDestination } from "@/lib/breez/types";
import { targetText, type ContactTarget } from "@/lib/contacts/record";
import { lnurlToUrl } from "@/lib/lightning/lnurl";

/** What a recipient is, as "Send" and the contacts show it: its sign and its name. */
export type RecipientKind =
  | SendDestination["kind"]
  /** A Silent Payments address (a `bitcoinAddress` destination or target). */
  | "silentPayment"
  | "extendedKey";

const GLYPHS: Record<Exclude<RecipientKind, "sparkAddress">, IconName> = {
  lightningAddress: "bolt",
  lnurlPay: "link",
  bolt11: "file-invoice",
  bitcoinAddress: "bitcoin",
  silentPayment: "mask",
  extendedKey: "list-ol"
};

/** A Silent Payments address (BIP-352): its HRP. */
const SILENT_PAYMENT = /^sp1/i;

export function targetKind(target: ContactTarget): RecipientKind {
  return target.kind === "bitcoinAddress" && SILENT_PAYMENT.test(target.address)
    ? "silentPayment"
    : target.kind;
}

export function destinationKind(destination: SendDestination): RecipientKind {
  return destination.kind === "bitcoinAddress" && destination.silentPayment
    ? "silentPayment"
    : destination.kind;
}

/** A recipient kind's glyph, or null for a Spark address (Spark's mark: KindIcon). */
export function kindGlyph(kind: RecipientKind): IconName | null {
  return kind === "sparkAddress" ? null : GLYPHS[kind];
}

/** A recipient kind's sign: a glyph, Spark's mark for a Spark address. */
export function KindIcon({
  kind,
  size,
  color
}: {
  kind: RecipientKind;
  size: number;
  color: string;
}) {
  return kind === "sparkAddress" ? (
    <SparkMark size={size + 1} color={color} />
  ) : (
    <Icon name={GLYPHS[kind]} size={size} color={color} />
  );
}

/**
 * A contact's target on one line: a Lightning address whole, an LNURL's domain, another address
 * or key by its first 8 and last 4 characters.
 */
export function targetCaption(target: ContactTarget): string {
  if (target.kind === "lightningAddress") return target.address;
  const text = targetText(target);
  const domain = target.kind === "lnurlPay" ? lnurlToUrl(text)?.hostname : undefined;
  return domain ?? (text.length > 16 ? `${text.slice(0, 8)}…${text.slice(-4)}` : text);
}
