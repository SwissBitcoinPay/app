import { StyleSheet, View } from "react-native";

import {
  CONTACT_BRANDS,
  CONTACT_COLORS,
  CONTACT_ICONS,
  CONTACT_INITIAL_ICON,
  DEFAULT_CONTACT_COLOR,
  DEFAULT_CONTACT_ICON,
  type ContactBrand,
  type ContactColor,
  type ContactGlyph,
  type ContactIcon
} from "@/config/contacts";
import { palette, sans, useTheme, type ThemeColors } from "@/theme";

import { HardwareWalletMark } from "./HardwareWalletMark";
import { Icon } from "./Icon";
import { Text } from "./Text";

/**
 * The brighter contact colours' fills, the same in both themes: the payout currencies'
 * (src/theme/currency-colors.ts), white on each above 5:1.
 */
const BRIGHT_FILLS = {
  red: "#C9302D",
  raspberry: "#B12B6E",
  orchid: "#8E35A1",
  indigo: "#5D52B4",
  blue: "#2A61B1",
  ocean: "#07618F",
  green: "#0B703F",
  grass: "#326402"
} as const;

/** A contact colour's fill: the brand's, the cards' and brighter ones, the same in both themes. */
export function contactFill(colors: ThemeColors, color: ContactColor): string {
  switch (color) {
    case "orange":
      return palette.orange;
    case "slate":
      return palette.slate;
    case "copper":
    case "bordeaux":
    case "plum":
    case "night":
    case "lagoon":
    case "fir":
      return colors.cardFace[color];
    default:
      return BRIGHT_FILLS[color];
  }
}

/** A stored icon id, the default for one of a newer app's. */
export function contactIconOf(icon: string): ContactIcon {
  if (icon === CONTACT_INITIAL_ICON) return icon;
  return CONTACT_ICONS.find((known) => known === icon) ?? DEFAULT_CONTACT_ICON;
}

/** A stored colour id, the default for one of a newer app's. */
export function contactColorOf(color: string): ContactColor {
  return CONTACT_COLORS.find((known) => known === color) ?? DEFAULT_CONTACT_COLOR;
}

/** The first letter of a contact's name, in capital ("alice" → "A"); "" for a name still empty. */
export function contactInitial(label: string): string {
  return (Array.from(label.trim())[0] ?? "").toLocaleUpperCase();
}

function isBrand(icon: ContactIcon): icon is ContactBrand {
  return CONTACT_BRANDS.some((brand) => brand === icon);
}

/**
 * What a contact's disc shows: a hardware wallet's mark (`brand`, null for any other icon), its
 * name's initial, or its icon's glyph. `initial` is "" for a mark, for a glyph, and for a name still
 * empty, which shows the silhouette (`glyph`).
 */
export function contactMark(
  icon: string,
  label: string
): { glyph: ContactGlyph; initial: string; brand: ContactBrand | null } {
  const known = contactIconOf(icon);
  if (isBrand(known)) return { glyph: "user", initial: "", brand: known };
  return known === CONTACT_INITIAL_ICON
    ? { glyph: "user", initial: contactInitial(label), brand: null }
    : { glyph: known, initial: "", brand: null };
}

/** A contact's disc: its initial or its icon in white on its colour ("Send", "Wallet"). */
export function ContactBadge({
  icon,
  color,
  label,
  size = 40
}: {
  icon: string;
  color: string;
  /** The contact's name, whose initial shows for the icon "initial". */
  label: string;
  size?: number;
}) {
  const { colors } = useTheme();
  const { glyph, initial, brand } = contactMark(icon, label);
  return (
    <View
      style={[
        styles.disc,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: contactFill(colors, contactColorOf(color))
        }
      ]}
    >
      {brand ? (
        <HardwareWalletMark brand={brand} size={Math.round(size * 0.6)} color={palette.white} />
      ) : initial !== "" ? (
        <Text style={[styles.initial, { fontSize: Math.round(size * 0.5) }]}>{initial}</Text>
      ) : (
        <Icon name={glyph} size={Math.round(size * 0.4)} color={palette.white} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: "center", justifyContent: "center" },
  initial: { ...sans(700), color: palette.white }
});
