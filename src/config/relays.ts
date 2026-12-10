/**
 * The relays a device starts with, until its user chooses others ("Advanced settings" before the
 * sign-in, "Nostr relays" in the settings). Only a starting value: the
 * list in force is the device's (src/lib/relays/), which the owner's account and the employees'
 * channels carry, and which can replace every one of these, down to a single relay of the
 * business's own. Nothing else of the app uses this list.
 *
 * Public relays, free, with no published retention policy (no `retention` in their NIP-11
 * document): nothing guarantees they keep an event, nor that they delete one (NIP-09 deletion
 * requests are best effort). Each one, as measured:
 * - free and open to writes from a new key (no payment, web of trust, whitelist, NIP-05, proof of
 *   work nor country filter), and holding kind 30078 events (NIP-78) dated over a year back (an
 *   event's date is its author's: it does not prove a year kept);
 * - takes a record dated 400 days back, nostr.mom aside (45 days, not 60), and serves it: what a
 *   change of relays copies keeps its date;
 * - takes a 55 KB record (the app's largest, src/lib/media/image.ts) and serves it unchanged to an
 *   anonymous reader;
 * - behaves as src/lib/nostr/ expects of strfry, which they all run (nos.lol, nostr.mom,
 *   relay.primal.net and nostr.hifish.org 1.1.3, relay.qstr.app 1.0.4; relay.routstr.com 1.1.0 and
 *   nostr.sathoarder.com 0.9.6, each with later commits): an older version
 *   of a record refused with "replaced:", of two in one second the lower id kept, an event dated
 *   600 s ahead taken, a NIP-09 deletion honoured; and sends 100 events of a filter or more
 *   (PAGE_FLOOR);
 * - confirmed writes within 8 s: relay.nostr.net and relay.coinos.io 23 or 24 of 24 tries over
 *   2 hours, and 12 of 12 over 10 minutes; nos.lol 36 of 36, nostr.mom 24 of 24, in windows of
 *   8 minutes over 70 minutes; nostr.sathoarder.com, relay.routstr.com, relay.qstr.app,
 *   relay.primal.net and nostr.hifish.org 48 of 48, in two series of windows of 8 minutes over
 *   67 minutes each.
 * nostr.sathoarder.com publishes no `limitation` in its NIP-11 document.
 * Operators and networks (the autonomous system of each address): relay.nostr.net,
 * relay.coinos.io and relay.primal.net behind Cloudflare; nos.lol and nostr.mom run by one
 * operator (the same NIP-11 `pubkey`), on one network (Hetzner); nostr.sathoarder.com,
 * relay.routstr.com, relay.qstr.app and nostr.hifish.org each on a network of its own (velia.net,
 * Privex, Contabo, Init7), none behind Cloudflare by its headers; the operators of
 * nostr.sathoarder.com and relay.qstr.app not established, nostr.hifish.org run by one person
 * under a pseudonym. An outage of Cloudflare
 * leaves six relays of nine, for a majority of five; Cloudflare and the operator of nos.lol and
 * nostr.mom out together leave four, fewer than a majority.
 * A relay that fails one of these (writes not confirmed in time, connections refused, events
 * deleted after a while or kept in memory only, every version of a record kept, a new key's
 * writes or kind 30078 refused, a payment asked) is not made a default.
 * The list only applies to new accounts and devices: an account keeps the list of its settings,
 * which its owner changes in "Nostr relays", where a relay sattle.me retired is replaced by itself
 * (RETIRED_RELAYS), and which becomes this one by itself when it is FORMER_DEFAULT_RELAYS exactly.
 *
 * The journal "Contact support" deposits goes to this list, whatever the device's
 * (src/features/support/deposit.ts): support's reader reads this declaration in git, at the
 * version or commit the mail names (scripts/support-journal.mjs, `relaysAt`). Keep it here, a
 * literal list of strings, one per line or all on its line (support-journal.test.ts).
 */
export const DEFAULT_RELAYS: readonly string[] = [
  "wss://relay.nostr.net",
  "wss://nos.lol",
  "wss://relay.coinos.io",
  "wss://nostr.mom",
  "wss://nostr.sathoarder.com",
  "wss://relay.routstr.com",
  "wss://relay.qstr.app",
  "wss://relay.primal.net",
  "wss://nostr.hifish.org"
];

/**
 * The default list of the versions before: where the accounts and devices those versions started
 * hold their records. DEFAULT_RELAYS keeps four of its relays, a majority of it, and leaves
 * nostr-01.yakihonne.com out (the slowest to answer: 1.2 s to connect, 0.3 to 0.5 s an operation),
 * which stays a relay like any other where a list holds it (relays-retired.test.ts). A list that is
 * exactly this one, never changed by its owner, becomes DEFAULT_RELAYS by itself at the next
 * opening of its account on one of the owner's devices (updatedRelays, src/lib/relays/retired.ts);
 * the same relays chosen by the merchant are saved in another order, which stays (chosenRelays).
 * Until an account moved, its backup is on a majority of this list only, which a majority of
 * DEFAULT_RELAYS does not hold: a sign-in on a device without a list of its own waits for a
 * majority of both (src/features/account/session.ts). Never a retired relay; keep it for as long as
 * an account may still hold it.
 */
export const FORMER_DEFAULT_RELAYS: readonly string[] = [
  "wss://relay.nostr.net",
  "wss://nos.lol",
  "wss://relay.coinos.io",
  "wss://nostr-01.yakihonne.com",
  "wss://nostr.mom"
];

/**
 * The relays sattle.me retired, each with the relay that takes its place: an account whose list
 * holds one moves to the list where each
 * is replaced, by itself, without its owner seeing anything, at the next opening of the account on
 * one of the owner's devices (src/features/relays/retired-relays.ts). Only relays named here are
 * replaced: one the merchant chose stays. A relay is retired here by the maintainers, never by the
 * app because it failed to answer: an outage of the merchant's network or of a relay moves nothing.
 *
 * A relay retired is taken as dead: the move reads and writes the relays of the list it leaves
 * that are not retired (`liveRelays`), and needs a majority of them; whatever only the retired
 * relays held stays there. Replacing at most a minority of the default list in one release keeps a
 * majority of the list before in the new one, where a new device of an account not moved yet finds
 * its backup. This table replaced three relays of the five of the list before
 * FORMER_DEFAULT_RELAYS: the move of an account on that list reads and writes relay.nostr.net and
 * relay.coinos.io alone, and needs both; a new device of such an account finds it through them
 * only. Such a list becomes FORMER_DEFAULT_RELAYS once its retired relays are replaced, hence
 * DEFAULT_RELAYS in the same move (updatedRelays). Never put a retired relay back in
 * DEFAULT_RELAYS nor FORMER_DEFAULT_RELAYS, nor make one a replacement (relays-retired.test.ts);
 * keep an entry for as long as an account may still hold it: one opened only months later moves
 * then.
 * An account's move counts as one of the changes of relays its integrations follow, however many
 * relays it replaces or adds (INTEGRATION_RELAY_MOVES, src/config/team.ts).
 * nostr.oxtr.dev and relay.nostrfeed.com refuse every write, and no.str.cr confirms none: each is
 * replaced by the relay that took its place in the default list then (FORMER_DEFAULT_RELAYS).
 */
export const RETIRED_RELAYS: ReadonlyMap<string, string> = new Map<string, string>([
  ["wss://nostr.oxtr.dev", "wss://nos.lol"],
  ["wss://relay.nostrfeed.com", "wss://nostr-01.yakihonne.com"],
  ["wss://no.str.cr", "wss://nostr.mom"]
]);

/**
 * Longest time a move of the replacement of the relays sattle.me retired holds the activity (the
 * auto-lock waits meanwhile, src/lib/activity.ts), from the end of its checks, on the clocks: a
 * move with what it copies, behind a slow relay, takes a few minutes at most
 * (src/features/relays/retired-relays.ts).
 */
export const RETIRED_HOLD_MAX_MS = 10 * 60 * 1000;

/**
 * Most relays a list holds: every record goes to each of them, and the list travels in the URLs
 * of invitations and payment links (their QR codes grow with it).
 */
export const MAX_RELAYS = 10;

/**
 * Per relay, for "Test the connection": its read, connection included, then its write, each within
 * this.
 */
export const RELAY_TEST_TIMEOUT_MS = 8000;

/**
 * "Test the connection" writes a small record to each relay (src/features/relays/relay-test.ts):
 * sealed as any of the app's, of a key made for the test, dropped by the relays this long after
 * (NIP-40), so that each test leaves nothing for long. An hour: a device's clock a little off
 * still dates it ahead of the relay's (a record already expired is refused).
 */
export const RELAY_TEST_RECORD_LIFETIME_S = 60 * 60;

/**
 * A write the relays did not confirm, while one of them answered within this long
 * (relaysAnswering, src/lib/nostr/relay.ts): the device is online, the relays are at fault, and
 * the message says so rather than "check your internet connection".
 */
export const RELAYS_ANSWERED_WITHIN_MS = 30_000;

/**
 * Web: how long "Test the connection" waits for the merchant's answer to the browser's request
 * for local network access (src/lib/nostr/local-network.web.ts) before it tests anyway.
 */
export const LOCAL_NETWORK_PROMPT_TIMEOUT_MS = 60_000;

/**
 * At a change of the business's relays, a device that follows it copies its records (sales,
 * payment links) from the list left to the new one, from the change's date less this: the sales
 * started between the owner's check that none is open (unsettled.ts) and
 * the change, then until the device follows, are where the owner reads them.
 */
export const MOVE_RECORDS_MARGIN_SECONDS = 60 * 60;
