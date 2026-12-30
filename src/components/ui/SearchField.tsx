import { useTheme } from "@/theme";

import { IconButton } from "./IconButton";
import { TextField } from "./TextField";

/**
 * A search's field: its magnifying glass, then what is typed, a cross that empties it once there is
 * some. `onClose`: the cross shows from the start and calls it too (a field that opened in place of
 * something else, which it gives back: "Wallet"'s).
 */
export function SearchField({
  query,
  onChangeQuery,
  placeholder,
  clearLabel,
  maxLength,
  autoFocus,
  onFocus,
  onBlur,
  onEscape,
  onClose,
  testID,
  clearTestID
}: {
  query: string;
  onChangeQuery: (query: string) => void;
  placeholder: string;
  /** The cross's, for screen readers. */
  clearLabel: string;
  maxLength: number;
  autoFocus?: boolean;
  onFocus?: () => void;
  onBlur?: () => void;
  onEscape?: () => void;
  onClose?: () => void;
  testID: string;
  clearTestID: string;
}) {
  const { colors } = useTheme();
  return (
    <TextField
      value={query}
      onChangeText={onChangeQuery}
      placeholder={placeholder}
      icon="magnifying-glass"
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      maxLength={maxLength}
      autoFocus={autoFocus}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyPress={(event) => {
        if (event.nativeEvent.key === "Escape") onEscape?.();
      }}
      trailing={
        query !== "" || onClose ? (
          <IconButton
            icon="circle-xmark"
            size={15}
            color={colors.text.tertiary}
            label={clearLabel}
            onPress={() => {
              onChangeQuery("");
              onClose?.();
            }}
            overhang="right"
            testID={clearTestID}
          />
        ) : undefined
      }
      testID={testID}
    />
  );
}
