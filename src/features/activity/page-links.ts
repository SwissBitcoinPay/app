import {
  isPaymentOf,
  readPageSales,
  type PageClaim,
  type PageSale
} from "@/features/payment-link/page-sales";
import { nowUnix } from "@/lib/rates/snapshot";
import { currentRelays } from "@/lib/relays/current";
import type { TeamKeys } from "@/lib/team/keys";

import { outcomeOf, type TeamLinks } from "./declared-links";
import type { DeclaredSale, Taker } from "./model";
import { pageTaking, type Seats } from "./takers";

/*
 * The sales of the payment pages a payment of the wallet tells (page-sales.ts): each as its link
 * tells it, never as its declaration or its lease does, which its customer may write again.
 */

/**
 * At most this many sales of payment pages are read for one payment: each costs its link's read,
 * and anyone who opens a page can name as many as they want. More, and none of them counts.
 */
export const MAX_PAGE_CLAIMS = 20;

/** A sale as its declaration names it, its mark told (takerResolver). */
type Declared = { author: string; saleKey: Uint8Array; taker: Taker | null };

/** Whether `sale` bears a payment page's mark, and no link the team recorded tells it. */
export function isPageDeclared(sale: Pick<Declared, "author" | "taker">, links: TeamLinks) {
  return sale.taker?.kind === "page" && !links.has(sale.author);
}

/**
 * `read`, a page's sale (of registry identity `author`), as a payment received at `paidAt` paid it.
 */
export function pageDeclaredSale(author: string, read: PageSale, paidAt: number): DeclaredSale {
  const { id, saleKey, page, sale, relays } = read;
  const { fiat, note } = sale;
  return {
    author,
    fiat,
    note,
    taker: { kind: "page", id: page.id },
    key: saleKey,
    link: {
      id,
      saleAuthor: author,
      key: saleKey,
      relays,
      createdAt: sale.startsAt,
      fiat,
      note,
      endsAt: sale.endsAt,
      final: outcomeOf(sale),
      by: { kind: "page", id: page.id, name: page.name },
      page: { id: page.id, paidAt }
    }
  };
}

/** Tells the sale a declaration of a Lightning payment names; null when it is no page's. */
export type PageTeller = (sale: Declared, hash: string) => DeclaredSale | null;

/**
 * What tells the payment pages' sales among those `payments` declare (`hash`, and when the wallet
 * received it). Null without a majority's answer for their links.
 */
export async function pageTeller(
  team: TeamKeys,
  payments: readonly { hash: string; at: number; declared: readonly Declared[] }[],
  seats: Pick<Seats, "pages" | "removed">,
  links: TeamLinks,
  relays: readonly string[] = currentRelays(),
  now: number = nowUnix()
): Promise<PageTeller | null> {
  const claims = new Map<string, PageClaim>();
  const dates = new Map<string, number>();
  for (const { hash, at, declared } of payments) {
    const sales = declared.filter((sale) => isPageDeclared(sale, links));
    if (sales.length > MAX_PAGE_CLAIMS) continue;
    dates.set(hash, at);
    for (const { author, saleKey, taker } of sales) {
      const page = taker?.kind === "page" ? pageTaking(taker.id, at, seats) : null;
      if (page) claims.set(author, { saleKey, page });
    }
  }
  const read = await readPageSales(team, claims, relays);
  if (read === null) return null;
  return ({ author, taker }, hash) => {
    const sale = read.get(author);
    const at = dates.get(hash);
    return sale &&
      at !== undefined &&
      taker?.kind === "page" &&
      taker.id === sale.page.id &&
      pageTaking(taker.id, at, seats) !== null &&
      isPaymentOf(sale, hash, at, now)
      ? pageDeclaredSale(author, sale, at)
      : null;
  };
}
