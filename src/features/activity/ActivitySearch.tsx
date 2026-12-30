import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, StyleSheet, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  interpolate,
  LayoutAnimationConfig,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion
} from "react-native-reanimated";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { FADE_EASING } from "@/components/ui/Fold";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { DIALOG_EASING } from "@/components/ui/overlay";
import { outOfReach } from "@/components/ui/reach";
import { SearchField } from "@/components/ui/SearchField";
import { Spinner } from "@/components/ui/Spinner";
import { TableNoMatch } from "@/components/ui/TableNoMatch";
import { Text } from "@/components/ui/Text";
import { useEased } from "@/components/ui/useEased";
import { useHeldThroughFade } from "@/features/navigation/motion";
import { control, makeStyles, motion, radius, sans, space, type, useTheme } from "@/theme";

import type { SearchQuery } from "./search";

/** A transaction's hash (64) and a bitcoin address fit. */
const QUERY_MAX_LENGTH = 100;

/** The magnifying glass: in its button, then in the field (TextField's icon and its padding). */
const GLASS = 18;
const FIELD_GLASS = 13;
const FIELD_GLASS_CENTER = 26;

/** Desktop: the title's row under which "Export" gives its name up for its icon. */
const COMPACT_TITLE_WIDTH = 400;

/**
 * How far the search went: `searching` while older movements are still read, `incomplete` once a
 * part of the history could not be, `complete` once all of it was: only then is "none" told.
 */
export type SearchStatus = "searching" | "incomplete" | "complete";

/** The search of "Wallet"'s movements (search.ts), as WalletScreen holds it. */
export type ActivitySearch = {
  /** The field shows in place of the list's title. */
  open: boolean;
  query: string;
  onChangeQuery: (query: string) => void;
  onOpen: () => void;
  /** Closes the field, emptied. */
  onClose: () => void;
  /** What is looked for; null: the list shows as without a search. */
  parsed: SearchQuery | null;
  status: SearchStatus;
  /** The rows only the search lists (useOwnerActivity's `searchOnly`). */
  searchOnly: ReadonlySet<string>;
};

/**
 * The list's title row: `title`, the magnifying glass, then `action` ("Export"). The glass opens
 * the field in their place: it unrolls from the right as the glass slides to its left end, the
 * title fading out; closed, it rolls back. Always the same row on a desktop; on a phone, it takes
 * the field's height. With Reduce Motion, both only fade. A field already open as the row mounts
 * (back from an invoice) shows at once, without the keyboard once it holds something.
 */
export function SearchTitle({
  search,
  title,
  action,
  desktop,
  count = 0,
  onLayout
}: {
  search: ActivitySearch;
  title: ReactNode;
  /** `compact`: a desktop's row too narrow for its name. */
  action: (compact: boolean) => ReactNode;
  desktop: boolean;
  /** Desktop: how many rows are found, told at the field's right. */
  count?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const { open, query } = search;
  // Until it rolled back.
  const fieldShown = useHeldThroughFade(true, open, motion.searchUnfold) !== null;
  // Its placeholder waits until the glass slid past it.
  const [passed, setPassed] = useState(open);
  if (passed && !open) setPassed(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setPassed(true), motion.searchPlaceholderDelay);
    return () => clearTimeout(timer);
  }, [open]);
  const [row, setRow] = useState({ width: 0, height: 0 });
  const [glassLeft, setGlassLeft] = useState(0);
  const [fieldWidth, setFieldWidth] = useState(0);
  const unfolded = useEased(open ? 1 : 0, {
    duration: motion.searchUnfold,
    animate: !reduceMotion
  });
  const faded = useEased(open ? 1 : 0, { duration: motion.searchFade, easing: FADE_EASING });
  const titleShown = useEased(open ? 0 : 1, { duration: motion.fast, easing: FADE_EASING });

  const rootStyle = useAnimatedStyle(
    () => (desktop ? {} : { paddingTop: interpolate(unfolded.get(), [0, 1], [28, space[5]]) }),
    [desktop]
  );
  const rowStyle = useAnimatedStyle(
    () =>
      desktop ? {} : { minHeight: interpolate(unfolded.get(), [0, 1], [row.height, control.md]) },
    [desktop, row.height]
  );
  const titleStyle = useAnimatedStyle(() => ({ opacity: titleShown.get() }));
  // The button's own glass gives way to the one that slides.
  const buttonStyle = useAnimatedStyle(() => ({ opacity: unfolded.get() === 0 ? 1 : 0 }));
  const glassStyle = useAnimatedStyle(() => {
    const at = unfolded.get();
    return {
      opacity: at > 0 && at < 1 ? 1 : 0,
      transform: [
        {
          translateX: interpolate(
            at,
            [0, 1],
            [glassLeft + control.min / 2 - GLASS / 2, FIELD_GLASS_CENTER - GLASS / 2]
          )
        },
        { scale: interpolate(at, [0, 1], [1, FIELD_GLASS / GLASS]) }
      ]
    };
  }, [glassLeft]);
  const fieldStyle = useAnimatedStyle(
    () => ({
      opacity: reduceMotion ? faded.get() : interpolate(unfolded.get(), [0, 0.1], [0, 1], "clamp")
    }),
    [reduceMotion]
  );
  // The field stays in place: its box slides over it, clipping it, its left corners rounded.
  const rolled = Math.max(0, fieldWidth - control.min);
  const boxStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: (1 - unfolded.get()) * rolled }] }),
    [rolled]
  );
  const insideStyle = useAnimatedStyle(
    () => ({ transform: [{ translateX: (unfolded.get() - 1) * rolled }] }),
    [rolled]
  );

  const close = () => {
    Keyboard.dismiss();
    search.onClose();
  };
  return (
    <Animated.View
      onLayout={onLayout}
      style={[desktop ? styles.rootDesktop : styles.root, rootStyle]}
    >
      <Animated.View
        style={[styles.row, desktop && styles.rowDesktop, rowStyle]}
        onLayout={(event) => {
          const { width } = event.nativeEvent.layout;
          setRow((known) => (known.width === width ? known : { ...known, width }));
        }}
      >
        <Animated.View
          style={[
            styles.title,
            desktop && styles.titleDesktop,
            { pointerEvents: open ? "none" : "auto" },
            titleStyle
          ]}
          onLayout={(event) => {
            const { height } = event.nativeEvent.layout;
            setRow((known) => (known.height === height ? known : { ...known, height }));
          }}
          {...outOfReach(open)}
        >
          <View style={styles.titleText}>{title}</View>
          {/* Its 44 px targets taller than a phone's title: the row keeps the title's height. */}
          <View
            style={[styles.actions, desktop ? styles.actionsDesktop : styles.actionsMobile]}
            onLayout={(event) => setGlassLeft(event.nativeEvent.layout.x)}
          >
            <Animated.View style={buttonStyle}>
              <IconButton
                icon="magnifying-glass"
                size={GLASS}
                label={t("activity.search.placeholder")}
                onPress={search.onOpen}
                testID="activity-search-open"
              />
            </Animated.View>
            {action(desktop && row.width > 0 && row.width < COMPACT_TITLE_WIDTH)}
          </View>
        </Animated.View>
        {fieldShown ? (
          <Animated.View
            style={[
              styles.field,
              desktop && styles.fieldDesktop,
              { pointerEvents: open ? "auto" : "none" },
              fieldStyle
            ]}
            {...outOfReach(!open)}
          >
            <Animated.View
              style={[styles.box, desktop && styles.boxDesktop, boxStyle]}
              onLayout={(event) => setFieldWidth(event.nativeEvent.layout.width)}
            >
              <Animated.View style={insideStyle}>
                <SearchField
                  query={query}
                  onChangeQuery={search.onChangeQuery}
                  placeholder={passed || reduceMotion ? t("activity.search.placeholder") : ""}
                  clearLabel={t("activity.search.clear")}
                  maxLength={QUERY_MAX_LENGTH}
                  autoFocus={query === ""}
                  onBlur={() => {
                    if (query === "") search.onClose();
                  }}
                  onEscape={close}
                  onClose={close}
                  testID="activity-search"
                  clearTestID="activity-search-clear"
                />
              </Animated.View>
            </Animated.View>
            {desktop ? <SearchCount count={count} status={search.status} /> : null}
          </Animated.View>
        ) : null}
        <Animated.View style={[styles.glass, glassStyle]} aria-hidden>
          <Icon name="magnifying-glass" size={GLASS} color={colors.text.secondary} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

/** "4 transactions found", a spinner beside it while the search goes on; nothing without any. */
export function SearchCount({ count, status }: { count: number; status: SearchStatus }) {
  const styles = useStyles();
  const { t } = useTranslation();
  if (count === 0) return null;
  return (
    <View style={styles.count} accessibilityLiveRegion="polite">
      <Text numberOfLines={1} style={styles.countText} testID="activity-search-count">
        {t("activity.search.count", { count })}
      </Text>
      {status === "searching" ? <Spinner size={12} /> : null}
    </View>
  );
}

/** Under the rows found, or in their place: older movements are still read. */
export function SearchRunning() {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.running} accessibilityLiveRegion="polite" testID="activity-search-status">
      <Spinner size={16} />
      <Text style={styles.runningText}>{t("activity.search.searching")}</Text>
    </View>
  );
}

/** Above the rows found: a part of the history could not be read. */
export function SearchIncomplete() {
  const { t } = useTranslation();
  return (
    <Callout tone="warning" alert testID="activity-search-incomplete">
      {t("activity.search.incomplete")}
    </Callout>
  );
}

/** Nothing found in the whole history: `desktop`, in the table's card. */
export function SearchNone({ search, desktop }: { search: ActivitySearch; desktop: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const message = t("activity.search.none", { query: search.parsed?.typed ?? "" });
  if (desktop) {
    return (
      <TableNoMatch
        message={message}
        actionLabel={t("activity.search.clear")}
        onClear={search.onClose}
        testID="activity-search-none"
        clearTestID="activity-search-none-clear"
      />
    );
  }
  return (
    <View style={styles.none} testID="activity-search-none">
      <Text style={styles.noneText}>{message}</Text>
      <Button
        variant="secondary"
        size="sm"
        fullWidth={false}
        onPress={search.onClose}
        testID="activity-search-none-clear"
      >
        {t("activity.search.clear")}
      </Button>
    </View>
  );
}

/**
 * The list giving way to the rows found, and back: the one fades out as the other fades in. Fades
 * only: kept with Reduce Motion. Without a `search`, the list as it is.
 */
export function SearchFade({
  search,
  children
}: {
  search: Pick<ActivitySearch, "parsed"> | undefined;
  children: ReactNode;
}) {
  if (!search) return children;
  const ease = DIALOG_EASING.in;
  return (
    <LayoutAnimationConfig skipEntering>
      <Animated.View
        key={search.parsed === null ? "list" : "results"}
        entering={FadeIn.duration(motion.searchListIn)
          .easing(ease)
          .reduceMotion(ReduceMotion.Never)}
        exiting={FadeOut.duration(motion.fast).easing(ease).reduceMotion(ReduceMotion.Never)}
      >
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  root: { paddingBottom: 2 },
  rootDesktop: { flex: 1, minWidth: 0 },
  row: { justifyContent: "center" },
  rowDesktop: { height: control.md },
  title: { flexDirection: "row", alignItems: "center", gap: space[5] },
  // 10 px before the buttons at the row's right, as between them, of the row's 16.
  titleDesktop: { gap: 16, marginRight: -6 },
  titleText: { flex: 1, minWidth: 0 },
  actions: { flexDirection: "row", alignItems: "center" },
  actionsMobile: { gap: space[2], marginVertical: -12 },
  actionsDesktop: { gap: 10 },
  field: { position: "absolute", left: 0, right: 0, bottom: 0, height: control.md },
  fieldDesktop: { flexDirection: "row", alignItems: "center", gap: 16 },
  box: { overflow: "hidden", borderRadius: radius.md },
  boxDesktop: { width: 400, minWidth: 200, flexShrink: 1 },
  glass: {
    ...StyleSheet.absoluteFill,
    right: undefined,
    width: GLASS,
    justifyContent: "center",
    pointerEvents: "none"
  },
  count: { flexDirection: "row", alignItems: "center", gap: 7, flexShrink: 0 },
  countText: { ...sans(600), fontSize: type.caption, color: colors.text.secondary },
  running: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    paddingTop: space[7]
  },
  runningText: { ...sans(500), fontSize: type.prose, color: colors.text.secondary },
  none: { alignItems: "flex-start", gap: space[5], paddingTop: space[8] },
  noneText: { ...sans(500), fontSize: type.prose, color: colors.text.secondary }
}));
