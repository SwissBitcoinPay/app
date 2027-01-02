import { useFocusEffect } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

/**
 * Calls `refresh` (memoized) each time the screen comes in sight: opened, back from a screen over
 * it, or from another app (the system's settings).
 */
export function useRefreshInSight(refresh: () => void): void {
  useFocusEffect(refresh);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
}
