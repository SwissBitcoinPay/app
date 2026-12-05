import { hexToBytes } from "@noble/hashes/utils.js";

import { base64ToBytes } from "@/lib/base64";
import type { CardState } from "@/lib/card/card-record";

import { CARD_DESIGN_UIDS, CARD_DESIGNS, type CardDesign } from "./card-designs.generated";

/*
 * The design printed on a card sattle.me sold, found from its UID (7 bytes, read as the card was
 * paired and kept in its record, card-record.ts) in the list the app bundles
 * (card-designs.generated.ts, written by scripts/card-designs.js): on the device, offline, the UID
 * never logged nor sent. A card not in the list has none: its look or colour (card-look.ts). The
 * UID's table is decoded once, at the first card drawn. Kept out of src/lib/: the iOS card
 * extension's engine never bundles it (extension-engine.test.ts).
 */

export type { CardDesign };

/** A UID's length in an entry, then its design's index (one byte). */
const UID_BYTES = 7;
const ENTRY_BYTES = UID_BYTES + 1;

/** A UID as a card's record writes it: 7 bytes in hex. */
const UID_HEX = /^[0-9a-f]{14}$/i;

/**
 * The design index of `uid` in `table` (entries of ENTRY_BYTES sorted by UID, bytes compared one
 * by one), found by bisection; null when it is not there, or for a table or UID of another length.
 */
export function findCardDesignIndex(table: Uint8Array, uid: Uint8Array): number | null {
  if (uid.length !== UID_BYTES || table.length % ENTRY_BYTES !== 0) return null;
  let low = 0;
  let high = table.length / ENTRY_BYTES;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const at = middle * ENTRY_BYTES;
    let order = 0;
    for (let i = 0; i < UID_BYTES && order === 0; i++) order = table[at + i] - uid[i];
    if (order === 0) return table[at + UID_BYTES];
    if (order < 0) low = middle + 1;
    else high = middle;
  }
  return null;
}

/** The bundled table, decoded at its first use; null when it cannot be read. */
let table: Uint8Array | null | undefined;

function designTable(): Uint8Array | null {
  if (table === undefined) {
    const bytes = base64ToBytes(CARD_DESIGN_UIDS);
    table = bytes !== null && bytes.length % ENTRY_BYTES === 0 ? bytes : null;
  }
  return table;
}

/**
 * The design printed on the card of UID `uidHex` (14 hex digits); null for a card not in the list,
 * a UID not of 7 bytes, or a list that cannot be read. Never throws.
 */
export function cardDesignOf(uidHex: string): CardDesign | null {
  if (CARD_DESIGNS.length === 0 || !UID_HEX.test(uidHex)) return null;
  const bytes = designTable();
  if (bytes === null) return null;
  const index = findCardDesignIndex(bytes, hexToBytes(uidHex));
  return index === null ? null : (CARD_DESIGNS[index] ?? null);
}

/**
 * Whether the card shows a visual printed on it, which its holder never replaces: its issuer's (a
 * v2 card) or its design. Its name is the only thing they change of it, never written over it.
 */
export function hasPrintedVisual(card: Pick<CardState, "uid" | "issuer">): boolean {
  return card.issuer !== null || cardDesignOf(card.uid) !== null;
}
