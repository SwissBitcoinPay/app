import { useEffect, useState, type ReactNode } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  LayoutAnimationConfig,
  LinearTransition,
  ReduceMotion,
  useReducedMotion
} from "react-native-reanimated";

import { Callout } from "@/components/ui/Callout";
import { NAV_EASING } from "@/components/ui/easing";
import { Fold } from "@/components/ui/Fold";
import { IconButton } from "@/components/ui/IconButton";
import { StateDot } from "@/components/ui/StateDot";
import { StatusPill } from "@/components/ui/StatusPill";
import { Text } from "@/components/ui/Text";
import { MAX_RELAYS, RELAY_TEST_TIMEOUT_MS } from "@/config/relays";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatDecimal, formatInteger } from "@/lib/locale/format";
import {
  mayBeOnLocalNetwork,
  normalizeRelayUrl,
  relayUrlError,
  sameRelayList,
  type RelayUrlError
} from "@/lib/relays/list";
import {
  cardInset,
  makeStyles,
  mono,
  motion,
  type PaymentState,
  radius,
  sans,
  space,
  type ThemeColors,
  type,
  useTheme
} from "@/theme";

import {
  relayStatus,
  testRelays,
  testRelaysAskingAccess,
  timedOut,
  useLocalNetworkPermission,
  useRelayStatuses,
  useRelayTests,
  type RelayStatus,
  type RelayTest
} from "./relay-test";

/*
 * The list of relays as "Settings" edits it: a draft of the saved list, a
 * light per relay (relay-test.ts), the trash to remove one (never the last), an address to add
 * (`wss://` fixed, complete, not listed yet), "Test the connection" for all of them, and
 * "Save", greyed while the draft is the saved list, while a test runs and while a relay
 * is red. Shared by the mobile screen, the desktop dialog and
 * "Advanced settings" before the sign-in. On the web,
 * "Test the connection" first asks the browser for local network access when the list holds a
 * relay it may count as one of the local network (testRelaysAskingAccess), and while such a relay
 * is red, a note says how to allow it: in the site's settings once the browser blocks it, by
 * testing again while it can still ask. Under each address, its status in words, or once the
 * relay answered, a pill for its read and one for its write ("Reading", "Writing": green, red, or
 * turning while the write is under way) and how long it took or why it failed. A relay that
 * refuses to give a key's records to another key ("Reading refused", relay-test.ts) is red as an
 * unreachable one, a note says why; one that answers but does not take the write ("Does not
 * save") is red too, a callout above the list says how many and what to do. "Save" first tests
 * the relays not tested yet: a list holding a red relay is never saved, its points of sale,
 * employees and payers could read nothing there, or the app write nothing.
 *
 * Their motion (useResultMotion): a relay's new result fades in over its last (its pills, its
 * light), then once the test is done, the callout fades in and what follows it slides down to
 * its new place. With Reduce Motion, the results change at once and the callout only fades. A
 * relay removed folds away where it was, one added folds in (useShownRows); with Reduce Motion,
 * they go and come at once.
 */

const LIGHT: Record<RelayStatus, PaymentState> = {
  reachable: "settled",
  untested: "underpaid",
  testing: "underpaid",
  readonly: "canceled",
  unreachable: "canceled",
  restricted: "canceled"
};

/** Red: unreachable, refusing the reads the app makes there, or not taking its writes. */
function isRed(status: RelayStatus): boolean {
  return status === "unreachable" || status === "restricted" || status === "readonly";
}

/**
 * How the relays' results come and go (see above); undefined: at once. What shows them is inside a
 * LayoutAnimationConfig skipping its first entering (ResultsMotion): the results of an earlier
 * test are there at once when the list opens, only those that come later fade in.
 */
export function useResultMotion() {
  const reduceMotion = useReducedMotion();
  // Reanimated drops layout animations with Reduce Motion by default: the callout's fade stays.
  const fade = (duration: number) =>
    FadeIn.duration(duration).easing(NAV_EASING).reduceMotion(ReduceMotion.Never);
  return {
    /** A relay's new result (a pill, a light, a delay). */
    resultIn: reduceMotion ? undefined : fade(motion.activityFade),
    resultOut: reduceMotion
      ? undefined
      : FadeOut.duration(motion.activityFade).easing(NAV_EASING).reduceMotion(ReduceMotion.Never),
    /** The callout of the relays that do not save. */
    calloutIn: fade(reduceMotion ? CALLOUT_REDUCED_FADE_MS : motion.activityFold),
    /** What follows the callout, to its new place. */
    slide: reduceMotion
      ? undefined
      : LinearTransition.duration(motion.activityFold).easing(NAV_EASING),
    /** The note under the list, once the list moved. */
    noteIn: reduceMotion ? undefined : fade(motion.activityFade).delay(NOTE_DELAY_MS)
  };
}

/**
 * The results' motion in a row folding away (`leaving`): none. On the web, a view unmounted with
 * an `exiting` animation is copied onto an ancestor, where it was, to fade out there: a removed
 * row's light and pills would stay over the row that takes its place. Reanimated reads `exiting`
 * as the view unmounts, so it is dropped as soon as the row starts leaving.
 */
function stillResults<Motion extends { resultIn: unknown; resultOut: unknown }>(
  motion: Motion,
  leaving: boolean
): Motion {
  return leaving ? { ...motion, resultIn: undefined, resultOut: undefined } : motion;
}

/** With Reduce Motion, the callout still fades in, this fast. */
const CALLOUT_REDUCED_FADE_MS = 150;
/** The note under the list fades in this long after the test's results. */
const NOTE_DELAY_MS = 120;

/**
 * A relay's light: green reachable, yellow not tested or being tested (pulsing), red read-only,
 * unreachable or restricted. A new one fades in over the last; in a row folding away (`leaving`),
 * none fades: see stillResults.
 */
export function RelayLight({
  status,
  leaving = false
}: {
  status: RelayStatus;
  leaving?: boolean;
}) {
  const styles = useStyles();
  const { resultIn, resultOut } = stillResults(useResultMotion(), leaving);
  return (
    <Animated.View key={LIGHT[status]} entering={resultIn} exiting={resultOut}>
      <StateDot
        state={LIGHT[status]}
        pulsing={status === "testing"}
        style={styles.light}
        testID={`relay-light-${status}`}
      />
    </Animated.View>
  );
}

export type RelaysEditor = {
  draft: readonly string[];
  /** The relay's last test: its status and how long it took. */
  result: (relay: string) => RelayTest;
  /** Adds the address typed (with or without `wss://`): its error, or null once added. */
  add: (input: string) => RelayUrlError | "tooMany" | null;
  remove: (relay: string) => void;
  test: () => void;
  testing: boolean;
  /** A relay of the draft is red: "Save" waits for it to be removed. */
  unreachable: boolean;
  /** A relay of the draft refuses the reads the app makes there: a note says why it is red. */
  restricted: boolean;
  /**
   * How many relays of the draft answer but did not take the test's write: a callout says so above
   * the list. 0 while a test runs.
   */
  readonly: number;
  /**
   * Before "Save": tests the draft's relays not tested yet, and resolves with whether the
   * draft may be saved (every relay green). Never rejects.
   */
  check: () => Promise<boolean>;
  /**
   * Web: the browser blocks this site's access to the local network, and a relay it may count as
   * one of it is red: a note says where to allow it.
   */
  localNetworkBlocked: boolean;
  /**
   * Web: the browser may still ask for local network access (its request dismissed or left
   * unanswered, or the relay's name not resolving here to a local address: nothing tells them
   * apart), and a relay it may count as one of the local network is red: a note says to test again
   * and allow it, or else to check that this device is on the relay's network.
   */
  localNetworkNotAllowed: boolean;
  /** The draft is the saved list. */
  clean: boolean;
  /** "Save" is greyed. */
  blocked: boolean;
  full: boolean;
  /** Back to the saved list ("Cancel"). */
  reset: () => void;
};

/** A draft of `saved`, started again whenever `saved` changes (saved here or elsewhere). */
export function useRelaysEditor(saved: readonly string[]): RelaysEditor {
  const result = useRelayTests();
  const status = (relay: string) => result(relay).status;
  const localNetwork = useLocalNetworkPermission();
  const [draft, setDraft] = useState<{ from: readonly string[]; list: readonly string[] }>({
    from: saved,
    list: saved
  });
  const [testing, setTesting] = useState(false);
  // Another saved list (this screen saved it, another device changed it): the draft follows.
  const current = sameRelayList(draft.from, saved);
  if (!current) setDraft({ from: saved, list: saved });
  const list = current ? draft.list : saved;
  const unreachable = list.some((relay) => isRed(status(relay)));
  const restricted = list.some((relay) => status(relay) === "restricted");
  const readonly = list.filter((relay) => status(relay) === "readonly").length;
  const localUnreachable =
    !testing && list.some((relay) => mayBeOnLocalNetwork(relay) && status(relay) === "unreachable");
  const clean = sameRelayList(list, saved);
  return {
    draft: list,
    // Each relay's own light, as soon as it answered (relay-test.ts), not all at the test's end.
    result,
    add: (input) => {
      const error = relayUrlError(input, list);
      if (error) return error;
      if (list.length >= MAX_RELAYS) return "tooMany";
      const url = normalizeRelayUrl(input)!;
      setDraft({ from: saved, list: [...list, url] });
      return null;
    },
    remove: (relay) => {
      if (list.length <= 1) return;
      setDraft({ from: saved, list: list.filter((other) => other !== relay) });
    },
    test: () => {
      if (testing) return;
      setTesting(true);
      void testRelaysAskingAccess(list).finally(() => setTesting(false));
    },
    check: async () => {
      // Tested in this launch, green or red: known. The others are tested now (a relay added, a
      // list never tested), as "Test the connection" does.
      const pending = list.filter((relay) => {
        const known = status(relay);
        return known !== "reachable" && !isRed(known);
      });
      if (pending.length > 0) {
        setTesting(true);
        try {
          await testRelaysAskingAccess(pending);
        } finally {
          setTesting(false);
        }
      }
      // The tests as they are now, not as this render saw them.
      return list.every((relay) => relayStatus(relay) === "reachable");
    },
    testing,
    unreachable: !testing && unreachable,
    restricted: !testing && restricted,
    readonly: testing ? 0 : readonly,
    localNetworkBlocked: localUnreachable && localNetwork === "denied",
    localNetworkNotAllowed: localUnreachable && localNetwork === "prompt",
    clean,
    blocked: clean || testing || unreachable,
    full: list.length >= MAX_RELAYS,
    reset: () => setDraft({ from: saved, list: saved })
  };
}

/** Tests `relays` once when shown (a read-only list, a summary), unless they were tested. */
export function useTestOnce(relays: readonly string[]): void {
  const status = useRelayStatuses();
  const untested = relays.filter((relay) => status(relay) === "untested");
  const key = untested.join(" ");
  useEffect(() => {
    if (key !== "") void testRelays(key.split(" "));
  }, [key]);
}

/** A delay as the relays' lines write it, in the device locale: "186 ms", "1,34 s". */
function formatDelay(ms: number, languageTag: string, t: TFunction): string {
  return ms < 1000
    ? t("relays.milliseconds", { value: formatInteger(ms, languageTag) })
    : t("relays.seconds", { value: formatDecimal(ms / 1000, 2, languageTag) });
}

/** Why a relay that answered did not take the write, in a word: "refused", "> 8 s". */
function writeDetail(test: RelayTest, languageTag: string, t: TFunction): string | null {
  switch (test.write) {
    case "refused":
      return t("relays.check.refused");
    case "timeout":
      return t("relays.check.over", {
        duration: formatDelay(RELAY_TEST_TIMEOUT_MS, languageTag, t)
      });
    default:
      return null;
  }
}

/**
 * The line under a relay's address, in words: "Connected · 186 ms", "Does not save · refused",
 * "Unreachable · no answer in 8 s" (a failure sooner: "Unreachable"), "Reading refused",
 * "Testing", "Not tested". Shown as it is until the relay answered (then its pills, RelayChecks);
 * read with the address by screen readers whatever is shown.
 */
function relayLine(test: RelayTest, languageTag: string, t: TFunction): string {
  const status = t(`relays.status.${test.status}`);
  if (test.status === "reachable" && test.elapsedMs !== null) {
    return t("relays.statusDetail", {
      status,
      detail: formatDelay(test.elapsedMs, languageTag, t)
    });
  }
  const write = test.status === "readonly" ? writeDetail(test, languageTag, t) : null;
  if (write !== null) return t("relays.statusDetail", { status, detail: write });
  if (timedOut(test)) {
    return t("relays.statusDetail", {
      status,
      detail: t("relays.noAnswer", {
        duration: formatDelay(RELAY_TEST_TIMEOUT_MS, languageTag, t)
      })
    });
  }
  return status;
}

function lineColors(colors: ThemeColors): Record<RelayStatus, string> {
  return {
    reachable: colors.state.settled.fg,
    untested: colors.text.secondary,
    testing: colors.text.secondary,
    readonly: colors.danger.fg,
    unreachable: colors.danger.fg,
    restricted: colors.danger.fg
  };
}

/** A pill of RelayChecks: done, failed, or under way. */
type Check = "done" | "failed" | "pending";

const CHECK_PILLS: Record<Check, { state: PaymentState; sign: "check" | "ban" | "spinner" }> = {
  done: { state: "settled", sign: "check" },
  failed: { state: "canceled", sign: "ban" },
  pending: { state: "underpaid", sign: "spinner" }
};

/**
 * Once a relay answered: its read's pill, its write's (none when the read was refused: the write
 * is not tried), then how long it took (green) or why it failed (red). Null before (RelayRows shows
 * its line), and for a relay unreachable.
 */
function relayChecks(
  test: RelayTest,
  languageTag: string,
  t: TFunction
): { read: Check; write: Check | null; detail: string | null } | null {
  switch (test.status) {
    case "testing":
      return test.read ? { read: "done", write: "pending", detail: null } : null;
    case "reachable":
      return {
        read: "done",
        write: "done",
        detail: test.elapsedMs === null ? null : formatDelay(test.elapsedMs, languageTag, t)
      };
    case "readonly":
      return { read: "done", write: "failed", detail: writeDetail(test, languageTag, t) };
    case "restricted":
      return { read: "failed", write: null, detail: t("relays.check.readRefused") };
    default:
      return null;
  }
}

/**
 * A relay's pills (relayChecks), each new one fading in over the last (none in a row folding
 * away, `leaving`: see stillResults). Hidden from screen readers: the address's label says the
 * same (relayLine).
 */
function RelayChecks({
  checks,
  color,
  leaving,
  testID
}: {
  checks: NonNullable<ReturnType<typeof relayChecks>>;
  color: string;
  leaving: boolean;
  testID: string | undefined;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { resultIn, resultOut } = stillResults(useResultMotion(), leaving);
  const pill = (check: Check, label: string, name: string) => (
    <Animated.View
      key={`${name}-${check}`}
      entering={resultIn}
      exiting={resultOut}
      testID={testID && `${testID}-${name}-${check}`}
    >
      <StatusPill
        size="xs"
        state={CHECK_PILLS[check].state}
        sign={CHECK_PILLS[check].sign}
        label={label}
      />
    </Animated.View>
  );
  return (
    <View
      style={styles.checks}
      aria-hidden
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={testID}
    >
      {pill(checks.read, t("relays.check.read"), "read")}
      {checks.write ? pill(checks.write, t("relays.check.write"), "write") : null}
      {checks.detail ? (
        <Animated.View key={checks.detail} entering={resultIn} style={styles.checkDetailBox}>
          <Text numberOfLines={1} style={[styles.checkDetail, { color }]}>
            {checks.detail}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** A row folds away over motion.activityFold: its last frames, this long after. */
const FOLD_END_MS = 50;
/** How long a row takes to fold in or away, its last frames included. */
export const ROW_FOLD_MS = motion.activityFold + FOLD_END_MS;

/** A row of RelayRows: a relay of the draft, or one it just lost (`leaving`). */
type ShownRow = { relay: string; leaving: boolean; entering: boolean };

/**
 * The rows that follow `draft` from `rows`: the draft's relays in its order, each relay it lost
 * leaving, after the relay of the draft it followed (before them all when none did). A relay new
 * to the rows enters; one back while it was leaving is a row of the draft again, the same.
 */
function followDraft(rows: readonly ShownRow[], draft: readonly string[]): ShownRow[] {
  const listed = new Set(draft);
  const before = new Map(rows.map((row) => [row.relay, row]));
  const leavingAfter = new Map<string | null, ShownRow[]>();
  let after: string | null = null;
  for (const row of rows) {
    if (listed.has(row.relay)) {
      after = row.relay;
      continue;
    }
    leavingAfter.set(after, [...(leavingAfter.get(after) ?? []), { ...row, leaving: true }]);
  }
  const followed = [...(leavingAfter.get(null) ?? [])];
  for (const relay of draft) {
    const row = before.get(relay);
    followed.push({ relay, leaving: false, entering: row ? row.entering && !row.leaving : true });
    followed.push(...(leavingAfter.get(relay) ?? []));
  }
  return followed;
}

/** `draft`'s rows, none leaving nor entering. */
function rowsOf(draft: readonly string[]): ShownRow[] {
  return draft.map((relay) => ({ relay, leaving: false, entering: false }));
}

/**
 * The rows RelayRows shows (adjusted while rendering): the draft's, and the relays it just lost,
 * each where it was, folding away until ROW_FOLD_MS after the last of them left (then gone). A
 * relay the draft gains once shown (added here, or listed by another device) folds in; those of
 * the first render never do. With `animate` false (Reduce Motion), the draft as it is.
 */
function useShownRows(draft: readonly string[], animate: boolean): readonly ShownRow[] {
  const [shown, setShown] = useState(() => ({ draft, rows: rowsOf(draft) }));
  let rows = shown.rows;
  if (!sameRelayList(shown.draft, draft)) {
    rows = animate ? followDraft(shown.rows, draft) : rowsOf(draft);
    setShown({ draft, rows });
  }
  // Every relay that leaves starts the wait again: the rows leaving go together, all folded.
  const leaving = rows
    .filter((row) => row.leaving)
    .map((row) => row.relay)
    .join(" ");
  useEffect(() => {
    if (leaving === "") return;
    const timer = setTimeout(
      () =>
        setShown((current) => ({
          draft: current.draft,
          rows: current.rows.filter((row) => !row.leaving)
        })),
      ROW_FOLD_MS
    );
    return () => clearTimeout(timer);
  }, [leaving]);
  return rows;
}

/**
 * The draft's relays, each with its light, its address (mono, cut at the end), its status and
 * delay under it, and its trash: `card` on mobile (rows of 64 in a card), `lines` in the desktop
 * dialog (rows of 60 between hairlines). A relay removed folds away where it was (its content
 * fading), out of reach meanwhile, and one added folds in (Fold, useShownRows): the rows under
 * it, the list and what holds it follow its height frame by frame. What depends on a row's place
 * (its testIDs, the last row's hairline, the last relay's trash greyed) is read from the draft.
 */
export function RelayRows({
  editor,
  variant
}: {
  editor: RelaysEditor;
  variant: "card" | "lines";
}) {
  const styles = useStyles();
  const { slide } = useResultMotion();
  const reduceMotion = useReducedMotion();
  const rows = useShownRows(editor.draft, !reduceMotion);
  const indexes = new Map(editor.draft.map((relay, index) => [relay, index]));
  const one = editor.draft.length === 1;
  return (
    // `slide`: the list moves down as the callout above it comes. Its own size never changes in a
    // React commit as rows come and go, only frame by frame as they fold: changed in a commit, it
    // would run `slide`, which the web draws as a scale of the whole list (its rows stretched).
    <Animated.View
      layout={slide}
      style={variant === "card" ? styles.card : styles.lines}
      testID="relay-rows"
    >
      {rows.map((row, place) => {
        const index = row.leaving ? null : indexes.get(row.relay)!;
        const last = index === null ? place === rows.length - 1 : index === editor.draft.length - 1;
        return (
          <Fold key={row.relay} open={!row.leaving} enter={row.entering}>
            <RelayRow
              relay={row.relay}
              test={editor.result(row.relay)}
              index={index}
              separated={variant === "lines" || !last}
              variant={variant}
              one={one}
              onRemove={() => editor.remove(row.relay)}
            />
          </Fold>
        );
      })}
    </Animated.View>
  );
}

/**
 * A row of RelayRows. `index`: its place in the draft, null while it folds away, which keeps what
 * it showed (a result that comes meanwhile is not drawn), without testIDs.
 */
function RelayRow({
  relay,
  test,
  index,
  separated,
  variant,
  one,
  onRemove
}: {
  relay: string;
  test: RelayTest;
  index: number | null;
  separated: boolean;
  variant: "card" | "lines";
  one: boolean;
  onRemove: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const leaving = index === null;
  const [held, setHeld] = useState(test);
  if (!leaving && held !== test) setHeld(test);
  const shown = leaving ? held : test;
  const line = relayLine(shown, languageTag, t);
  const checks = relayChecks(shown, languageTag, t);
  return (
    <View
      style={[variant === "card" ? styles.cardRow : styles.lineRow, separated && styles.separated]}
      accessible={false}
    >
      <View style={styles.texts}>
        <View style={styles.firstLine}>
          <RelayLight status={shown.status} leaving={leaving} />
          <Text
            numberOfLines={1}
            style={styles.address}
            accessibilityLabel={t("relays.statusLabel", { relay, status: line })}
          >
            {relay}
          </Text>
        </View>
        {/* Read with the address (its label): hidden from screen readers. */}
        {checks ? (
          <RelayChecks
            checks={checks}
            color={shown.status === "reachable" ? colors.text.secondary : colors.danger.fg}
            leaving={leaving}
            testID={leaving ? undefined : `relay-checks-${index}`}
          />
        ) : (
          <Text
            numberOfLines={1}
            style={[styles.line, { color: lineColors(colors)[shown.status] }]}
            aria-hidden
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            testID={leaving ? undefined : `relay-line-${index}`}
          >
            {line}
          </Text>
        )}
      </View>
      <IconButton
        icon="trash-can"
        label={t("relays.removeLabel", { relay })}
        size={16}
        disabled={one}
        onPress={onRemove}
        testID={leaving ? undefined : `remove-relay-${index}`}
      />
    </View>
  );
}

/**
 * Above the list, once a test is done: how many relays of the draft answer but do not take the
 * app's writes, and what to do. Fades in.
 */
export function ReadonlyCallout({ editor }: { editor: RelaysEditor }) {
  const { t } = useTranslation();
  const { calloutIn } = useResultMotion();
  const count = editor.readonly;
  if (count === 0) return null;
  return (
    <Animated.View entering={calloutIn}>
      <Callout tone="error" title={t("relays.readonly.title", { count })} testID="relays-readonly">
        {t("relays.readonly.body", { count })}
      </Callout>
    </Animated.View>
  );
}

/** Under the list: why the trash or "Save" is greyed. */
export function RelayNotes({ editor }: { editor: RelaysEditor }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { slide, noteIn } = useResultMotion();
  return (
    <>
      {editor.draft.length === 1 ? (
        <Animated.View layout={slide}>
          <Text style={styles.note}>{t("relays.keepOne")}</Text>
        </Animated.View>
      ) : null}
      {editor.unreachable ? (
        <Animated.View layout={slide} entering={noteIn}>
          <Text style={[styles.note, styles.noteDanger]} testID="relays-unreachable">
            {t("relays.removeUnreachable")}
          </Text>
        </Animated.View>
      ) : null}
      {editor.restricted ? (
        <Animated.View layout={slide} entering={noteIn}>
          <Text style={[styles.note, styles.noteDanger]} testID="relays-restricted">
            {t("relays.restrictedRelay")}
          </Text>
        </Animated.View>
      ) : null}
      {editor.localNetworkBlocked ? (
        <Text style={[styles.note, styles.noteDanger]} testID="relays-local-network-blocked">
          {t("relays.localNetworkBlocked")}
        </Text>
      ) : null}
      {editor.localNetworkNotAllowed ? (
        <Text style={[styles.note, styles.noteDanger]} testID="relays-local-network-not-allowed">
          {t("relays.localNetworkNotAllowed")}
        </Text>
      ) : null}
    </>
  );
}

/**
 * What shows the relays' results: what it holds when it opens shows at once, what comes later
 * fades in (useResultMotion); nothing fades out once it closes.
 */
export function ResultsMotion({ children }: { children: ReactNode }) {
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      {children}
    </LayoutAnimationConfig>
  );
}

/**
 * A list shown, not edited (the summary of the desktop settings, an employee's list): on sand,
 * each relay with its light.
 */
export function ReadOnlyRelays({
  relays,
  rowHeight = 38,
  style,
  testID
}: {
  relays: readonly string[];
  rowHeight?: 38 | 28;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const status = useRelayStatuses();
  return (
    <ResultsMotion>
      <View style={[styles.readOnly, style]} testID={testID}>
        {relays.map((relay) => (
          <View key={relay} style={[styles.readOnlyRow, { height: rowHeight }]}>
            <RelayLight status={status(relay)} />
            <Text
              numberOfLines={1}
              style={styles.address}
              accessibilityLabel={t("relays.statusLabel", {
                relay,
                status: t(`relays.status.${status(relay)}`)
              })}
            >
              {relay}
            </Text>
          </View>
        ))}
      </View>
    </ResultsMotion>
  );
}

/** The message of an address that cannot be added, for the field. */
export function relayErrorKey(error: RelayUrlError | "tooMany"): string | null {
  switch (error) {
    case "empty":
      return null;
    case "incomplete":
      return "relays.errors.incomplete";
    case "duplicate":
      return "relays.errors.duplicate";
    case "local":
      return "relays.errors.local";
    case "tooMany":
      return "relays.tooMany";
  }
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  light: { width: 8, height: 8, borderRadius: 4 },
  card: {
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    boxShadow: shadow.card,
    paddingLeft: cardInset,
    paddingRight: space[2]
  },
  lines: { borderTopWidth: 1, borderTopColor: colors.border.subtle },
  cardRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 10
  },
  lineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    paddingVertical: 9,
    paddingLeft: 4
  },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  firstLine: { flexDirection: "row", alignItems: "center", gap: 12 },
  // Under the address, past the light (8) and the gap (12).
  line: {
    ...sans(500),
    paddingLeft: 20,
    fontSize: type.caption
  },
  checks: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingLeft: 20,
    paddingTop: 2,
    minWidth: 0
  },
  checkDetailBox: { flexShrink: 1, minWidth: 0 },
  checkDetail: { ...sans(500), fontSize: type.caption },
  separated: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  address: {
    ...mono(500),
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    color: colors.text.primary
  },
  note: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.caption,
    color: colors.text.secondary
  },
  noteDanger: { ...sans(600), color: colors.danger.fg },
  readOnly: {
    backgroundColor: colors.background.subtle,
    borderRadius: radius.md,
    paddingVertical: 6,
    paddingHorizontal: 16
  },
  readOnlyRow: { flexDirection: "row", alignItems: "center", gap: 10 }
}));
