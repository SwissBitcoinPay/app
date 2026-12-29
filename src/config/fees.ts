import Constants from "expo-constants";

import { getBreezNetwork } from "@/lib/breez/config";

/*
 * sattle.me's fees, which the app takes itself from what a wallet receives (src/lib/fees/,
 * src/features/fees/): sent to sattle.me's Spark address, in one transfer for all the months over.
 * At most one a month, but for a late receipt or a wallet to empty.
 */

/**
 * The staging app takes the fees on all that was ever received, a card's too: real ones, sent by the
 * same code to its own build's address, so that they are tried before the production's start. Any
 * other variant, unknown included, has the production's dates.
 */
const STAGING = Constants.expoConfig?.extra?.appVariant === "staging";

/**
 * The start of the fees' day 0 (Unix seconds): midnight of 1 January 2027 in Zurich (1 January 2025
 * in staging, before any Spark wallet), from which the days are windows of 24 h, the same on every
 * device whatever its time zone.
 * IRREVERSIBLE: the ids of the fees' transfers name their day (src/lib/fees/fee-id.ts).
 */
export const FEE_DAY_ANCHOR = STAGING ? 1735686000 : 1798758000;

/** What a wallet's receipts pay. */
export type FeeTerms = {
  /** Basis points of what is received (of the share kept in bitcoin, for the account's wallet). */
  basisPoints: bigint;
  /** The first day (fee-day.ts) whose receipts pay. */
  firstDay: number;
  /**
   * Whether a Spark transfer received may pay: never for a card's wallet, whose Spark address is
   * shown nowhere (its transfers come from the account's own balance).
   */
  spark: boolean;
};

/** The terms of the account's wallet and of a card's: a card's from 1 February 2027 (Zurich). */
export const FEE_TERMS = {
  account: { basisPoints: 100n, firstDay: 0, spark: true },
  card: { basisPoints: 50n, firstDay: STAGING ? 0 : 31, spark: false }
} as const satisfies Record<string, FeeTerms>;

/** How long after its end a month is sent: late receipts and devices' clocks a little off. */
export const FEE_SETTLE_DELAY_SECONDS = 3600;

/**
 * How long no fee is sent once a month may be: two devices on either side of that moment would name
 * their transfers after another day, and both would leave. Longer than a transfer takes to reach
 * the other devices, and than their clocks differ.
 */
export const FEE_QUIET_SECONDS = 600;

/** How many days before the last one sent are still completed; undecided receipts are left after. */
export const FEE_LOOKBACK_DAYS = 7;

/**
 * How many transfers older than that are read again: together, they tell what was settled, though
 * a few of them were sent for too much or too little (src/lib/fees/fee-ledger.ts).
 */
export const FEE_SETTLED_TRANSFERS = 5;

/**
 * Transfers named after one day at most (late receipts, failed ones): the next month's come after.
 */
export const FEE_MAX_TRANSFERS_PER_DAY = 16;

/** The last day an id may name: anything past it is not one of ours, without computing it. */
export const FEE_MAX_DAY = 36_500;

/** After a pass with nothing left to do, a wallet's next one waits this long. */
export const FEE_COLLECTION_INTERVAL_MS = 6 * 3600 * 1000;

/** After a pass that left something for later, a wallet's next one waits this long. */
export const FEE_COLLECTION_RETRY_MS = 10 * 60 * 1000;

/**
 * How long before the cards' wallets were read their transfers are known to be all there: a
 * device's clock ahead of the Spark operators' never makes a return just made look external.
 */
export const FEE_CARD_SENDS_MARGIN_SECONDS = 600;

/** A Spark address of the main network (`spark1…`, bech32m: lowercase). */
const SPARK_ADDRESS = /^spark1[0-9a-z]{20,200}$/;

/**
 * sattle.me's Spark address, where the fees go: from the EAS environment of the build, or a local
 * `.env.local` (`EXPO_PUBLIC_*`: inlined, not a secret). Null without one, or out of shape, or on
 * another network than mainnet: the build then takes, reserves and announces no fee.
 */
export function getFeeAddress(): string | null {
  // Dot notation on purpose: Expo only inlines statically referenced EXPO_PUBLIC_* variables.
  const address = process.env.EXPO_PUBLIC_SATTLE_FEE_SPARK_ADDRESS?.trim() ?? "";
  if (!SPARK_ADDRESS.test(address)) return null;
  try {
    return getBreezNetwork() === "mainnet" ? address : null;
  } catch {
    // A build without a valid network connects no wallet.
    return null;
  }
}
