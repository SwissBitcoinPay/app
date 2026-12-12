import type { ReactNode } from "react";
import { Pressable, View } from "react-native";

import { makeStyles, radius, sans, stroke, type, useTheme } from "@/theme";

import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { Text } from "./Text";

type ChoiceCardProps = {
  title: string;
  description: string;
  /** Content of the 48 px round badge on the left (icon or image). */
  leading: ReactNode;
  onPress: () => void;
  /** While a choice is being followed: its title greyed, nothing pressed. */
  disabled?: boolean;
  /** The choice followed, waiting (the web app leaving for another page): a spinner. */
  waiting?: boolean;
  testID?: string;
};

/**
 * One of a few choices, each leading on at a tap ("What do you want to migrate?"): OptionCard's
 * card and badge, a chevron in place of its radio. While waiting, the choice pressed shows a
 * spinner in place of its chevron.
 */
export function ChoiceCard({
  title,
  description,
  leading,
  onPress,
  disabled = false,
  waiting = false,
  testID
}: ChoiceCardProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: waiting }}
      accessibilityLabel={`${title}. ${description}`}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
      style={styles.card}
    >
      <View style={styles.badge}>{leading}</View>
      <View style={styles.texts}>
        <Text style={[styles.title, disabled && styles.titleDisabled]}>{title}</Text>
        <Text style={styles.description}>{description}</Text>
      </View>
      <View style={styles.trailing}>
        {waiting ? (
          <Spinner size={16} testID={testID ? `${testID}-waiting` : undefined} />
        ) : (
          <Icon name="chevron-right" size={12} color={colors.text.tertiary} />
        )}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  // As OptionCard's, its border transparent: the same size as a card of a list of choices.
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    boxShadow: shadow.card,
    borderWidth: stroke.control,
    borderColor: "transparent",
    paddingVertical: 16,
    paddingHorizontal: 18
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.background.app,
    alignItems: "center",
    justifyContent: "center"
  },
  texts: { flex: 1, minWidth: 0, gap: 3 },
  title: {
    ...sans(700),
    fontSize: 16,
    color: colors.text.primary
  },
  titleDisabled: { color: colors.text.tertiary },
  description: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.45,
    color: colors.text.secondary
  },
  trailing: { width: 16, alignItems: "center", justifyContent: "center" }
}));
