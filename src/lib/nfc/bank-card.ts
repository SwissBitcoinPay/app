/**
 * A contactless bank card held to the point of sale's BoltCard reading (boltcard.ts, `readCard`
 * with `bankCards`): its reading ends with this, for Stripe's own reader to take the card. Its own
 * module, the same on every platform, apart from the readers (boltcard.ts, boltcard.web.ts) that
 * builds and tests swap whole.
 */
export class BankCardDetected extends Error {
  constructor() {
    super("Bank card detected");
    this.name = "BankCardDetected";
  }
}

/** Whether a reading ended on a bank card rather than a BoltCard: not a failure. */
export function isBankCardDetected(error: unknown): boolean {
  return error instanceof BankCardDetected;
}
