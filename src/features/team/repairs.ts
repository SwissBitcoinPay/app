import { logFailure } from "@/lib/log/log";
import type { NostrEvent } from "@/lib/nostr/event";
import { publishAgain, publishCopies, type RelayCall } from "@/lib/nostr/pool";

/*
 * The team's sync (syncTeamChannels, owner.ts) gives the relays that lack a record of the team (a
 * channel up to date, a seat's record, an export grant) the copy a majority gave, as it is. Such a
 * repair decides nothing: it is published once the team's lock is left. A relay that stays connected
 * without answering, or one slow to write (19 to 42 s seen), would otherwise hold every
 * change of the team (an invitation made just after unlocking the app) up to its timeout.
 *
 * Out of the lock, a repair never undoes a change made meanwhile: its copy keeps its date, and a
 * newer record at its address (a removal) replaces it on a relay, or makes the relay refuse it.
 *
 * The fillings of the lots of on-chain addresses (integration-addresses.ts, owner-addresses.ts)
 * give a lot they leave as it is to the relays that lack it the same way (giveMissingCopies).
 */

/** A record to give again, as it is, to the relays of `call` that lack it. */
export type Repair = { event: NostrEvent; call: RelayCall };

/**
 * Publishes `repairs`, all at once, each to its relays (until a majority of them took it, the
 * others in the background): a relay that never answers costs the sync one timeout, not one per
 * batch of repairs (every member's channel lacks on it). All at once, as each member's channel was
 * given before: the calls share each relay's connection (relay.ts), none opens one of its own.
 * Never rejects: a relay still lacking one gets it at the next sync.
 */
export async function publishRepairs(repairs: readonly Repair[]): Promise<void> {
  const outcomes = await Promise.allSettled(
    repairs.map(async ({ event, call }) => publishAgain(event, call, { quorum: "majority" }))
  );
  const failed = outcomes.find((outcome) => outcome.status === "rejected");
  // The account closed meanwhile (its team keys wiped): at the next sync. Told once.
  if (failed) logFailure("Repairing the team's records failed", failed.reason);
}

/**
 * Gives `event`, the newest copy of a record a majority of `call.relays` gave, as it is, to those
 * of them not known to hold it: `copies` (newestRecord) has, by relay that answered, the date of
 * the newest copy it holds; a relay that did not answer, that holds none, or that holds an older
 * one gets it. A relay that holds a newer one keeps it (publishCopies, publishAgain): never written
 * over. For a lot of on-chain addresses an earlier change of relays left behind
 * (integration-addresses.ts, owner-addresses.ts): its readers stop at a majority of the list.
 * Resolves with whether a majority of `call.relays` holds it, the others taking it in the
 * background; true at once, nothing published, when every one of them holds it. Never rejects.
 */
export async function giveMissingCopies(
  event: NostrEvent,
  copies: ReadonlyMap<string, number | null>,
  call: RelayCall
): Promise<boolean> {
  const list = [...new Set(call.relays)];
  const holding = list.filter((relay) => (copies.get(relay) ?? -1) >= event.created_at);
  if (holding.length === list.length) return true;
  return (await publishCopies([event], call, list, new Map([[event.id, holding]]))) === 1;
}
