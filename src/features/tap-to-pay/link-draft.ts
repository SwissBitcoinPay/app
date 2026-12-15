import type { StripeLocation } from "@/lib/tap-to-pay/stripe-api";

/*
 * What the steps of "Bank card" (src/app/(app)/settings/bank-card/) hand to one another, in memory
 * only: the key the key step checked with Stripe, for the location step, and the reminder the
 * overview shows once a key was replaced. The key reaches the account's settings once a location is
 * chosen, never before; a draft left behind (the app closed in between) is gone with the process.
 */

export type LinkDraft = {
  key: string;
  /** The account's locations, read with the key; null: still to read (a linked key's new place). */
  locations: StripeLocation[] | null;
  /** The key replaces the one linked: the overview then reminds to delete the old one in Stripe. */
  replacing: boolean;
};

let draft: LinkDraft | null = null;
let keyReplaced = false;

export function setLinkDraft(next: LinkDraft | null): void {
  draft = next;
}

export function linkDraft(): LinkDraft | null {
  return draft;
}

/** Notes that the linked key was replaced: the overview shows its reminder once. */
export function noteKeyReplaced(): void {
  keyReplaced = true;
}

/** Whether a key was replaced since the last call (the reminder, shown once). */
export function takeKeyReplaced(): boolean {
  const replaced = keyReplaced;
  keyReplaced = false;
  return replaced;
}
