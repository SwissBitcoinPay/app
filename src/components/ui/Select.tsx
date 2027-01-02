import { Pressable, View, type StyleProp, type ViewStyle } from "react-native";

import { control, makeStyles, radius, sans, space, stroke, type, useTheme } from "@/theme";

import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { Text } from "./Text";
import { useHover } from "./useHover";

type SelectProps = {
  label?: string;
  value?: string | null;
  description?: string;
  placeholder?: string;
  onPress?: () => void;
  /** Not choosable: grey value, no press ("Settings": a check runs). */
  disabled?: boolean;
  /**
   * Its choice being saved ("Settings"): disabled, `Spinner` in
   * place of the chevron.
   */
  busy?: boolean;
  /** Why the choice is refused ("Required"), in the frame as TextField's `error`. */
  error?: string | null;
  /** Refused as `error`, the reason written elsewhere (two fields refused together): the frame alone. */
  invalid?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/** A recessed (sand) field that opens a list. The list itself is the caller's. */
export function Select({
  label,
  value,
  description,
  placeholder,
  onPress,
  disabled: disabledProp = false,
  busy = false,
  error,
  invalid = false,
  style,
  testID
}: SelectProps) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { hovered, hoverProps } = useHover();
  const disabled = disabledProp || busy;
  const filled = !!value;
  return (
    <View style={[styles.root, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          label ? `${label}, ${error || (value ?? placeholder ?? "")}` : undefined
        }
        accessibilityState={{ disabled, busy }}
        disabled={disabled}
        onPress={onPress}
        testID={testID}
        {...hoverProps}
        style={({ pressed }) => [
          styles.frame,
          {
            backgroundColor:
              !disabled && (hovered || pressed)
                ? colors.background.accentSubtle
                : colors.background.subtle
          },
          (!!error || invalid) && styles.frameError
        ]}
      >
        <View style={styles.values}>
          <Text
            numberOfLines={1}
            style={[
              styles.value,
              filled ? sans(700) : sans(500),
              { color: filled && !disabled ? colors.text.primary : colors.text.secondary }
            ]}
          >
            {filled ? value : placeholder}
          </Text>
          {filled && description ? (
            <Text numberOfLines={1} style={styles.description}>
              {description}
            </Text>
          ) : null}
        </View>
        {error ? (
          <Text accessibilityRole="alert" numberOfLines={1} style={styles.error}>
            {error}
          </Text>
        ) : null}
        {busy ? (
          <Spinner size={16} testID={testID && `${testID}-saving`} />
        ) : (
          <Icon name="chevron-down" size={13} color={colors.text.secondary} />
        )}
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { gap: space[4] },
  label: {
    ...sans(600),
    fontSize: type.fieldLabel,
    color: colors.text.secondary
  },
  frame: {
    height: control.md,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    gap: space[3]
  },
  // The border drawn inside the frame: its content stays in place.
  frameError: {
    borderWidth: stroke.control,
    borderColor: colors.danger.fg,
    paddingHorizontal: 18 - stroke.control
  },
  error: {
    ...sans(600),
    position: "absolute",
    left: 18 - stroke.control,
    right: 18,
    bottom: 4,
    fontSize: 10.5,
    lineHeight: 12.6,
    color: colors.danger.fg
  },
  values: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "baseline",
    gap: space[3]
  },
  value: { fontSize: type.body, flexShrink: 1 },
  description: {
    ...sans(500),
    fontSize: 12,
    color: colors.text.secondary,
    flexShrink: 1
  }
}));
