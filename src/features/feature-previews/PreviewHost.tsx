import { createContext, useContext, type ReactNode } from "react";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { usePanelShown } from "@/features/notifications/NotificationsProvider";
import { useHintBubbleShown } from "@/features/profiles/hint";

import { PreviewDeck } from "./PreviewDeck";
import type { Audience } from "./registry";
import { usePreviews, type Previews } from "./usePreviews";

/*
 * Where the feature previews show (registry.ts), in one tree for both layouts (nothing is mounted
 * again when the window crosses the desktop width): on a computer, a stack of cards at the bottom
 * right of the content, over the screens, the point of sale's too, at any width (PreviewDeck); on a
 * phone, a dot on what opens the navigation's panel ("More" of an owner's dock, the profile's chip
 * of a card's) and the previews at the top of that panel (PreviewPhone.tsx). An employee's device
 * shows none: its shell has no provider.
 */

const NONE: Previews = {
  due: [],
  passed: 0,
  total: 0,
  arrived: false,
  close: () => undefined,
  act: () => undefined
};

const PreviewsContext = createContext<Previews>(NONE);

/** The previews of the shell's profile (FeaturePreviewsProvider); none outside a shell. */
export function useFeaturePreviews(): Previews {
  return useContext(PreviewsContext);
}

/**
 * The previews of the shell's profile for `audience`, to its navigation and its PreviewHost.
 * `allowed`: they may show at all (an owner's account, in till mode too; a card holder's, open).
 * `calm`: the shell's navigation is calm (AppShell's), to which this adds no panel open over the
 * screens (a sheet, a dialog) and no bubble "Your cards are here" (src/features/profiles/hint.ts).
 * `unlock`: the account's passkey while it is closed, for "Try it" (usePreviews).
 */
export function FeaturePreviewsProvider({
  audience,
  allowed,
  calm,
  unlock,
  children
}: {
  audience: Audience;
  allowed: boolean;
  calm: boolean;
  unlock: (() => Promise<boolean>) | null;
  children: ReactNode;
}) {
  const panel = usePanelShown();
  const bubble = useHintBubbleShown();
  const previews = usePreviews({ audience, allowed, calm: calm && !panel && !bubble, unlock });
  return <PreviewsContext.Provider value={previews}>{children}</PreviewsContext.Provider>;
}

/** The previews of a computer, in the shell's window (over its screens, under its panels). */
export function PreviewHost() {
  const desktop = useIsDesktop();
  const previews = useFeaturePreviews();
  return desktop ? <PreviewDeck previews={previews} /> : null;
}
