/*
 * Same API as foreground.ts, in the iOS extension's engine (src/lib/engine/): it is never in front,
 * so it never leaves it nor comes back.
 */

export function onLeaveFront(_listener: () => void): () => void {
  return () => undefined;
}

export function onReturnToFront(_listener: () => void): () => void {
  return () => undefined;
}
