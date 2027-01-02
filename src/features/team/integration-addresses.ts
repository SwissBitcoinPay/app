import { INTEGRATION_LOT_SIZE, isOnchainAvailable } from "@/config/onchain";
import { whenAccountSynced } from "@/features/account/session";
import { getBreezNetwork } from "@/lib/breez/config";
import { deriveIntegrationKeys, type IntegrationKeys } from "@/lib/integrations/keys";
import {
  INTEGRATION_LOT_VERSION,
  fetchIntegrationLots,
  integrationLotEvent,
  type IntegrationLotState
} from "@/lib/integrations/onchain-lot";
import { fetchWitnesses, type WitnessesRead } from "@/lib/integrations/onchain-witness";
import type { RelayCall } from "@/lib/nostr/pool";
import { addressHrp } from "@/lib/onchain/address";
import { integrationSecretKey } from "@/lib/team/keys";

import { fillLots, fillingOf } from "./lot-filling";
import { openTeam, relayCall } from "./owner";
import { readRoster } from "./roster";

/*
 * The owner's side of the integrations' lots of on-chain addresses
 * (src/lib/integrations/onchain-lot.ts, checkout-spec SPEC.md §31): when the owner logs in or
 * unlocks, as for the employees' lots (owner-addresses.ts), and once an integration is created
 * (its lot is empty until then), and while "Integrations" shows, as addresses are found missing
 * (useAddressGauges), each integration's lot loses the addresses
 * its servers saw paid and is filled up again to INTEGRATION_LOT_SIZE with new addresses of the
 * wallet, connected for that in the background, then disconnected. The lot is published as it
 * fills, every INTEGRATION_LOT_PUBLISH_EVERY new addresses, and once more at the end. Whatever
 * "On-chain payments" says: that setting is the point of sale's, an integration takes on-chain
 * payments in any case, as the invoices do.
 *
 * As an employee's device tells the owner the addresses of its lot it used (src/lib/team/
 * onchain-lot.ts), an integration's servers tell it which were paid: each transaction they see
 * paying an address of the lot is a witness (src/lib/integrations/onchain-witness.ts), one record
 * per address and transaction, so that two servers writing at once lose none. The owner never asks
 * an explorer here. An address paid that no witness names yet stays: a server finds it paid when it
 * tries to lease it, skips it and writes its witness, and the next filling takes it out.
 *
 * No time limit: the wallet gives the addresses missing, one after the
 * other, for as long as it takes, while the account stays open.
 *
 * A server reads the lot on the relays its channel names, until a majority of them answered
 * (SPEC.md §31): a lot left as it is (none of its addresses paid, the wallet giving none) is
 * given, as it is, to the relays of the account's list that do not hold it (giveMissingCopies,
 * repairs.ts), a full one at once, without waiting for the wallet: a relay added to the list, or
 * one that lost it. A change of relays copies the lots before the channels name the new list
 * (owner.ts moveTeam); this repairs an account whose change left them behind, and a filling the
 * change met while it ran is followed by another, on the new list.
 */

/**
 * How far before a lot's last update the witnesses of its integration are read: one made while the
 * owner's previous filling ran, or by a server whose clock is behind.
 */
export const WITNESS_LOT_LOOKBACK_SECONDS = 7 * 24 * 3600;

/**
 * The witnesses of `integrations` since the oldest update of their lots (`states`, as read): every
 * address they name was paid. Null when fewer than a majority of the relays answered.
 */
export function fetchLotWitnesses(
  integrations: readonly { id: string; keys: IntegrationKeys }[],
  states: ReadonlyMap<string, IntegrationLotState>,
  call: RelayCall,
  now: number
): Promise<WitnessesRead | null> {
  const updates = integrations.flatMap(({ id }) => states.get(id)?.lot?.updatedAt ?? []);
  const since = updates.length === 0 ? now : Math.min(...updates);
  return fetchWitnesses(
    integrations,
    addressHrp(getBreezNetwork()),
    since - WITNESS_LOT_LOOKBACK_SECONDS,
    { relays: call.relays, channel: "account", timeoutMs: call.timeoutMs }
  );
}

const WHOSE = "the integrations'";

const filling = fillingOf(WHOSE, async (now, notify, on) => {
  if (!isOnchainAvailable()) return;
  await whenAccountSynced();
  const { team } = openTeam();
  const call = relayCall(team);
  on(call.relays);
  const roster = await readRoster(team, call.relays);
  if (roster.status === "unread") return;
  const integrations = roster.roster.integrations.map(({ id }) => ({
    id,
    keys: deriveIntegrationKeys(integrationSecretKey(team, id))
  }));
  if (integrations.length === 0) return;
  const network = getBreezNetwork();
  const states = await fetchIntegrationLots(team, integrations, network, call);
  if (!states) return;
  // A lot of a newer format (a newer app of the owner's) is left as it is.
  const held = integrations.filter(({ id }) => !states.get(id)?.newer);
  const read = await fetchLotWitnesses(held, states, call, now());
  // Without a majority's answer, a witness may be missing: a paid address would stay.
  if (!read) return;
  const paid = new Map<string, Set<string>>();
  for (const { integration, address } of read.witnesses) {
    paid.set(integration, (paid.get(integration) ?? new Set()).add(address));
  }
  const lots = held.map(({ id, keys }) => {
    const lot = states.get(id)?.lot ?? null;
    const used = paid.get(id) ?? new Set<string>();
    return {
      lot,
      event: states.get(id)?.event ?? null,
      copies: states.get(id)?.copies ?? new Map(),
      left: (lot?.addresses ?? []).filter((address) => !used.has(address)),
      eventOf: (addresses: string[], updatedAt: number) =>
        integrationLotEvent(team, keys, {
          version: INTEGRATION_LOT_VERSION,
          addresses,
          updatedAt
        })
    };
  });
  // Every address a lot holds (a lot of a newer format's last copy read too) or its servers saw
  // paid.
  const known = [
    ...[...states.values()].flatMap(({ lot }) => lot?.addresses ?? []),
    ...read.witnesses.map(({ address }) => address)
  ];
  await fillLots(team, lots, {
    size: INTEGRATION_LOT_SIZE,
    known,
    call,
    now,
    notify,
    whose: WHOSE
  });
});

/**
 * Fills the integrations' lots up again (at the owner's login or unlock, or from "Integrations"),
 * in the background; `again`: an integration was just created.
 */
export const syncIntegrationAddresses = filling.sync;
export const integrationFillRunning = filling.isRunning;
export const subscribeIntegrationFill = filling.subscribe;
