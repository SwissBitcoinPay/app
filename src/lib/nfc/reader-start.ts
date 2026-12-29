/** Why the NFC reader did not start: no card was read, nor presented. */
export type NfcStartFailure =
  /** The browser does not let the site use NFC: its request refused or closed, or the site blocked. */
  | "refused"
  /** NFC is turned off on the device. */
  | "off"
  | "unavailable";

/**
 * A reading that ended before any card could be read, `cause` the reader's own error. Its own
 * module, the same on every platform, as bank-card.ts.
 */
export class NfcStartFailed extends Error {
  constructor(
    readonly failure: NfcStartFailure,
    cause?: unknown
  ) {
    super("The NFC reader did not start", { cause });
    this.name = "NfcStartFailed";
  }
}

/** Why the reader did not start, when that is how a reading ended; null otherwise. */
export function nfcStartFailureOf(error: unknown): NfcStartFailure | null {
  return error instanceof NfcStartFailed ? error.failure : null;
}
