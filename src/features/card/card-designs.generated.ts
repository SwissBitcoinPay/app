// Written by `npm run card-designs` (scripts/card-designs.js) from card-designs/: never by
// hand. Edit the sources there, then run it again.
import type { ImageSourcePropType } from "react-native";

export type CardDesign = { id: string; ink: "light" | "dark"; image: ImageSourcePropType };

export const CARD_DESIGNS: readonly CardDesign[] = [
  {
    id: "adoptezbitcoin-v1",
    ink: "dark",
    image: require("../../../assets/images/card-designs/adoptezbitcoin-v1.webp")
  },
  {
    id: "all-paths-leads-to-bitcoin",
    ink: "light",
    image: require("../../../assets/images/card-designs/all-paths-leads-to-bitcoin.webp")
  },
  {
    id: "bitcoin-lille-v1",
    ink: "dark",
    image: require("../../../assets/images/card-designs/bitcoin-lille-v1.webp")
  },
  {
    id: "bitcoin-lille-v2",
    ink: "dark",
    image: require("../../../assets/images/card-designs/bitcoin-lille-v2.webp")
  },
  {
    id: "bitcoin-network",
    ink: "dark",
    image: require("../../../assets/images/card-designs/bitcoin-network.webp")
  },
  {
    id: "bonly-front-2024",
    ink: "light",
    image: require("../../../assets/images/card-designs/bonly-front-2024.webp")
  },
  {
    id: "boonty",
    ink: "light",
    image: require("../../../assets/images/card-designs/boonty.webp")
  },
  {
    id: "classic",
    ink: "dark",
    image: require("../../../assets/images/card-designs/classic.webp")
  },
  {
    id: "cube3",
    ink: "light",
    image: require("../../../assets/images/card-designs/cube3.webp")
  },
  {
    id: "divprotocol",
    ink: "light",
    image: require("../../../assets/images/card-designs/divprotocol.webp")
  },
  {
    id: "front-cheval-noir-v1",
    ink: "light",
    image: require("../../../assets/images/card-designs/front-cheval-noir-v1.webp")
  },
  {
    id: "front-lpb-2023",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-lpb-2023.webp")
  },
  {
    id: "front-sbc-2023",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-sbc-2023.webp")
  },
  {
    id: "front-sbc-2025",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-sbc-2025.webp")
  },
  {
    id: "front-the-one-v1",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-the-one-v1.webp")
  },
  {
    id: "front-v1",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-v1.webp")
  },
  {
    id: "front-v2",
    ink: "dark",
    image: require("../../../assets/images/card-designs/front-v2.webp")
  },
  {
    id: "giveus",
    ink: "light",
    image: require("../../../assets/images/card-designs/giveus.webp")
  },
  {
    id: "hashguard",
    ink: "light",
    image: require("../../../assets/images/card-designs/hashguard.webp")
  },
  {
    id: "industrial-smart-map-2025-front",
    ink: "dark",
    image: require("../../../assets/images/card-designs/industrial-smart-map-2025-front.webp")
  },
  {
    id: "learnify",
    ink: "dark",
    image: require("../../../assets/images/card-designs/learnify.webp")
  },
  {
    id: "mbongo",
    ink: "dark",
    image: require("../../../assets/images/card-designs/mbongo.webp")
  },
  {
    id: "memoriconnect",
    ink: "light",
    image: require("../../../assets/images/card-designs/memoriconnect.webp")
  },
  {
    id: "motto",
    ink: "dark",
    image: require("../../../assets/images/card-designs/motto.webp")
  },
  {
    id: "noderunners-bitcointaps-2025",
    ink: "light",
    image: require("../../../assets/images/card-designs/noderunners-bitcointaps-2025.webp")
  },
  {
    id: "redactedlabs",
    ink: "light",
    image: require("../../../assets/images/card-designs/redactedlabs.webp")
  },
  {
    id: "shop-template",
    ink: "dark",
    image: require("../../../assets/images/card-designs/shop-template.webp")
  },
  {
    id: "snowledgeball",
    ink: "light",
    image: require("../../../assets/images/card-designs/snowledgeball.webp")
  },
  {
    id: "venalabs",
    ink: "dark",
    image: require("../../../assets/images/card-designs/venalabs.webp")
  },
  {
    id: "white-mountain",
    ink: "dark",
    image: require("../../../assets/images/card-designs/white-mountain.webp")
  }
];

/**
 * Base64 of the entries sorted by UID: the UID (7 bytes), then its design's index in
 * CARD_DESIGNS (1 byte). 0 cards.
 */
export const CARD_DESIGN_UIDS = "";
