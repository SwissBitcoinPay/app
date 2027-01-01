import { deriveKey, nostrKeys, type NostrKeys } from "@/lib/nostr/keys";

/**
 * Domain of the keys a payment page's key gives (page.ts), and of the author of its sales' links.
 */
export const PAGE_SALT = "sattle.me/payment-page";

/**
 * The author of the link of a payment page's sale, from the sale's own key (page.ts). IRREVERSIBLE:
 * locked by payment-page.test.ts.
 */
export function pageSaleAuthor(saleKey: Uint8Array): NostrKeys {
  return nostrKeys(deriveKey(saleKey, PAGE_SALT, "link-author/v1"));
}
