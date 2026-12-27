import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes } from "@noble/hashes/utils.js";

import { secureRandomBytes } from "@/lib/random";

/*
 * What the memos of the Nostr cryptography share (event.ts, keys.ts, nip44.ts): in memory only,
 * bounded, and never indexed by a secret key.
 */

/** A map of at most `max` entries: past it, the oldest one goes (`dropped` is told its value). */
export class BoundedMap<Value> {
  private readonly entries = new Map<string, Value>();

  constructor(
    private readonly max: number,
    private readonly dropped: (value: Value) => void = () => undefined
  ) {}

  get(key: string): Value | undefined {
    return this.entries.get(key);
  }

  set(key: string, value: Value): void {
    this.entries.set(key, value);
    if (this.entries.size <= this.max) return;
    const [oldest, given] = this.entries.entries().next().value!;
    this.entries.delete(oldest);
    this.dropped(given);
  }

  clear(): void {
    for (const value of this.entries.values()) this.dropped(value);
    this.entries.clear();
  }
}

/** Drawn at its first use (the card extension's engine has no randomness as its modules load). */
let launchKey: Uint8Array | null = null;

/**
 * What a memo knows a secret key by: an HMAC of `parts` (each of a fixed length) under a random key
 * of this launch, never written anywhere: it gives nothing of the secret, here nor elsewhere.
 */
export function secretLabel(...parts: Uint8Array[]): string {
  launchKey ??= secureRandomBytes(32);
  return bytesToHex(hmac(sha256, launchKey, concatBytes(...parts)));
}
