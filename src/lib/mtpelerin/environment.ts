/*
 * Mt Pelerin's environments: its production, its login by SMS only, which every build talks to
 * (the staging app too: a card's top-up goes through Mt Pelerin's own page, which is production's
 * only, and the app keeps one Mt Pelerin login); its dev/test environment, its login by the
 * account's signature (the SMS does not exist there), for the tests against it
 * (jest/live/mtpelerin-sell.live.ts). Each keeps its own session, on the device and on the
 * account's relays (session-sync.ts): a token of one is never sent to the other.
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
