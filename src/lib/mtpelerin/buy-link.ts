import {
  BUY_CARD_CURRENCIES,
  LIGHTNING_NETWORK_ID,
  MTPELERIN_LANGUAGES,
  MTPELERIN_REFERRAL_CODE,
  MTPELERIN_WID,
  MTPELERIN_WIDGET_URL,
  SELL_CURRENCIES
} from "@/config/mtpelerin";
import { normalizeLightningAddress } from "@/lib/lightning/lnurl";

import { isE164 } from "./guards";
import { isVerificationCode } from "./verification-code";

/*
 * The link to Mt Pelerin's page (its widget) that tops a card up from the bank: a purchase of sats
 * delivered to the card's Lightning address, its ownership proven by the card wallet's signature of
 * `MtPelerin-{code}` (verification-code.ts), as the Breez SDK's own link does (spark-sdk 0.32.0,
 * `buy/mtpelerin.rs`), with sattle.me's integration token and referral code. Its payment means,
 * language, currency and the profile's phone number are set; no amount: it is chosen there. Pure.
 */

/** How the card is paid on Mt Pelerin's page. */
export type BuyMeans = "transfer" | "card";

export type BuyLinkInput = {
  /** The card's Lightning address. */
  address: string;
  /** The code its wallet signed (verification-code.ts). */
  code: string;
  /** The card wallet's signature of `MtPelerin-{code}`, hexadecimal. */
  signature: string;
  means: BuyMeans;
  /** The account's currency: passed when the means takes it, else Mt Pelerin's default. */
  currency: string | null;
  /** The app's language ("fr", "de-CH"): English when Mt Pelerin has none of it. */
  language: string;
  /** The dark theme in use. */
  dark: boolean;
  /** The phone number of the account's Mt Pelerin profile (E.164), null without one. */
  phone: string | null;
};

/** The link's input is not one a card's top-up may be made with: no link. */
export class BuyLinkError extends Error {
  constructor(field: string) {
    super(`Invalid top-up link input: ${field}`);
    this.name = "BuyLinkError";
  }
}

/** The currencies `means` takes on Mt Pelerin's page. */
function currenciesOf(means: BuyMeans): readonly string[] {
  return means === "card" ? BUY_CARD_CURRENCIES : SELL_CURRENCIES;
}

/** Mt Pelerin's page's link for `input`; throws BuyLinkError for an input out of shape. */
export function buyLink(input: BuyLinkInput): string {
  const address = normalizeLightningAddress(input.address);
  if (address === null) throw new BuyLinkError("address");
  if (!isVerificationCode(input.code)) throw new BuyLinkError("code");
  if (!/^(?:[0-9a-f]{2})+$/i.test(input.signature)) throw new BuyLinkError("signature");
  if (input.phone !== null && !isE164(input.phone)) throw new BuyLinkError("phone");
  const base = input.language.split("-")[0]!.toLowerCase();
  const language = (MTPELERIN_LANGUAGES as readonly string[]).includes(base) ? base : "en";
  const params = new URLSearchParams({
    _ctkn: MTPELERIN_WID,
    rfr: MTPELERIN_REFERRAL_CODE,
    type: "direct-link",
    tab: "buy",
    tabs: "buy",
    net: LIGHTNING_NETWORK_ID,
    bdc: "sat",
    addr: address,
    code: input.code,
    hash: input.signature,
    chain: LIGHTNING_NETWORK_ID,
    lang: language
  });
  if (input.means === "card") params.set("pm", "card");
  if (input.currency !== null && currenciesOf(input.means).includes(input.currency)) {
    params.set("bsc", input.currency);
  }
  if (input.dark) params.set("mode", "dark");
  // Its digits from the country code, without "+": `phone=41791234567` (Mt Pelerin's widget).
  if (input.phone !== null) params.set("phone", input.phone.slice(1));
  return `${MTPELERIN_WIDGET_URL}?${params.toString()}`;
}
