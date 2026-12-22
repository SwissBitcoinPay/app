import {
  BUY_CARD_CURRENCIES,
  LIGHTNING_NETWORK_ID,
  MTPELERIN_LANGUAGES,
  MTPELERIN_REFERRAL_CODE,
  MTPELERIN_WID,
  MTPELERIN_WIDGET_URL,
  SELL_CURRENCIES,
  WIDGET_LIGHTNING_ASSET
} from "@/config/mtpelerin";
import { normalizeLightningAddress } from "@/lib/lightning/lnurl";

import { isE164 } from "./guards";
import { isVerificationCode } from "./verification-code";

/*
 * The link to Mt Pelerin's page (its widget) that tops a card up from the bank: a purchase of sats
 * delivered to the card's Lightning address, its ownership proven by the card wallet's signature of
 * `MtPelerin-{code}` (verification-code.ts). Made by buyLink as the Breez SDK makes its own
 * (spark-sdk 0.32.0, `buy/mtpelerin.rs`), with sattle.me's integration token and referral code: Mt
 * Pelerin accepts the proof by the address's domain, whatever the token. The page buys sats on
 * Lightning only, to that address; its payment means, language, currency and the profile's phone
 * number are set (withBuyOptions); no amount: it is chosen there. Pure.
 */

/** How the card is paid on Mt Pelerin's page. */
export type BuyMeans = "transfer" | "card";

/** How Mt Pelerin's page shows. */
export type BuyOptions = {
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

export type BuyLinkInput = BuyOptions & {
  /** The card's Lightning address. */
  address: string;
  /** The code its wallet signed (verification-code.ts). */
  code: string;
  /** The card wallet's signature of `MtPelerin-{code}`, hexadecimal. */
  signature: string;
};

/** The link's input is not one a card's top-up may be made with: no link. */
export class BuyLinkError extends Error {
  constructor(field: string) {
    super(`Invalid top-up link input: ${field}`);
    this.name = "BuyLinkError";
  }
}

/**
 * Mt Pelerin's page's link for `input`, with sattle.me's integration token and referral code;
 * throws BuyLinkError for an input out of shape.
 */
export function buyLink(input: BuyLinkInput): string {
  const address = normalizeLightningAddress(input.address);
  if (address === null) throw new BuyLinkError("address");
  if (!isVerificationCode(input.code)) throw new BuyLinkError("code");
  if (!/^(?:[0-9a-f]{2})+$/i.test(input.signature)) throw new BuyLinkError("signature");
  const params = new URLSearchParams({
    _ctkn: MTPELERIN_WID,
    rfr: MTPELERIN_REFERRAL_CODE,
    type: "direct-link",
    net: LIGHTNING_NETWORK_ID,
    bdc: WIDGET_LIGHTNING_ASSET,
    addr: address,
    code: input.code,
    hash: input.signature,
    chain: LIGHTNING_NETWORK_ID
  });
  return withBuyOptions(`${MTPELERIN_WIDGET_URL}?${params.toString()}`, input);
}

/**
 * `link`, Mt Pelerin's page (buyLink's or the Breez SDK's), shown as `options` say: the buying tab
 * only, sats on Lightning only, its means, language, currency, theme and the profile's number; the
 * amount it was prefilled with left out. What proves the address and whose integration it is
 * (`_ctkn`, `rfr`, `addr`, `code`, `hash`) are kept as they are. Throws BuyLinkError for a link
 * that is not to Mt Pelerin's page, or options out of shape.
 */
export function withBuyOptions(link: string, options: BuyOptions): string {
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new BuyLinkError("link");
  }
  if (`${url.origin}${url.pathname}` !== MTPELERIN_WIDGET_URL) throw new BuyLinkError("link");
  if (options.phone !== null && !isE164(options.phone)) throw new BuyLinkError("phone");
  const base = options.language.split("-")[0]!.toLowerCase();
  const language = (MTPELERIN_LANGUAGES as readonly string[]).includes(base) ? base : "en";
  const params = url.searchParams;
  // Its amount, to receive (`bda`) or to pay (`bsa`, `bsc`): chosen on the page.
  for (const name of ["bda", "bsa", "bsc"]) params.delete(name);
  params.set("tab", "buy");
  params.set("tabs", "buy");
  params.set("lang", language);
  // The purchase's destination network (`dnet`; `net` is only the default one), and the only
  // network and asset the page lets be chosen (`nets`, `crys`): sats on Lightning, to the address.
  params.set("dnet", LIGHTNING_NETWORK_ID);
  params.set("nets", LIGHTNING_NETWORK_ID);
  params.set("crys", WIDGET_LIGHTNING_ASSET);
  // A bank card (`pm`), in the only currencies it pays in (`curs`); a bank transfer, in any.
  if (options.means === "card") {
    params.set("pm", "card");
    params.set("curs", BUY_CARD_CURRENCIES.join(","));
  } else {
    params.delete("pm");
    params.delete("curs");
  }
  const currencies: readonly string[] =
    options.means === "card" ? BUY_CARD_CURRENCIES : SELL_CURRENCIES;
  if (options.currency !== null && currencies.includes(options.currency)) {
    params.set("bsc", options.currency);
  }
  if (options.dark) params.set("mode", "dark");
  // Its digits from the country code, without "+": `phone=41791234567` (Mt Pelerin's widget).
  if (options.phone !== null) params.set("phone", options.phone.slice(1));
  return url.toString();
}
