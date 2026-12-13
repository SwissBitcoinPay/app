import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { DOCK } from "@/features/navigation/dock-layout";
import { makeStyles, radius } from "@/theme";

import { lineName, lineRole } from "./line-text";
import { useProfileList } from "./lines";
import { ProfileMark } from "./ProfileMark";

/** The mark of the profile shown, in the chip. */
const MARK_SIZE = 36;

/**
 * The dock's first slot: the mark of the profile shown, which opens the profiles' list
 * (ProfilesPanel.tsx), and closes it again. Sand while the list is open, as the till mode's slot
 * of the screen shown.
 */
export function ProfileChip({ open, onPress }: { open: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const list = useProfileList();
  const active = list?.active ?? null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("profiles.chipLabel", {
        name: active ? `${lineName(active, t)}, ${lineRole(active, t)}` : ""
      })}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={[styles.chip, open && styles.open]}
      testID="profile-chip"
    >
      {active ? <ProfileMark line={active} size={MARK_SIZE} /> : <View style={styles.empty} />}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  chip: {
    width: DOCK.item,
    height: DOCK.item,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center"
  },
  open: { backgroundColor: colors.background.subtle },
  empty: { width: MARK_SIZE, height: MARK_SIZE }
}));
