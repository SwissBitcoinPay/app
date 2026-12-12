import { Redirect } from "expo-router";
import { View } from "react-native";

import { MigrationChoice } from "@/features/migration/MigrationChoice";
import { useTerminalProfile } from "@/features/terminal/profile-cache";
import { makeStyles } from "@/theme";

/**
 * "What do you want to migrate?" (MigrationChoice.tsx): the welcome screen's "Migrate from Swiss
 * Bitcoin Pay". Only for a device not prepared for an account yet (as the welcome screen): one
 * that is leads to the launch screen, a link included.
 */
export default function MigrationChoiceScreen() {
  const styles = useStyles();
  const profile = useTerminalProfile({ follow: false });
  // Read from the device's storage: an instant.
  if (profile === undefined) return <View style={styles.blank} />;
  if (profile) return <Redirect href="/" />;
  return <MigrationChoice />;
}

const useStyles = makeStyles(({ colors }) => ({
  blank: { flex: 1, backgroundColor: colors.background.app }
}));
