import { createContext, useContext, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { usePanelShown } from "@/features/notifications/NotificationsProvider";
import { useHintBubbleShown } from "@/features/profiles/hint";
import { POS_COLUMN_WIDTH } from "@/features/terminal/PosFrame";

import { PREVIEW_CARD_WIDTH, PREVIEW_EDGE, PreviewDeck } from "./PreviewDeck";
import type { Audience } from "./registry";
import { usePreviews, type Previews } from "./usePreviews";

/*
 * Where the feature previews show (registry.ts), in one tree for both layouts (nothing is mounted
 * again when the window crosses the desktop width): on a computer, a stack of cards at the bottom
 * right of the content (PreviewDeck); on a phone, a dot on what opens the navigation's panel ("More"
 * of an owner's dock, the profile's chip of an employee's or a card's) and the previews at the top
 * of that panel (PreviewPhone.tsx).
 */

const NONE: Previews = { due: [], arrived: false, close: () => undefined, act: () => undefined };

const PreviewsContext = createContext<Previews>(NONE);

/** The previews of the shell's profile (FeaturePreviewsProvider); none outside a shell. */
export function useFeaturePreviews(): Previews {
  return useContext(PreviewsContext);
}

/**
 * The width from which a card fits beside the point of sale's column on a computer, at the bottom
 * right with PREVIEW_EDGE around it: (width − side bar) / 2 − column / 2 ≥ card + 2 × edge.
 */
export function posPreviewMinWidth(sidebar: number): number {
  return sidebar + POS_COLUMN_WIDTH + 2 * (PREVIEW_CARD_WIDTH + 2 * PREVIEW_EDGE);
}

/**
 * The previews of the shell's profile for `audience`, to its navigation and its PreviewHost.
 * `allowed`: they may show at all (the account unlocked; never in till mode). `calm`: the shell's
 * navigation is calm (AppShell's `hintAllowed`), to which this adds no panel open over the screens
 * (a sheet, a dialog), no bubble "Your cards are here" (src/features/profiles/hint.ts) and, on a
 * computer, room beside the point of sale's column (`current` "pos").
 */
export function FeaturePreviewsProvider({
  audience,
  allowed,
  calm,
  pos,
  sidebar,
  children
}: {
  audience: Audience;
  allowed: boolean;
  calm: boolean;
  /** The point of sale is the destination shown. */
  pos: boolean;
  /** The side bar's width on a computer. */
  sidebar: number;
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  const { width } = useWindowDimensions();
  const panel = usePanelShown();
  const bubble = useHintBubbleShown();
  const cramped = desktop && pos && width < posPreviewMinWidth(sidebar);
  const previews = usePreviews({ audience, allowed, calm: calm && !panel && !bubble && !cramped });
  return <PreviewsContext.Provider value={previews}>{children}</PreviewsContext.Provider>;
}

/** The previews of a computer, in the shell's window (over its screens, under its panels). */
export function PreviewHost() {
  const desktop = useIsDesktop();
  const previews = useFeaturePreviews();
  return desktop ? <PreviewDeck previews={previews} /> : null;
}
