import { View } from "react-native";

import { Avatar } from "@/components/ui/Avatar";
import { BusinessMark } from "@/components/ui/BusinessMark";
import { CardMini } from "@/features/card/CardFaceView";
import { makeStyles } from "@/theme";

import type { ProfileLineView } from "./lines";

/**
 * A profile's mark, `size` wide: the account's business its initials on orange (Avatar), a team's
 * the shop on sand (BusinessMark), a card in miniature (CardMini), "Add a card" a dashed circle.
 * Beside the profile's name, which says the same: hidden from screen readers.
 */
export function ProfileMark({
  line,
  size,
  testID
}: {
  line: ProfileLineView;
  size: number;
  testID?: string;
}) {
  const styles = useStyles();
  switch (line.kind) {
    case "business":
      return (
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Avatar name={line.name} image={null} size={size} tone="accent" testID={testID} />
        </View>
      );
    case "member":
      return <BusinessMark name={line.name} image={null} size={size} testID={testID} />;
    case "card":
      return (
        <View style={[styles.cardBox, { width: size, height: size }]} testID={testID}>
          <CardMini card={line.card} />
        </View>
      );
    case "addCard":
      return (
        <View
          aria-hidden
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          <Avatar name="+" image={null} size={size} tone="pending" testID={testID} />
        </View>
      );
  }
}

const useStyles = makeStyles(() => ({
  cardBox: { alignItems: "center", justifyContent: "center" }
}));
