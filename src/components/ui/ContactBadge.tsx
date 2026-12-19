import { StyleSheet, View } from "react-native";

import {
  CONTACT_COLORS,
  CONTACT_ICONS,
  DEFAULT_CONTACT_COLOR,
  DEFAULT_CONTACT_ICON,
  type ContactColor,
  type ContactIcon
} from "@/config/contacts";
import { palette, useTheme, type ThemeColors } from "@/theme";

import { Icon } from "./Icon";

/** A contact colour's fill: the brand's and the cards' colours, the same in both themes. */
export function contactFill(colors: ThemeColors, color: ContactColor): string {
  switch (color) {
    case "orange":
      return palette.orange;
    case "slate":
      return palette.slate;
    default:
      return colors.cardFace[color];
  }
}

/** A stored icon id, the default for one of a newer app's. */
export function contactIconOf(icon: string): ContactIcon {
  return CONTACT_ICONS.find((known) => known === icon) ?? DEFAULT_CONTACT_ICON;
}

/** A stored colour id, the default for one of a newer app's. */
export function contactColorOf(color: string): ContactColor {
  return CONTACT_COLORS.find((known) => known === color) ?? DEFAULT_CONTACT_COLOR;
}

/** A contact's disc: its icon in white on its colour ("Send", "Wallet"). */
export function ContactBadge({
  icon,
  color,
  size = 40
}: {
  icon: string;
  color: string;
  size?: number;
}) {
  const { colors } = useTheme();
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
      <Icon name={contactIconOf(icon)} size={Math.round(size * 0.4)} color={palette.white} />
    </View>
  );
}

const styles = StyleSheet.create({
  disc: { alignItems: "center", justifyContent: "center" }
});
