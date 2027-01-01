import { useLocalSearchParams, useNavigation, type Href } from "expo-router";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import { View, type StyleProp, type ViewInstance, type ViewStyle } from "react-native";

import { GlowFade } from "@/components/ui/GlowFade";
import { makeStyles, motion, radius, space } from "@/theme";

import {
  isSettingAnchor,
  type SearchRubric,
  type SettingAnchor as AnchorName,
  type SettingsSubScreen
} from "./settings-index";

/*
 * Where a search's result leads, once its page or tab shows: the block of its setting
 * (SettingAnchor), scrolled into sight and lit in apricot, or a computer's dialog of its rubric
 * ("Nostr relays", "Bitcoin node", "Verified domain"), opened. `nonce` tells a new request from the
 * last: the same result chosen again scrolls and lights its block again.
 */

export type SettingFocus =
  | { kind: "anchor"; anchor: AnchorName; nonce: number }
  | { kind: "dialog"; dialog: SettingsSubScreen; nonce: number };

/** What a page's scroll view does for a search (ScrollView, KeyboardAwareScrollView). */
type Scrollable = { scrollTo: (options: { y: number; animated: boolean }) => void };

type FocusScope = {
  focus: SettingFocus | null;
  scroll: RefObject<Scrollable | null>;
  content: RefObject<ViewInstance | null>;
};

const FocusContext = createContext<FocusScope | null>(null);

/** Above a block scrolled to: its glow (BLEED) and some air. */
const REVEAL_MARGIN = 24;

/** How far the glow spreads around its block. */
const BLEED = space[5];

/**
 * A phone's page opened by a search's result: the block its link names (`?focus=`), lit as the
 * page opens; null without one, or for a name that is not a setting's.
 */
export function useFocusParam(): Extract<SettingFocus, { kind: "anchor" }> | null {
  const { focus } = useLocalSearchParams<{ focus?: string }>();
  return useMemo(
    () => (isSettingAnchor(focus) ? { kind: "anchor", anchor: focus, nonce: 1 } : null),
    [focus]
  );
}

/**
 * Where a link to a phone's page of `rubric` leads on a computer: its tab of "Settings", the block
 * of `anchor` scrolled to and lit as on the phone's page (useTabLink).
 */
export function tabHref(rubric: SearchRubric, anchor?: AnchorName): Href {
  return { pathname: "/settings", params: { tab: rubric, ...(anchor ? { focus: anchor } : {}) } };
}

/**
 * A computer's "Settings" opened by tabHref: `show` its tab, among `rubrics`, and the block to
 * light, if any. Once: the parameters go then, so that the tab chosen next stays, and the same link
 * followed again shows it again. Anything else they hold is ignored.
 */
export function useTabLink<Rubric extends SearchRubric>(
  rubrics: readonly Rubric[],
  show: (rubric: Rubric, anchor: AnchorName | null) => void
): void {
  // Of this screen's own route: "Settings" stays mounted while another destination shows.
  const navigation = useNavigation<{
    setParams: (params: { tab: undefined; focus: undefined }) => void;
  }>();
  const { tab, focus } = useLocalSearchParams<{ tab?: string; focus?: string }>();
  useEffect(() => {
    if (tab === undefined) return;
    const rubric = rubrics.find((name) => name === tab);
    if (rubric) show(rubric, isSettingAnchor(focus) ? focus : null);
    navigation.setParams({ tab: undefined, focus: undefined });
  });
}

/**
 * The request of a page of settings (its tab, its phone's page), for the blocks inside it: `scroll`
 * is the page's scroll view, `content` a view at the top of what it scrolls, which the blocks are
 * measured from.
 */
export function SettingFocusProvider({
  focus,
  scroll,
  content,
  children
}: {
  focus: SettingFocus | null;
  scroll: RefObject<Scrollable | null>;
  content: RefObject<ViewInstance | null>;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ focus, scroll, content }), [focus, scroll, content]);
  return <FocusContext.Provider value={value}>{children}</FocusContext.Provider>;
}

/**
 * The request to open `dialog` (a computer's dialog of a rubric): its nonce, a new one each time it
 * is asked; null when it is not.
 */
export function useDialogRequest(dialog: SettingsSubScreen): number | null {
  const focus = useContext(FocusContext)?.focus ?? null;
  return focus?.kind === "dialog" && focus.dialog === dialog ? focus.nonce : null;
}

/**
 * Opens a computer's dialog (`open`) when a search asks for it (useDialogRequest), at once when
 * the rubric showing it mounts with the request; once per request.
 */
export function useOpenOnRequest(dialog: SettingsSubScreen, open: () => void): void {
  const request = useDialogRequest(dialog);
  const [seen, setSeen] = useState<number | null>(null);
  if (request !== seen) {
    setSeen(request);
    if (request !== null) open();
  }
}

/**
 * A setting's block a search leads to (`anchor`): when asked for, its page scrolls to it at once
 * (`scroll`: it is inside the page's scroll view; "Log out" at a computer's title is not) and it
 * lights in apricot (GlowFade), its glow spreading beyond its edges. Anywhere else, it is a plain
 * view.
 */
export function SettingAnchor({
  anchor,
  scroll = true,
  style,
  testID,
  children
}: {
  anchor: AnchorName;
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: ReactNode;
}) {
  const styles = useStyles();
  const scope = useContext(FocusContext);
  const view = useRef<ViewInstance>(null);
  const focus = scope?.focus;
  const nonce = focus?.kind === "anchor" && focus.anchor === anchor ? focus.nonce : null;
  // Until the glow's hold is over, a change of the block's place (what is above it read after
  // it showed) scrolls to it again.
  const settling = useRef(false);
  const reveal = () => {
    const node = view.current;
    const content = scope?.content.current;
    if (!scroll || !node || !content) return;
    node.measureLayout(
      content,
      (_x, y) =>
        scope?.scroll.current?.scrollTo({ y: Math.max(0, y - REVEAL_MARGIN), animated: false }),
      () => undefined
    );
  };
  const revealRef = useRef(reveal);
  useEffect(() => {
    revealRef.current = reveal;
  });
  useEffect(() => {
    if (nonce === null) return;
    settling.current = true;
    revealRef.current();
    const timer = setTimeout(() => (settling.current = false), motion.arrivalGlowHold);
    return () => {
      clearTimeout(timer);
      settling.current = false;
    };
  }, [nonce]);
  return (
    <View
      ref={view}
      collapsable={false}
      onLayout={() => {
        if (settling.current) revealRef.current();
      }}
      style={style}
      testID={testID}
    >
      {nonce !== null ? (
        <GlowFade key={nonce} style={styles.glow} testID="setting-arrival-glow" />
      ) : null}
      {children}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  glow: {
    top: -BLEED,
    right: -BLEED,
    bottom: -BLEED,
    left: -BLEED,
    borderRadius: radius.md
  }
}));
