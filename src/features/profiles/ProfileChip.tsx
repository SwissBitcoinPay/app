import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { useFeaturePreviews } from "@/features/feature-previews/PreviewHost";
import { PreviewDot } from "@/features/feature-previews/PreviewPhone";
import { DOCK } from "@/features/navigation/dock-layout";
import { makeStyles, radius, useTheme } from "@/theme";

import { HINT_DOT, HintDot } from "./HintBubble";
import { lineName, lineRole } from "./line-text";
import { useProfileList } from "./lines";
import { ProfileMark } from "./ProfileMark";

/** The mark of the profile shown, in the chip. */
const MARK_SIZE = 36;

/**
 * The first slot of an employee's or a card's dock (MemberNavigation.tsx): the mark of the profile
 * shown, which opens the profiles' list (ProfilesPanel.tsx), and closes it again. Sand while the
 * list is open, as the till mode's slot of the screen shown. The hint's dot on its mark (hint.ts),
 * or the previews' of the new features (src/features/feature-previews/), shown in the list.
 */
export function ProfileChip({ open, onPress }: { open: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const list = useProfileList();
  const active = list?.active ?? null;
  const previews = useFeaturePreviews();
  const previewDot = previews.arrived && !open;
  const label = t("profiles.chipLabel", {
    name: active ? `${lineName(active, t)}, ${lineRole(active, t)}` : ""
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        previewDot ? t("featurePreviews.withCount", { label, count: previews.due.length }) : label
      }
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={[styles.chip, open && styles.open]}
      testID="profile-chip"
    >
      {active ? <ProfileMark line={active} size={MARK_SIZE} /> : <View style={styles.empty} />}
      <HintDot
        ring={open ? colors.background.subtle : colors.background.surface}
        style={styles.hint}
        testID="profile-chip-hint"
      />
      <PreviewDot shown={previewDot} style={styles.hint} testID="profile-chip-preview" />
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
  empty: { width: MARK_SIZE, height: MARK_SIZE },
  // Its dot 3 px past the mark's top right corner, its ring around it.
  hint: {
    top: (DOCK.item - MARK_SIZE) / 2 - 3 - (HINT_DOT - 10) / 2,
    right: (DOCK.item - MARK_SIZE) / 2 - 3 - (HINT_DOT - 10) / 2
  }
}));
