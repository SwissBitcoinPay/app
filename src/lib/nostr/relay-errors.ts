/**
 * The NIP-01 prefix of a relay's reason ("blocked: …", "rate-limited: …"), lower case: the word
 * before its first colon, when it is one word of letters and dashes. Null otherwise ("Write error:
 * …", no colon): the reason's own text may name a host, a key or a value, which the app's journal
 * never keeps (src/lib/log/entry.ts), while this code tells what kind of refusal it was.
 */
function reasonCode(reason: string): string | null {
  const colon = reason.indexOf(":");
  if (colon <= 0) return null;
  const prefix = reason.slice(0, colon).trim().toLowerCase();
  return /^[a-z][a-z-]{0,31}$/.test(prefix) ? prefix : null;
}

/** A relay's refusal of an event (NIP-01: `OK` false), with the relay's reason. */
export class RelayRefusal extends Error {
  readonly reason: string;
  /** The reason's NIP-01 prefix ("blocked", "rate-limited", "error"…), null without one. */
  readonly code: string | null;

  constructor(url: string, reason: string) {
    super(`${url} refused the event: ${reason}`);
    this.name = "RelayRefusal";
    this.reason = reason;
    this.code = reasonCode(reason);
  }
}

/**
 * A call to a relay that did not end in time: no answer within its timeout, no subscription slot
 * within SLOT_WAIT_MAX_MS (relay.ts). Its message names the relay: the journal leaves it out.
 */
export class RelayTimeout extends Error {
  constructor(url: string, what = "no answer in time") {
    super(`${url}: ${what}`);
    this.name = "RelayTimeout";
  }
}

/**
 * A connection to a relay that ended while a call went over it: closed by the relay or the network
 * once open, given up (its heartbeat unanswered), or closed by the app (an account closing).
 */
export class RelayClosed extends Error {
  constructor(url: string, what = "connection closed") {
    super(`${url}: ${what}`);
    this.name = "RelayClosed";
  }
}

/** A connection to a relay that failed before it opened: the relay could not be reached. */
export class RelayUnreachable extends Error {
  constructor(url: string) {
    super(`${url}: connection failed`);
    this.name = "RelayUnreachable";
  }
}

/**
 * Whether a relay refused an event because it holds a newer one at its address, or one as old
 * with a lower id: strfry's "replaced: have newer event" (RelayWriter.cpp; the 5 default relays run
 * strfry, as their NIP-11 says). A record published again finds the same, or newer, there.
 */
export function holdsNewer(error: unknown): boolean {
  return error instanceof RelayRefusal && error.reason.startsWith("replaced:");
}

/** A relay closed a query (NIP-01 CLOSED) instead of answering it: `reason` is its message. */
export class QueryClosed extends Error {
  readonly reason: string;

  constructor(url: string, reason: string) {
    super(`${url} closed the query: ${reason}`);
    this.name = "QueryClosed";
    this.reason = reason;
  }
}

/**
 * Whether a relay refused a query for whom it comes from (NIP-01 "restricted:", or still
 * "auth-required:" once the call authenticated, NIP-42): a relay that gives an author's events to
 * that author only, or to the keys it lets in, refuses so the records of a key the call does not
 * hold. Its answer to whoever holds that key does not tell that it serves the app's other readers.
 */
export function refusesReads(error: unknown): boolean {
  return (
    error instanceof QueryClosed &&
    (error.reason.startsWith("restricted:") || error.reason.startsWith("auth-required:"))
  );
}
