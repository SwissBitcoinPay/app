import { PAGE_LOT_SIZE, isOnchainAvailable } from "@/config/onchain";
import { whenAccountSynced } from "@/features/account/session";
import { readDepositsOf } from "@/features/activity/read-deposits";
import { ensureVouchers } from "@/features/domain-proof/proof";
import { getBreezNetwork } from "@/lib/breez/config";
import { fetchPageLots, pageLotEvent } from "@/lib/payment-link/page-lot";
import { deriveIssueKey } from "@/lib/team/keys";
import { issueTag } from "@/lib/team/onchain-lot";

import { fillLots, fillingOf, type Fill, type Filling } from "./lot-filling";
import { openTeam, relayCall } from "./owner";
import { pageKeysOf } from "./payment-pages";
import { readRoster } from "./roster";

/*
 * The owner's side of the payment pages' lots of on-chain addresses
 * (src/lib/payment-link/page-lot.ts): when the owner logs in or unlocks, once a page is created,
 * once a deposit is attributed to a page, and while "Integrations" shows, each page's lot loses its
 * addresses paid and is filled up again to PAGE_LOT_SIZE with new addresses of the wallet, as an
 * integration's (integration-addresses.ts), each with the owner's tag (issueTag) and its voucher.
 * Whatever "On-chain payments" says, as for the integrations.
 *
 * No server tells which addresses were paid: the wallet's deposits do, as "Wallet" read them
 * (read-deposits.ts). The explorer is never asked here: a sale that ended unpaid received nothing,
 * and another one takes its address. One paid whose deposit was not read yet stays meanwhile: a
 * payer's page asks the explorer before it leases an address.
 */

const WHOSE = "the payment pages'";

const fillPageLots: Fill = async (now, notify, on) => {
  if (!isOnchainAvailable()) return;
  await whenAccountSynced();
  const { team } = openTeam();
  const call = relayCall(team);
  on(call.relays);
  const roster = await readRoster(team, call.relays);
  if (roster.status === "unread") return;
  const pages = roster.roster.pages.map(({ id }) => ({ id, keys: pageKeysOf(team, id) }));
  if (pages.length === 0) return;
  const network = getBreezNetwork();
  const states = await fetchPageLots(team, pages, network, call);
  if (!states) return;
  const known = [...states.values()].flatMap(({ newest }) => newest?.value.addresses ?? []);
  // A lot of a newer format (a newer app of the owner's) is left as it is.
  const held = pages.filter(({ id }) => !states.get(id)?.newer);
  const paid = new Set(
    [...(await readDepositsOf(team)).values()].flatMap((read) => read.addresses)
  );
  const issueKey = deriveIssueKey(team);
  const lots = held.map(({ id, keys }) => {
    const { newest = null, copies = new Map() } = states.get(id) ?? {};
    const left = (newest?.value.addresses ?? []).filter((address) => !paid.has(address));
    const anyPaid = newest?.value.paid || left.length < (newest?.value.addresses.length ?? 0);
    return {
      lot: newest?.value ?? null,
      event: newest?.event ?? null,
      copies,
      left,
      eventOf: (addresses: string[], updatedAt: number) =>
        pageLotEvent(team, keys, {
          addresses,
          tags: addresses.map((address) => issueTag(issueKey, id, address)),
          ...(anyPaid ? { paid: true } : {}),
          updatedAt
        })
    };
  });
  const options = { size: PAGE_LOT_SIZE, known, call, now, notify, whose: WHOSE };
  // A payer's page shows the business's domain only for an address the owner vouched for.
  await ensureVouchers(await fillLots(team, lots, options));
};

let filling: Filling | null = null;

/** Made at its first use: owner.ts, which lot-filling.ts imports, leads back here. */
function pageFilling(): Filling {
  return (filling ??= fillingOf(WHOSE, fillPageLots));
}

/**
 * Fills the payment pages' lots up again, in the background, without their addresses paid (at the
 * owner's login or unlock, from "Integrations", or after a deposit attributed to a page); `again`:
 * a page was just created.
 */
export function syncPageLots(options?: Parameters<Filling["sync"]>[0]): Promise<void> {
  return pageFilling().sync(options);
}

/** Whether a filling runs. */
export function pageFillRunning(): boolean {
  return pageFilling().isRunning();
}

/** As subscribeIntegrationFill (integration-addresses.ts). */
export function subscribePageFill(listener: () => void): () => void {
  return pageFilling().subscribe(listener);
}
