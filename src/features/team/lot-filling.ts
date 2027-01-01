import { INTEGRATION_LOT_PUBLISH_EVERY } from "@/config/onchain";
import { majority } from "@/config/registry";
import { withAccountWallet } from "@/features/account/background-wallet";
import { getAccountWalletId, subscribeAccount } from "@/features/account/session";
import { newDepositAddress } from "@/lib/breez/wallet";
import { logFailure } from "@/lib/log/log";
import type { NostrEvent } from "@/lib/nostr/event";
import { publishToRelays, type RelayCall } from "@/lib/nostr/pool";
import { nowUnix } from "@/lib/rates/snapshot";
import type { TeamKeys } from "@/lib/team/keys";

import { TeamError, teamMovedFrom } from "./owner";
import { giveMissingCopies } from "./repairs";

/*
 * What the fillings of the integrations' lots of on-chain addresses (integration-addresses.ts) and
 * of the payment pages' (page-addresses.ts) have in common: one filling at a time, and the lots
 * read by it filled up with new addresses of the wallet, published as they fill.
 */

export type Filling = {
  /**
   * Fills the lots up again, in the background. `again` (one just created): a filling running read
   * the roster before it, so another follows that one, rather than sharing it. `now`: Unix seconds
   * (the lots' dates). Never rejects.
   */
  sync: (options?: { again?: boolean; now?: () => number }) => Promise<void>;
  /** Whether a filling runs. */
  isRunning: () => boolean;
  /**
   * Calls `listener` when a filling starts, publishes a copy of a lot, and ends; returns the
   * unsubscribe function.
   */
  subscribe: (listener: () => void) => () => void;
};

/**
 * A filling: it gives the account's relays it reads and writes as soon as it knows them (`on`), and
 * tells each copy of a lot it published (`notify`).
 */
export type Fill = (
  now: () => number,
  notify: () => void,
  on: (relays: readonly string[]) => void
) => Promise<void>;

/** The fillings `fill` makes, one at a time. `whose`, for the log: "the integrations'". */
export function fillingOf(whose: string, fill: Fill): Filling {
  /** The filling running: a second login or unlock meanwhile shares it. */
  let running: Promise<void> | null = null;
  /** The filling that follows the one running (`again`), shared by every call asking for one. */
  let following: Promise<void> | null = null;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };

  const run = async (now: () => number) => {
    const read: { relays: readonly string[] | null } = { relays: null };
    try {
      await fill(now, notify, (relays) => {
        read.relays = relays;
      });
    } catch (error) {
      // No account open (locked meanwhile), or its sign-up not done: nothing to fill.
      if (!(error instanceof TeamError)) {
        logFailure(`Filling ${whose} on-chain addresses failed`, error);
      }
    }
    // The account changed its relays meanwhile (owner.ts moveTeam): what this filling read, gave
    // and published was on the list left. Another one follows, on the new list.
    if (read.relays && teamMovedFrom(read.relays)) void sync({ again: true, now });
  };

  const sync: Filling["sync"] = ({ again = false, now = nowUnix } = {}) => {
    const current = running;
    if (again && current) {
      following ??= current
        .catch(() => undefined)
        .then(() => {
          following = null;
          return sync({ now });
        });
      return following;
    }
    if (!running) {
      running = run(now).finally(() => {
        running = null;
        notify();
      });
      notify();
    }
    return running;
  };

  return {
    sync,
    isRunning: () => running !== null,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }
  };
}

/** A lot to fill, as read. */
export type LotToFill = {
  lot: { addresses: readonly string[]; updatedAt: number } | null;
  /** The event of `lot`, and the date of the copy each relay that answered holds (null: none). */
  event: NostrEvent | null;
  copies: ReadonlyMap<string, number | null>;
  /** The addresses of `lot` it keeps (none of them paid), in their order. */
  left: readonly string[];
  /** The lot of `addresses`, dated `updatedAt`, signed. */
  eventOf: (addresses: string[], updatedAt: number) => NostrEvent;
};

type Plan = LotToFill & {
  /** The lot as read, given to the relays that lack it (repair): once. */
  repairing: Promise<void> | null;
  fresh: string[];
  /** The last copy this filling published, and whether a majority of the relays took it. */
  sent: { addresses: string[]; updatedAt: number; held: boolean } | null;
  /** Its copies being published, one after the other: each strictly newer than the one before. */
  publishing: Promise<void>;
};

/**
 * By team (its public key), the addresses of the lots this launch published that no majority of the
 * relays took: a read of a majority may miss such a copy, and its addresses are never given to
 * another lot all the same (`given`).
 */
const unheld = new Map<string, Set<string>>();

// Another account (or none): its lots are read again from the relays.
subscribeAccount(() => unheld.clear());

/**
 * Fills `lots` up to `size` addresses each, none of `known` (every address a lot holds or saw paid:
 * one the wallet hands out again is never given twice), and publishes those that change; the others
 * go, as read, to the relays of `call` that lack them. Resolves with the addresses the lots hold.
 */
export async function fillLots(
  team: TeamKeys,
  lots: readonly LotToFill[],
  {
    size,
    known,
    call,
    now,
    notify,
    whose
  }: {
    size: number;
    known: readonly string[];
    call: RelayCall;
    now: () => number;
    notify: () => void;
    /** For the log, as fillingOf's. */
    whose: string;
  }
): Promise<string[]> {
  const plans: Plan[] = lots.map((lot) => ({
    ...lot,
    repairing: null,
    fresh: [],
    sent: null,
    publishing: Promise.resolve()
  }));
  const lastUpdate = (plan: Plan) => Math.max(plan.lot?.updatedAt ?? 0, plan.sent?.updatedAt ?? 0);
  // A copy of the lot as it is now, after those already on their way. One a newer copy replaced
  // while it waited (a slow relay holds the one before for up to its timeout) is not published:
  // the newer one carries all its addresses, and every copy counts against the relays' limits.
  const publish = (plan: Plan, updatedAt: number) => {
    const sent = { addresses: [...plan.left, ...plan.fresh], updatedAt, held: false };
    plan.sent = sent;
    plan.publishing = plan.publishing
      .then(async () => {
        if (plan.sent !== sent) return;
        const event = plan.eventOf(sent.addresses, updatedAt);
        const took = await publishToRelays(event, call, { quorum: "majority" });
        sent.held = took.length >= majority(call.relays.length);
        // Held: its addresses are on a majority now, which any later read meets.
        const set = unheld.get(team.publicKey) ?? new Set<string>();
        for (const address of sent.addresses) {
          if (sent.held) set.delete(address);
          else set.add(address);
        }
        unheld.set(team.publicKey, set);
        notify();
      })
      .catch((error: unknown) => {
        // The account closed meanwhile (its team keys wiped): nothing more is published.
        logFailure(`Publishing ${whose} on-chain addresses failed`, error);
      });
  };
  // A lot left as it is, as read, to the relays of the list that lack it: never the wallet, never
  // a new address.
  const repair = (plan: Plan) => {
    if (plan.repairing || !plan.event) return;
    plan.repairing = giveMissingCopies(plan.event, plan.copies, call).then((held) => {
      // Given again at the next login or unlock.
      if (!held) logFailure(`No majority of the relays took ${whose} on-chain addresses`);
    });
  };
  // A full lot none of whose addresses was paid stays as it is: given at once, while the wallet
  // fills the others.
  for (const plan of plans) if (plan.left.length >= size) repair(plan);
  if (plans.some((plan) => plan.left.length < size)) {
    const given = new Set<string>([...known, ...(unheld.get(team.publicKey) ?? [])]);
    await withAccountWallet(Number.POSITIVE_INFINITY, async (walletId, own) => {
      // The emptiest first: a busy shop's lot before a full one's last address.
      const order = [...plans].sort((a, b) => a.left.length - b.left.length);
      for (const plan of order) {
        while (plan.left.length + plan.fresh.length < size) {
          // The account closed, a wallet screen took the connection, or the account's deletion
          // asks for it: what was obtained is given, the rest at the next login or unlock.
          if (getAccountWalletId() !== walletId || !own()) return;
          const address = await newDepositAddress(walletId);
          // An address handed out again (to this lot or another one, paid or not): the
          // wallet gives no new one now; asking on would never end (no time limit). The rest at
          // the next login or unlock.
          if (given.has(address)) return;
          given.add(address);
          plan.fresh.push(address);
          // Its orders take on-chain payments before the lot is full:
          // the new addresses, every INTEGRATION_LOT_PUBLISH_EVERY, never twice in one second
          // (each copy dated now, strictly after the one before).
          const sentFresh = plan.sent ? plan.sent.addresses.length - plan.left.length : 0;
          const time = now();
          if (
            plan.fresh.length - sentFresh >= INTEGRATION_LOT_PUBLISH_EVERY &&
            time > lastUpdate(plan)
          ) {
            publish(plan, time);
          }
        }
      }
    }).catch((error: unknown) => {
      // Offline, no API key, the wallet failing: the lots get what was obtained.
      logFailure(`Getting ${whose} on-chain addresses failed`, error);
    });
  }
  await Promise.all(
    plans.map(async (plan) => {
      await plan.publishing;
      const addresses = [...plan.left, ...plan.fresh];
      // Already on a majority of the relays as it is (a copy published while it filled), or
      // unchanged: a copy published that no majority took is published again.
      const same = plan.sent?.held ? plan.sent.addresses : plan.sent ? null : plan.lot?.addresses;
      if (same && addresses.join() === same.join()) {
        // Left as it is, as read: to the relays that lack it.
        if (!plan.sent) repair(plan);
        await plan.repairing;
        return;
      }
      if (addresses.length === 0 && !plan.lot) return;
      publish(plan, Math.max(now(), lastUpdate(plan) + 1));
      await plan.publishing;
    })
  );
  return plans.flatMap((plan) => [...plan.left, ...plan.fresh]);
}
