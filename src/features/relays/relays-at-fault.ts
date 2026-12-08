import { RELAYS_ANSWERED_WITHIN_MS } from "@/config/relays";
import { relaysAnswering } from "@/lib/nostr/relay";

/**
 * Whether a write fewer than a majority of the relays confirmed is the relays' fault, not the
 * connection's: a relay answered this device within RELAYS_ANSWERED_WITHIN_MS (relaysAnswering),
 * so it is online. The message then says the relays did not confirm and where to check them
 * ("Settings › Network"), rather than "check your internet connection", which stays offline.
 */
export function relaysAtFault(): boolean {
  return relaysAnswering(RELAYS_ANSWERED_WITHIN_MS);
}
