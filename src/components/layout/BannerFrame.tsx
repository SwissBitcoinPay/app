import { useContext, type ReactNode } from "react";
import { SafeAreaInsetsContext, useSafeAreaInsets } from "react-native-safe-area-context";

import { WindowInsetsContext } from "@/components/ui/overlay";

/**
 * Screens under a banner, which takes the status bar's room (`banner`, given its height; null: no
 * banner): they get a safe area without its top (a panel takes the window's back:
 * WindowInsetsContext).
 */
export function BannerFrame({
  banner,
  children
}: {
  banner: ((top: number) => ReactNode) | null;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const above = useContext(WindowInsetsContext);
  // One tree whether the banner shows or not: the screens are never mounted again as it comes or
  // goes (an invoice shown would be asked anew, the wallet connected again: AppShell.tsx).
  return (
    <>
      {banner?.(insets.top)}
      <WindowInsetsContext.Provider value={above ?? (banner ? insets : null)}>
        <SafeAreaInsetsContext.Provider value={banner ? { ...insets, top: 0 } : insets}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </WindowInsetsContext.Provider>
    </>
  );
}
