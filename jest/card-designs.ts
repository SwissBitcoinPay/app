import { hexToBytes } from "@noble/hashes/utils.js";

import type { CardDesign } from "@/features/card/card-designs.generated";
import { bytesToBase64 } from "@/lib/base64";

/*
 * The list of card designs the app bundles (src/features/card/card-designs.generated.ts, written by
 * scripts/card-designs.js), as tests replace it: two designs and the UIDs of a few cards, the fake
 * NTAG 424's own (jest/ntag424.ts) never among them. A test file mocks the module with it:
 *
 *   jest.mock("@/features/card/card-designs.generated", () =>
 *     jest.requireActual<typeof CardDesignsFake>("../../jest/card-designs").fakeCardDesigns()
 *   );
 */

/** A bundled image as Metro gives it: its asset's id. */
export const DESIGN_IMAGES = { alps: 9001, lake: 9002 } as const;

export const FAKE_DESIGNS: readonly CardDesign[] = [
  { id: "alps", ink: "light", image: DESIGN_IMAGES.alps },
  { id: "lake", ink: "dark", image: DESIGN_IMAGES.lake }
];

/** A card of each design, by its UID. */
export const DESIGNED_UIDS = { alps: "04d35190a1c280", lake: "04e2c4a6b8d0f0" } as const;

/** The table of `cards` (UID in hex, design index) as the script writes it: by UID, in base64. */
export function designTable(cards: readonly (readonly [uid: string, design: number])[]): string {
  const sorted = [...cards].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const bytes = new Uint8Array(sorted.length * 8);
  sorted.forEach(([uid, design], index) => {
    bytes.set(hexToBytes(uid), index * 8);
    bytes[index * 8 + 7] = design;
  });
  return bytesToBase64(bytes);
}

/** The module, its designs and its cards: DESIGNED_UIDS and two more around them. */
export function fakeCardDesigns(): {
  CARD_DESIGNS: readonly CardDesign[];
  CARD_DESIGN_UIDS: string;
} {
  return {
    CARD_DESIGNS: FAKE_DESIGNS,
    CARD_DESIGN_UIDS: designTable([
      ["04000000000001", 1],
      [DESIGNED_UIDS.alps, 0],
      [DESIGNED_UIDS.lake, 1],
      ["04ffffffffffff", 0]
    ])
  };
}
