import { Stack } from "expo-router";

import { usePosEntry } from "@/features/terminal/pos";
import { useTheme } from "@/theme";

/**
 * The point of sale: the keypad, then the invoice. Its
 * profile and state come from the app's layout (`(app)/_layout.tsx`), which also draws the
 * navigation around it.
 */
export default function PosLayout() {
  const { colors } = useTheme();
  // The invoice draws its arrival from the keypad itself (KeypadEntry.tsx), and leaves as any.
  const entering = usePosEntry() !== null;
  return (
    <Stack
      screenOptions={({ route }) => ({
        headerShown: false,
        contentStyle: { backgroundColor: colors.background.app },
        animation: entering && route.name === "charge" ? "none" : "default"
      })}
    />
  );
}
