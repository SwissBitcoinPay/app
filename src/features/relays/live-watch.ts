import { onReturnToFront } from "@/lib/foreground";

/**
 * Runs `start` (a subscription kept open on the relays, watchRelays of src/lib/nostr/pool.ts) now,
 * and again each time the app comes back to the front after it left (foreground.ts): its
 * connections may have been cut there, and a watch waits up to WATCH_RETRY_MAX_MS to connect a
 * relay again. Until the returned function is called, which stops the watch.
 */
export function watchWhileActive(start: () => () => void): () => void {
  let stop = start();
  const unfollow = onReturnToFront(() => {
    stop();
    stop = start();
  });
  return () => {
    unfollow();
    stop();
  };
}
