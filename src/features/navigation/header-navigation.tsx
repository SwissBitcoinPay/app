import { createContext, useContext } from "react";
import { useTranslation } from "react-i18next";

import { useFeaturePreviews } from "@/features/feature-previews/PreviewHost";
import { PreviewDot } from "@/features/feature-previews/PreviewPhone";
import { HINT_DOT, HintDot } from "@/features/profiles/HintBubble";
import type { HeaderAction } from "@/features/terminal/PosFrame";
import { makeStyles, useTheme } from "@/theme";

import { DESTINATION_ICONS, type Destination } from "./destinations";

/**
 * A card's phone (a card's profile, a card holder's account) has no dock: its two destinations
 * lead to each other from their headers (AppShell's `navigate`). Null with a dock or the side bar.
 */
export const HeaderNavigationContext = createContext<((destination: Destination) => void) | null>(
  null
);

/**
 * The header's ways between "Cards" and "Settings" on a card's phone: `settings`, on the right of
 * "Cards" (its icon in the side bar), and `cards`, back from "Settings"; null where the navigation
 * has them (a dock, the side bar). "Settings" carries what a dock's chip carries: the dot of the
 * hint "Your cards are here" (the profiles' list opens from "Settings": ShownProfileCard.tsx), or
 * the previews' of the new features (shown at the top of that list).
 */
export function useHeaderNavigation(): { settings: HeaderAction; cards: HeaderAction } | null {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const navigate = useContext(HeaderNavigationContext);
  const previews = useFeaturePreviews();
  if (navigate === null) return null;
  const label = t("navigation.destinations.settings");
  return {
    settings: {
      icon: DESTINATION_ICONS.settings,
      label: previews.arrived
        ? t("featurePreviews.withCount", { label, count: previews.due.length })
        : label,
      onPress: () => navigate("settings"),
      badge: (
        <>
          <HintDot ring={colors.background.app} style={styles.dot} testID="header-settings-hint" />
          <PreviewDot
            shown={previews.arrived}
            ring={colors.background.app}
            style={styles.dot}
            testID="header-settings-preview"
          />
        </>
      ),
      testID: "header-settings"
    },
    cards: {
      icon: "arrow-left",
      label: t("common.back"),
      onPress: () => navigate("cards"),
      testID: "header-cards"
    }
  };
}

/** The header's icon, in its target pulled past the header's edge (IconButton's `overhang`). */
const ICON = 17;
const TARGET = 44;
const OVERHANG = 12;

// 3 pt past the icon's top right corner, as on a dock's chip (ProfileChip.tsx), ringed in the
// screen's background.
const useStyles = makeStyles(() => ({
  dot: {
    top: (TARGET - ICON) / 2 - 3 - (HINT_DOT - 10) / 2,
    right: (TARGET - ICON) / 2 - OVERHANG - 3 - (HINT_DOT - 10) / 2
  }
}));
