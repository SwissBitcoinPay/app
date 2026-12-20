import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Text } from "@/components/ui/Text";
import { darkTheme, makeStyles, radius, sans, ThemeContext, type } from "@/theme";

import { HintDot } from "./HintBubble";
import { lineName, lineRole } from "./line-text";
import { useProfileList, type ProfileList, type ProfileLineView } from "./lines";
import { useProfilesOpener } from "./opener";
import { ProfileMark } from "./ProfileMark";

/** The mark of the profile shown, and the block's padding. */
const MARK_SIZE = 48;
const PADDING = 18;

/**
 * "Profile shown", first on a phone's "Settings" (an owner's, in till mode too, an employee's, a
 * card's, a card holder's), above its search: a block of ink, as the side bar where a computer
 * switches profiles, set apart from the settings. The profile shown, its mark, its name and its
 * role, then "Switch profile", which opens the profiles' list (the shell's: opener.ts) without the
 * passkey; the dot of the hint "Your cards are here" on that button (hint.ts). Its room kept while
 * the list is read; none outside a shell, nor while the profile shown has no line (one being
 * added). Left out during a search by its screens: the results right under the field.
 */
export function ShownProfileCard() {
  const styles = useStyles();
  const { t } = useTranslation();
  const opener = useProfilesOpener();
  const list = useProfileList();
  if (!opener) return null;
  const active = list?.active ?? null;
  if (list && !active) return null;
  return (
    <View style={styles.block} testID="shown-profile">
      {active && list ? (
        <>
          <View style={styles.profile}>
            <View style={styles.mark}>
              <ProfileMark line={active} size={MARK_SIZE} testID="shown-profile-mark" />
            </View>
            <View style={styles.texts}>
              <Text accessibilityRole="header" numberOfLines={1} style={styles.overline}>
                {t("profiles.shown")}
              </Text>
              <Text numberOfLines={1} style={styles.name} testID="shown-profile-name">
                {lineName(active, t)}
              </Text>
              <Text numberOfLines={1} style={styles.role}>
                {shownRole(list, active, t)}
              </Text>
            </View>
          </View>
          <View>
            {/* The block is ink in both themes: its button is the dark theme's ink one, light. */}
            <ThemeContext value={darkTheme}>
              <Button
                variant="ink"
                size="md"
                icon="right-left"
                accessibilityLabel={t("profiles.changeLabel", { name: lineName(active, t) })}
                onPress={opener.open}
                testID="shown-profile-change"
              >
                {t("profiles.change")}
              </Button>
            </ThemeContext>
            <HintDot onDark style={styles.dot} testID="shown-profile-hint" />
          </View>
        </>
      ) : (
        <View style={styles.waiting} testID="shown-profile-waiting" />
      )}
    </View>
  );
}

/** A card's role names its business, when the device has it ("Card · Lumen Café"). */
function shownRole(list: ProfileList, active: ProfileLineView, t: TFunction): string {
  const business =
    active.kind === "card"
      ? list.lines.find((line) => line.kind === "business" && line.line.slot === active.line.slot)
      : undefined;
  return business
    ? t("profiles.roles.cardOf", { business: lineName(business, t) })
    : lineRole(active, t);
}

const useStyles = makeStyles(({ colors }) => ({
  block: {
    gap: 16,
    padding: PADDING,
    borderRadius: radius.lg,
    backgroundColor: colors.sidebar.bg
  },
  profile: { flexDirection: "row", alignItems: "center", gap: 14 },
  mark: {
    width: MARK_SIZE,
    height: MARK_SIZE,
    borderRadius: MARK_SIZE / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.onDark.fill
  },
  texts: { flex: 1, minWidth: 0 },
  overline: {
    ...sans(700),
    fontSize: type.overline,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: colors.onDark.muted
  },
  name: { ...sans(700), marginTop: 2, fontSize: 19, color: colors.onDark.text },
  role: { ...sans(500), marginTop: 2, fontSize: type.caption, color: colors.sidebar.label },
  waiting: { height: MARK_SIZE + 16 + 56 },
  // On the button's top right corner, ringed in ink.
  dot: { top: -3, right: 6 }
}));
