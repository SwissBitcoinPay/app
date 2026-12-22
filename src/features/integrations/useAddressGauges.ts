import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  isOnchainAvailable,
  LOT_GAUGE_LIVE_LOTS,
  LOT_GAUGE_REFILL_MAX_MS,
  LOT_GAUGE_REFILL_MIN_MS,
  LOT_GAUGE_REFRESH_MS
} from "@/config/onchain";
import { LIVE_SINCE_MARGIN_SECONDS, settled } from "@/features/activity/live";
import { useNowUntil } from "@/features/activity/useNowUntil";
import { watchWhileActive } from "@/features/relays/live-watch";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import {
  integrationFillRunning,
  subscribeIntegrationFill,
  syncIntegrationAddresses
} from "@/features/team/integration-addresses";
import {
  availabilityAt,
  readIntegrationAvailability,
  type Availability,
  type AvailabilityReading
} from "@/features/team/integration-availability";
import { TeamError, openTeam, relayCall } from "@/features/team/owner";
import { nowUnix } from "@/lib/clock";
import { deriveIntegrationKeys } from "@/lib/integrations/keys";
import { logFailure } from "@/lib/log/log";
import { watchRelays } from "@/lib/nostr/pool";
import { RECORD_KIND } from "@/lib/nostr/record";
import { onchainRegistryAddress } from "@/lib/registry/onchain";
import { deriveRegistryKey, integrationSecretKey } from "@/lib/team/keys";

/** What the gauge of an integration's on-chain addresses shows. */
export type AddressGaugeState =
  /** Its first read runs. */
  | { status: "reading" }
  /** Never read: the relays did not answer. */
  | { status: "unread" }
  /** Written by a newer app or server: it cannot be counted. */
  | { status: "newer" }
  | ({
      status: "read";
      /** The last read failed, or the app was away since: the count may have changed. */
      stale: boolean;
      /** Addresses are missing, and a filling runs. */
      filling: boolean;
    } & Availability);

type Readings = {
  /** By integration, as last read; null before the first read. */
  readings: ReadonlyMap<string, AvailabilityReading | "newer"> | null;
  /** Whether that is what the relays hold: "pending" until a read tells, "failed" when it could not. */
  freshness: "pending" | "current" | "failed";
};

const NOT_READ: Readings = { readings: null, freshness: "pending" };

/** The open account's team and its relays; null once it closed. */
function openAccount() {
  try {
    const { team } = openTeam();
    return { team, call: relayCall(team) };
  } catch {
    return null;
  }
}

/**
 * The gauges of `integrations` (their ids, in the order of the list) while "Integrations" shows, by
 * id; null where no on-chain payment is taken. `listed`: whether the list itself was read; a gauge
 * is unread otherwise.
 *
 * Live as "Wallet" is (src/features/activity/live.ts): an event of the relays (a witness, a lease)
 * is never read here, it only asks the read again, every LOT_GAUGE_REFRESH_MS otherwise. A lease
 * ends without any event: the count follows the clock (useNowUntil). The addresses missing are
 * asked of the wallet until none is, for as long as the screen shows.
 */
export function useAddressGauges(
  integrations: readonly string[],
  listed: boolean
): ReadonlyMap<string, AddressGaugeState> | null {
  const focused = useIsFocused();
  const relays = useAccountSettings()?.relays.join(",") ?? "";
  const filling = useSyncExternalStore(subscribeIntegrationFill, integrationFillRunning);
  const [{ readings, freshness }, setLast] = useState<Readings>(NOT_READ);
  const askRead = useRef<(() => void) | null>(null);
  const refilledAt = useRef(Number.NEGATIVE_INFINITY);
  const available = isOnchainAvailable();
  const ids = integrations.join(",");
  const active = available && focused && listed && ids !== "" && relays !== "";

  // Left: what was read is no longer known when the screen shows again.
  useEffect(() => {
    if (focused) return () => setLast(NOT_READ);
  }, [focused]);

  useEffect(() => {
    const account = active ? openAccount() : null;
    if (!account) return;
    const { team, call } = account;
    const keysOf = (id: string) => deriveIntegrationKeys(integrationSecretKey(team, id));
    const holders = ids.split(",").map((id) => ({ id, keys: keysOf(id) }));
    let alive = true;
    // The addresses missing, by lot, and the fillings asked here since they last changed: an address
    // paid while a filling runs is not replaced by it, and a filling may bring nothing.
    let missing = "";
    let tries = 0;
    const refill = (toRenew: readonly number[]) => {
      if (toRenew.join(",") !== missing) {
        missing = toRenew.join(",");
        tries = 0;
      }
      const pause = Math.min(
        LOT_GAUGE_REFILL_MIN_MS * 2 ** Math.max(0, tries - 1),
        LOT_GAUGE_REFILL_MAX_MS
      );
      if (
        toRenew.every((count) => count === 0) ||
        integrationFillRunning() ||
        Date.now() - refilledAt.current < pause
      ) {
        return;
      }
      tries += 1;
      refilledAt.current = Date.now();
      void syncIntegrationAddresses({ again: true });
    };
    // One read at a time; asked while one runs, once more after it: what was asked for may have
    // come after its answers.
    let reading = false;
    let again = false;
    const read = () => {
      if (reading) {
        again = true;
        return;
      }
      reading = true;
      readIntegrationAvailability(team, holders, call)
        .catch((error: unknown) => {
          // The account closed meanwhile: nothing to tell.
          if (!(error instanceof TeamError)) {
            logFailure("Reading the integrations' on-chain addresses failed", error);
          }
          return null;
        })
        .then((next) => {
          reading = false;
          if (!alive) return;
          if (next) {
            setLast({ readings: next, freshness: "current" });
            const now = nowUnix();
            refill(
              [...next.values()].map((lot) =>
                lot === "newer" ? 0 : availabilityAt(lot, now).toRenew
              )
            );
          } else {
            setLast((last) => ({ ...last, freshness: "failed" }));
          }
          if (again) {
            again = false;
            read();
          }
        });
    };
    read();
    const soon = settled(read);
    askRead.current = soon.request;
    const timer = setInterval(read, LOT_GAUGE_REFRESH_MS);
    const stopFill = subscribeIntegrationFill(soon.request);
    let started = false;
    const stopWatch = watchWhileActive(() => {
      // Back from the background, where nothing was followed.
      if (started) {
        setLast((last) => ({ ...last, freshness: "pending" }));
        read();
      }
      started = true;
      return watchRelays(
        {
          kinds: [RECORD_KIND],
          authors: holders.map(({ keys }) => keys.seen.nostr.publicKey),
          since: nowUnix() - LIVE_SINCE_MARGIN_SECONDS
        },
        {
          ...call,
          authKey: holders.map(
            ({ id }) =>
              () =>
                keysOf(id).seen.nostr.secretKey
          )
        },
        soon.request
      );
    });
    return () => {
      alive = false;
      askRead.current = null;
      soon.cancel();
      clearInterval(timer);
      stopFill();
      stopWatch();
    };
  }, [active, ids, relays]);

  // The leases of the first lots, each at the places of its addresses.
  const watched = integrations
    .slice(0, LOT_GAUGE_LIVE_LOTS)
    .flatMap((id) => {
      const lot = readings?.get(id);
      return lot && lot !== "newer" && lot.addresses.length > 0 ? lot.addresses.join(",") : [];
    })
    .join(";");
  useEffect(() => {
    const account = active && watched ? openAccount() : null;
    if (!account) return;
    const { team, call } = account;
    const registryKey = deriveRegistryKey(team);
    const lots = watched
      .split(";")
      .map((lot) => lot.split(",").map((address) => onchainRegistryAddress(registryKey, address)));
    return watchWhileActive(() => {
      const stops = lots.map((places) =>
        watchRelays(
          { kinds: [RECORD_KIND], "#d": places, since: nowUnix() - LIVE_SINCE_MARGIN_SECONDS },
          { relays: call.relays, timeoutMs: call.timeoutMs, channel: "anonymous" },
          () => askRead.current?.()
        )
      );
      return () => stops.forEach((stop) => stop());
    });
  }, [active, watched, relays]);

  const now = useNowUntil((at) => {
    const changes = [...(readings?.values() ?? [])].flatMap((lot) =>
      lot === "newer" ? [] : (availabilityAt(lot, at).nextChangeAt ?? [])
    );
    return changes.length > 0 ? Math.min(...changes) : null;
  });

  if (!available) return null;
  const stateOf = (id: string): AddressGaugeState => {
    if (!listed) return { status: "unread" };
    const lot = readings?.get(id);
    if (!lot) return { status: freshness === "failed" ? "unread" : "reading" };
    if (lot === "newer") return { status: "newer" };
    const count = availabilityAt(lot, now);
    return {
      status: "read",
      ...count,
      stale: freshness !== "current",
      filling: filling && count.toRenew > 0
    };
  };
  return new Map(integrations.map((id) => [id, stateOf(id)]));
}
