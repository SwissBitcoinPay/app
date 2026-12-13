import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSyncExternalStore } from "react";

import { Logo } from "@/components/layout/Logo";
import { OverlayModal } from "@/components/ui/overlay";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { control, makeStyles, sans, tracked, type } from "@/theme";

import type { ProfileLineView } from "./lines";
import { ProfileMark } from "./ProfileMark";
import { lineName } from "./line-text";

/*
 * The screen of a switch to another profile slot while the app reloads (switch.ts): as the login's
 * loading screen (src/app/index.tsx), the profile's mark and name over the spinner. Held in
 * memory: the profiles' tile closes as the switch starts.
 */

let switching: ProfileLineView | null = null;
const listeners = new Set<() => void>();

/** Shows the switching screen for `line` (null: hides it, the switch failed). */
export function showSwitching(line: ProfileLineView | null): void {
  switching = line;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const MARK_SIZE = 72;
const MOBILE_LOGO_WIDTH = 168;

/** Over every screen while a switch reloads the app (mounted once, by the app's layout). */
export function SwitchingScreen() {
  const line = useSyncExternalStore(
    subscribe,
    () => switching,
    () => switching
  );
  const styles = useStyles();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const label =
    line?.kind === "card" || line?.kind === "addCard"
      ? t("profiles.openingCard")
      : t("account.progress.terminal");
  return (
    <OverlayModal mounted={line !== null} visible={line !== null} onRequestClose={() => undefined}>
      <View style={[StyleSheet.absoluteFill, styles.screen]} testID="profile-switching">
        <View style={[styles.logo, { marginTop: insets.top + 8 }]}>
          <Logo width={MOBILE_LOGO_WIDTH} />
        </View>
        <View style={styles.middle}>
          {line ? (
            <View style={styles.business}>
              <ProfileMark line={line} size={MARK_SIZE} />
              <Text style={styles.name} numberOfLines={2}>
                {lineName(line, t)}
              </Text>
            </View>
          ) : null}
          <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={label}
            style={styles.progress}
          >
            <Spinner />
            <Text style={styles.label}>{label}</Text>
          </View>
        </View>
      </View>
    </OverlayModal>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  screen: { backgroundColor: colors.background.app },
  logo: { alignItems: "center", height: control.min, justifyContent: "center" },
  middle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 36,
    paddingHorizontal: 24
  },
  business: { alignItems: "center", gap: 18 },
  name: {
    ...sans(700),
    fontSize: type.title,
    letterSpacing: tracked.title,
    color: colors.text.primary,
    textAlign: "center"
  },
  progress: { alignItems: "center", gap: 18 },
  label: { ...sans(500), fontSize: type.prose, color: colors.text.secondary, textAlign: "center" }
}));
