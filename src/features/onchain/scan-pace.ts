import {
  LEGACY_WALLET_SCAN_BURST,
  LEGACY_WALLET_SCAN_COOLDOWNS_MS,
  LEGACY_WALLET_SCAN_MAX_RETRY_AFTER_MS,
  LEGACY_WALLET_SCAN_MAX_SPACING_MS,
  LEGACY_WALLET_SCAN_SILENCE_MS,
  LEGACY_WALLET_SCAN_SPACING_MS
} from "@/config/legacy-v2";
import { ChainError, HttpStatusError } from "@/lib/onchain/esplora";
import { Pace } from "@/lib/onchain/pace";

import { deviceChainSources, readChain, type ChainSource } from "./explorer";

/*
 * The pace of the app's looks over many addresses of a wallet, one after the other (pace.ts): the
 * v2 wallet's (src/features/migration/transfer.ts, whose fee rate and broadcast follow it too), and
 * an extended key's first unused address (src/features/contacts/extended-key-scan.ts). One for the
 * app: mempool.space limits each device's requests, whichever look makes them.
 */

/** Before reading an address again, once, after the explorer failed it (a dropped line). */
export const ADDRESS_RETRY_MS = 1_500;

export const addressScanPace = new Pace({
  burst: LEGACY_WALLET_SCAN_BURST,
  spacingMs: LEGACY_WALLET_SCAN_SPACING_MS,
  maxSpacingMs: LEGACY_WALLET_SCAN_MAX_SPACING_MS,
  cooldownsMs: LEGACY_WALLET_SCAN_COOLDOWNS_MS,
  maxRetryAfterMs: LEGACY_WALLET_SCAN_MAX_RETRY_AFTER_MS,
  silenceMs: LEGACY_WALLET_SCAN_SILENCE_MS,
  retryMs: ADDRESS_RETRY_MS
});

/**
 * `error` of `api` as the pace takes it. An HTTP 503 of the merchant's own node is no refusal to
 * wait out (the public explorer's overload) but a node that does not answer, as a proxy says of a
 * node stopped behind it: a silence (pace.ts), never paused for ever.
 */
function unavailableNode(sources: readonly ChainSource[], api: string, error: unknown): unknown {
  const own = sources.some((source) => source.own && source.api === api);
  if (!own || !(error instanceof ChainError) || !(error.cause instanceof HttpStatusError)) {
    return error;
  }
  return error.cause.code === 503
    ? new ChainError("network", "The merchant's node is unavailable", { cause: error })
    : error;
}

/**
 * `read` of an address (or the broadcast of a transaction) on the device's explorer
 * (deviceChainSources: mempool.space, or the merchant's own node), at the app's pace: a refusal
 * waits, and the silence of an explorer that answered since `since`; any other failure is tried
 * again once, then rejects (Pace.run). Once `signal` aborts, a read whose turn comes is never made:
 * it rejects.
 */
export async function readAddressPaced<T>(
  read: (api: string) => Promise<T>,
  { signal, since }: { signal?: AbortSignal; since?: number } = {}
): Promise<T> {
  const sources = await deviceChainSources();
  return addressScanPace.run(
    () =>
      signal?.aborted
        ? Promise.reject(new Error("The look was left"))
        : readChain(sources, (api) =>
            read(api).catch((error: unknown) => {
              throw unavailableNode(sources, api, error);
            })
          ),
    since
  );
}
