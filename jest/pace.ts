/**
 * A device so slow that each item of a paced read (src/lib/pace.ts) uses its slice up: every one
 * waits its turn. `onFirstItem` runs once the first one is taken, as the account closing in the
 * middle of the read. Until `restore` is called.
 */
import { SLICE_MS } from "../src/lib/pace";

export function slowItems(onFirstItem?: () => void): { restore: () => void } {
  // Replaced, not spied on: React Native's own fake is a mock already.
  const { now } = performance;
  let calls = 0;
  performance.now = () => {
    calls += 1;
    // Asked before each item and after it (pacedEach).
    if (calls === 2) onFirstItem?.();
    return now.call(performance) + calls * SLICE_MS;
  };
  return {
    restore: () => {
      performance.now = now;
    }
  };
}
