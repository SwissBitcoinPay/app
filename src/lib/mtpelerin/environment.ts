/*
 * Mt Pelerin's environments. Every build talks to its production, its login by SMS only (the
 * staging app too: a card's top-up goes through Mt Pelerin's own page, which is production's only,
 * and the app keeps one Mt Pelerin login). Each environment keeps its own session, on the device
 * and on the account's relays (session-sync.ts): a token of one is never sent to the other. No
 * build connects to "test" (its dev/test environment), but a device or the relays may still hold
 * a session of it, written by an older staging build: "test" stays known so that such a record
 * reads as another Mt Pelerin's, not as a damaged one (session-format.ts), and is erased with the
 * account (account-erasure.ts).
 */

export const MTP_ENVIRONMENTS = ["test", "production"] as const;

export type MtpEnvironment = (typeof MTP_ENVIRONMENTS)[number];

export function isMtpEnvironment(value: unknown): value is MtpEnvironment {
  return typeof value === "string" && (MTP_ENVIRONMENTS as readonly string[]).includes(value);
}

/** This build's Mt Pelerin: production, whatever the build. */
export function appMtpEnvironment(): MtpEnvironment {
  return "production";
}
