import type { ReactNode } from "react";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, radius, sans, useTheme } from "@/theme";

/**
 * What a computer leaves to the phone: a computer reads no NFC card, nor does an iPad
 * (useReadsCards.ts). `footer`: under the words, in their column ("Add a card": where to get the
 * app, AddCardDialog.tsx).
 */
export function ComputerNote({ children, footer }: { children: string; footer?: ReactNode }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.note}>
      <Icon name="mobile-screen-button" size={15} color={colors.text.secondary} />
      <View style={styles.words}>
        <Text style={styles.text}>{children}</Text>
        {footer}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  note: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.background.app
  },
  words: { flex: 1, minWidth: 0 },
  text: { ...sans(500), fontSize: 13, lineHeight: 20, color: colors.text.note }
}));
