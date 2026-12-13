import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Text } from "@/components/ui/Text";
import { SettingsGroup } from "@/features/settings/parts";
import { cardInset, makeStyles, radius, sans, tracked, type, useTheme } from "@/theme";

import { useHintDot } from "./hint";
import { HintDot } from "./HintBubble";
import { lineName, lineRole } from "./line-text";
import { useProfileList } from "./lines";
import { useProfilesOpener } from "./opener";
import { ProfileMark } from "./ProfileMark";

/** The mark of the profile shown, and the card's padding around its row. */
const MARK_SIZE = 44;
const PADDING = 16;

/**
 * "Profile shown", first on a phone's "Settings" (an owner's, in till mode too, an employee's, a
 * card holder's): the profile shown, its mark, its name and its role, then "Change". The whole card
 * opens the profiles' list (the shell's: opener.ts), above the dock, without the passkey; the dot
 * of the hint "Your cards are here" after "Change" (hint.ts). Its room kept while the list is
 * read; none outside a shell, nor while the profile shown has no line (one being added).
 */
export function ShownProfileCard() {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const opener = useProfilesOpener();
  const list = useProfileList();
  const dot = useHintDot();
  if (!opener) return null;
  const active = list?.active ?? null;
  if (list && !active) return null;
  return (
    <SettingsGroup label={t("profiles.shown")}>
      {active ? (
        <ListRow
          inset={cardInset}
          cornerRadius={radius.lg}
          accessibilityRole="button"
          accessibilityLabel={t("profiles.changeLabel", { name: lineName(active, t) })}
          accessibilityState={{ expanded: opener.shown }}
          onPress={opener.open}
          style={styles.row}
          testID="shown-profile"
        >
          <ProfileMark line={active} size={MARK_SIZE} testID="shown-profile-mark" />
          <View style={styles.texts}>
            <Text numberOfLines={1} style={styles.name} testID="shown-profile-name">
              {lineName(active, t)}
            </Text>
            <Text numberOfLines={1} style={styles.role}>
              {lineRole(active, t)}
            </Text>
          </View>
          <View style={styles.change}>
            <Icon name="right-left" size={12} color={colors.button.text.label} />
            <Text style={styles.changeLabel}>{t("profiles.change")}</Text>
            {/* After "Change", which moves aside for it. */}
            {dot.shown ? <HintDot style={styles.dot} testID="shown-profile-hint" /> : null}
          </View>
        </ListRow>
      ) : (
        <View style={styles.waiting} testID="shown-profile-waiting" />
      )}
    </SettingsGroup>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: PADDING },
  waiting: { height: MARK_SIZE + 2 * PADDING },
  texts: { flex: 1, minWidth: 0 },
  name: { ...sans(600), fontSize: 17, color: colors.text.primary },
  role: { ...sans(500), marginTop: 2, fontSize: type.caption, color: colors.text.secondary },
  // As "Organise" of the profiles' list (ProfilesPanel.tsx), at least the touch's height.
  change: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44 },
  changeLabel: {
    ...sans(700),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.button.text.label
  },
  dot: { position: "relative" }
}));
