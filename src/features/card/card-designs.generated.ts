// Written by `npm run card-designs` (scripts/card-designs.js) from card-designs/: never by
// hand. Edit the sources there, then run it again.
import type { ImageSourcePropType } from "react-native";

export type CardDesign = { id: string; ink: "light" | "dark"; image: ImageSourcePropType };

export const CARD_DESIGNS: readonly CardDesign[] = [];

/**
 * Base64 of the entries sorted by UID: the UID (7 bytes), then its design's index in
 * CARD_DESIGNS (1 byte). 0 cards.
 */
export const CARD_DESIGN_UIDS = "";
