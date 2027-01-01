import {
  INTEGRATION_LOT_SIZE,
  LEASE_CLOCK_TOLERANCE_SECONDS,
  LEASE_LOOKBACK_SECONDS
} from "@/config/onchain";
import { getBreezNetwork } from "@/lib/breez/config";
import { nowUnix } from "@/lib/clock";
import type { IntegrationKeys } from "@/lib/integrations/keys";
import { fetchIntegrationLots } from "@/lib/integrations/onchain-lot";
import type { RelayCall } from "@/lib/nostr/pool";
import { addressHrp } from "@/lib/onchain/address";
import { fetchPageLots } from "@/lib/payment-link/page-lot";
import { ownerLeasesOf } from "@/lib/registry/onchain";
import { deriveRegistryKey, deriveRegistryReader, type TeamKeys } from "@/lib/team/keys";

import { fetchLotWitnesses } from "./integration-addresses";
import { pageKeysOf } from "./payment-pages";

/*
 * How many addresses of an integration's lot its next orders can take ("Integrations"), as its
 * servers count them (checkout-spec SPEC.md §31): the addresses of the lot that no witness names
 * and that no lease holds. Read on the account's relays alone, never from an explorer: an address
 * paid that no server saw yet counts as available until one tries it.
 */

/** What a read tells of an integration's lot, to be counted at any time (availabilityAt). */
export type AvailabilityReading = {
  /** The addresses of the lot no witness names: those its orders lease. */
  addresses: string[];
  /** When each lease holding one of them ends (Unix seconds). */
  holds: number[];
};

/** The addresses of a lot, shared between the three. */
export type Availability = {
  /** Free for a new order. */
  available: number;
  /** Held by the order that leased it. */
  inUse: number;
  /** Paid, or never given yet: what the next filling replaces. */
  toRenew: number;
  /** When the next of those held is free again (Unix seconds), null when none is held. */
  nextChangeAt: number | null;
};

/** `reading`, counted at `now` (Unix seconds): a lease ends without any event. */
export function availabilityAt(
  { addresses, holds }: AvailabilityReading,
  now: number,
  /** The addresses of a full lot. */
  size: number = INTEGRATION_LOT_SIZE
): Availability {
  // Held within the servers' clock tolerance, its last second included.
  const freeAt = holds
    .map((end) => end + LEASE_CLOCK_TOLERANCE_SECONDS + 1)
    .filter((at) => at > now);
  return {
    available: addresses.length - freeAt.length,
    inUse: freeAt.length,
    toRenew: size - addresses.length,
    nextChangeAt: freeAt.length > 0 ? Math.min(...freeAt) : null
  };
}

/**
 * The lots of `integrations` by id, read on `call`'s relays (the owner's: `call.authKey` is the
 * team's): "newer" for one with a lot, a witness or a lease of a newer format, which cannot be
 * counted. Null when fewer than a majority of the relays answered one of the reads.
 */
export async function readIntegrationAvailability(
  team: TeamKeys,
  integrations: readonly { id: string; keys: IntegrationKeys }[],
  call: RelayCall,
  now: number = nowUnix()
): Promise<Map<string, AvailabilityReading | "newer"> | null> {
  const network = getBreezNetwork();
  const states = await fetchIntegrationLots(team, integrations, network, call);
  if (!states) return null;
  const read = await fetchLotWitnesses(integrations, states, call, now);
  if (!read) return null;
  const paid = new Set(
    read.witnesses.map(({ integration, address }) => `${integration}:${address}`)
  );
  const lots = integrations.map(({ id }) => {
    const state = states.get(id);
    const addresses = (state?.lot?.addresses ?? []).filter(
      (address) => !paid.has(`${id}:${address}`)
    );
    return { id, addresses, newer: state?.newer || read.newer.has(id) };
  });
  return readHolds(team, lots, call, now);
}

/**
 * The lots of the payment pages `ids`, as readIntegrationAvailability reads the integrations'. An
 * address paid counts until the filling asks the explorer (page-addresses.ts).
 */
export async function readPageAvailability(
  team: TeamKeys,
  ids: readonly string[],
  call: RelayCall,
  now: number = nowUnix()
): Promise<Map<string, AvailabilityReading | "newer"> | null> {
  const pages = ids.map((id) => ({ id, keys: pageKeysOf(team, id) }));
  const states = await fetchPageLots(team, pages, getBreezNetwork(), call);
  if (!states) return null;
  const lots = [...states].map(([id, { newest, newer }]) => ({
    id,
    addresses: newest?.value.addresses ?? [],
    newer
  }));
  return readHolds(team, lots, call, now);
}

/** What a read of `lots` tells once their leases are read. */
async function readHolds(
  team: TeamKeys,
  lots: readonly { id: string; addresses: string[]; newer: boolean }[],
  call: RelayCall,
  now: number
): Promise<Map<string, AvailabilityReading | "newer"> | null> {
  const leases = await ownerLeasesOf(
    { key: deriveRegistryKey(team), reader: deriveRegistryReader(team) },
    lots.flatMap(({ addresses, newer }) => (newer ? [] : addresses)),
    addressHrp(getBreezNetwork()),
    { relays: call.relays, timeoutMs: call.timeoutMs, since: now - LEASE_LOOKBACK_SECONDS }
  );
  if (!leases) return null;
  return new Map(
    lots.map(({ id, addresses, newer }): [string, AvailabilityReading | "newer"] => {
      const found = addresses.flatMap((address) => leases.get(address) ?? []);
      if (newer || found.some((leased) => leased.newer)) return [id, "newer"];
      return [id, { addresses, holds: found.flatMap(({ heldUntil }) => heldUntil ?? []) }];
    })
  );
}
