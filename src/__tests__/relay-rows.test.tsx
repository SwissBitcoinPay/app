import "@/i18n";

import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { useImperativeHandle, type Ref } from "react";
import { StyleSheet, Text } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import type { TestInstance } from "test-renderer";

import { Fold } from "@/components/ui/Fold";
import { resetRelayStatuses, testRelays } from "@/features/relays/relay-test";
import {
  ROW_FOLD_MS,
  RelayRows,
  useRelaysEditor,
  type RelaysEditor
} from "@/features/relays/RelaysEditor";
import { motion } from "@/theme";

import { getAnimatedStyle } from "../../jest/animated-style";

jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));

/*
 * The relays' rows as "Settings" edits them (RelayRows): a relay removed folds away where it was,
 * one added folds in, each row by its own height (Fold), never by a layout transition of the
 * list, which the web draws as a scale (its rows stretched) and whose exits it leaves over the next
 * row.
 */

const HIDDEN = { includeHiddenElements: true };
const [A, B, C, D] = ["a", "b", "c", "d"].map((name) => `wss://${name}.relay.example`) as [
  string,
  string,
  string,
  string
];

/** The editor's rows over `saved`, the editor handed to the test (to add a relay). */
function Rows({
  saved,
  variant = "lines",
  editorRef
}: {
  saved: readonly string[];
  variant?: "card" | "lines";
  editorRef?: Ref<RelaysEditor>;
}) {
  const editor = useRelaysEditor(saved);
  useImperativeHandle(editorRef, () => editor);
  return <RelayRows editor={editor} variant={variant} />;
}

/** The Fold holding `relay`'s row: the view it folds, out of reach once folded. */
function foldOf(relay: string): TestInstance {
  let node: TestInstance | null = screen.getByText(relay, HIDDEN);
  while (node && node.props.importantForAccessibility === undefined) node = node.parent;
  if (!node) throw new Error(`no fold around ${relay}`);
  return node;
}

/** `relay`'s row laid out `height` high: Fold then knows the height it folds from. */
async function layOut(relay: string, height: number) {
  let node: TestInstance | null = screen.getByText(relay, HIDDEN);
  while (node && !node.props.onLayout) node = node.parent;
  if (!node) throw new Error(`no measured view around ${relay}`);
  await fireEvent(node, "layout", { nativeEvent: { layout: { x: 0, y: 0, width: 480, height } } });
}

/** Every view under `root` (itself included) given an animation for its exit. */
function exits(root: TestInstance): TestInstance[] {
  const found = root.props.exiting ? [root] : [];
  for (const child of root.children) {
    if (typeof child !== "string") found.push(...exits(child));
  }
  return found;
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  resetRelayStatuses();
  jest.mocked(useReducedMotion).mockReturnValue(false);
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("RelayRows", () => {
  it("folds a relay removed away where it was, out of reach, then drops it", async () => {
    await render(<Rows saved={[A, B, C]} />);
    for (const relay of [A, B, C]) await layOut(relay, 60);

    await fireEvent.press(screen.getByTestId("remove-relay-1"));
    // Still there, between the two others, folding: out of reach of touches and screen readers.
    const fold = foldOf(B);
    expect(fold.props.accessibilityElementsHidden).toBe(true);
    expect(StyleSheet.flatten(fold.props.style).pointerEvents).toBe("none");
    expect(screen.queryByText(B)).toBeNull();
    const rows = screen.getByTestId("relay-rows");
    expect(
      within(rows)
        .getAllByText(/^wss:/, HIDDEN)
        .map((text) => text.props.children)
    ).toEqual([A, B, C]);
    // The indexes are the list's: none for the row leaving.
    expect(screen.getByTestId("remove-relay-1").props.accessibilityLabel).toBe(`Remove ${C}`);
    expect(screen.queryByTestId("remove-relay-2")).toBeNull();
    expect(screen.getByTestId("relay-line-1", HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId("relay-line-2", HIDDEN)).toBeNull();

    // Its height and its content's opacity ease to 0 together: no scale, nothing stretched.
    await advance(motion.activityFold / 2);
    const half = getAnimatedStyle(fold);
    expect(Number(half.height)).toBeGreaterThan(0);
    expect(Number(half.height)).toBeLessThan(60);
    expect(Number(half.opacity)).toBeLessThan(1);
    expect(half.transform).toBeUndefined();
    await advance(motion.activityFold / 2);
    expect(getAnimatedStyle(fold)).toMatchObject({ height: 0, opacity: 0 });

    // Folded: gone.
    await advance(ROW_FOLD_MS - motion.activityFold);
    expect(screen.queryByText(B, HIDDEN)).toBeNull();
    expect(screen.getByText(A)).toBeTruthy();
    expect(screen.getByText(C)).toBeTruthy();
  });

  it("drops the fade-out of a removed row's light and pills, and keeps what it showed", async () => {
    await act(async () => {
      await testRelays([A, B, C]);
    });
    await render(<Rows saved={[A, B, C]} />);
    // A relay's result fades out as the next one comes: its light, its pills.
    expect(exits(foldOf(B)).length).toBeGreaterThanOrEqual(3);
    expect(screen.getByTestId("relay-checks-1-read-done", HIDDEN).props.exiting).toBeDefined();

    await fireEvent.press(screen.getByTestId("remove-relay-1"));
    // Removed: none fades out over the row taking its place once it is gone (the web copies a view
    // with an exit onto an ancestor to play it), and the light and the pills stay as they were.
    const fold = foldOf(B);
    expect(exits(fold)).toEqual([]);
    expect(within(fold).getByTestId("relay-light-reachable", HIDDEN)).toBeTruthy();
    expect(within(fold).getByText("Read", HIDDEN)).toBeTruthy();
    expect(within(fold).getByText("Write", HIDDEN)).toBeTruthy();
    // None of its pills keeps an index of the list.
    expect(screen.queryByTestId("relay-checks-2", HIDDEN)).toBeNull();
    // The rows staying keep theirs.
    expect(screen.getByTestId("relay-checks-1-read-done", HIDDEN).props.exiting).toBeDefined();
  });

  it("keeps the last state a removed row showed while it folds away", async () => {
    await render(<Rows saved={[A, B, C]} />);
    await fireEvent.press(screen.getByTestId("remove-relay-1"));
    expect(within(foldOf(B)).getByTestId("relay-light-untested", HIDDEN)).toBeTruthy();
    // Its test answers meanwhile: not drawn in the row leaving.
    await act(async () => {
      await testRelays([B]);
    });
    expect(within(foldOf(B)).getByTestId("relay-light-untested", HIDDEN)).toBeTruthy();
    expect(within(foldOf(B)).getByText("Not tested", HIDDEN)).toBeTruthy();
    expect(within(foldOf(B)).queryByText("Read", HIDDEN)).toBeNull();
  });

  it("folds two relays removed one after the other away together, the last one kept", async () => {
    await render(<Rows saved={[A, B, C]} />);
    for (const relay of [A, B, C]) await layOut(relay, 60);
    await fireEvent.press(screen.getByTestId("remove-relay-0"));
    await advance(100);
    // The second trash is the list's next relay, not the row folding away.
    expect(screen.getByTestId("remove-relay-0").props.accessibilityLabel).toBe(`Remove ${B}`);
    await fireEvent.press(screen.getByTestId("remove-relay-0"));
    for (const relay of [A, B]) {
      expect(foldOf(relay).props.accessibilityElementsHidden).toBe(true);
    }
    // One relay left: its trash greyed, whatever folds away beside it.
    expect(screen.getByTestId("remove-relay-0")).toBeDisabled();
    expect(screen.queryByTestId("remove-relay-1")).toBeNull();

    // The first one's wait starts again: both go once the second one folded.
    await advance(ROW_FOLD_MS - 100);
    expect(screen.getByText(A, HIDDEN)).toBeTruthy();
    expect(getAnimatedStyle(foldOf(A))).toMatchObject({ height: 0, opacity: 0 });
    await advance(100);
    expect(screen.queryByText(A, HIDDEN)).toBeNull();
    expect(screen.queryByText(B, HIDDEN)).toBeNull();
    expect(screen.getByText(C)).toBeTruthy();
  });

  it("keeps one row per relay: one added again while it folds away unfolds back", async () => {
    const editor: { current: RelaysEditor | null } = { current: null };
    await render(<Rows saved={[A, B, C]} editorRef={editor} />);
    for (const relay of [A, B, C]) await layOut(relay, 60);
    await fireEvent.press(screen.getByTestId("remove-relay-1"));
    await advance(motion.activityFold / 2);
    await act(async () => {
      expect(editor.current!.add(B)).toBeNull();
    });
    expect(screen.getAllByText(B, HIDDEN)).toHaveLength(1);
    // A row of the list again, last as the list has it, unfolding from where it was.
    expect(screen.getByTestId("remove-relay-2").props.accessibilityLabel).toBe(`Remove ${B}`);
    const fold = foldOf(B);
    expect(fold.props.accessibilityElementsHidden).toBe(false);
    expect(Number(getAnimatedStyle(fold).height)).toBeLessThan(60);
    await advance(ROW_FOLD_MS);
    expect(getAnimatedStyle(fold)).toMatchObject({ height: 60, opacity: 1 });
    expect(screen.getByText(B)).toBeTruthy();
  });

  it("folds a relay added in, within reach; the rows there at the opening never fold in", async () => {
    const editor: { current: RelaysEditor | null } = { current: null };
    await render(<Rows saved={[A, B]} editorRef={editor} />);
    // Shown at once: no height of their own before they are laid out.
    expect(StyleSheet.flatten(foldOf(A).props.style).height).toBeUndefined();
    expect(getAnimatedStyle(foldOf(A)).opacity).toBe(1);

    await act(async () => {
      expect(editor.current!.add("d.relay.example")).toBeNull();
    });
    // Mounted folded, then once laid out, unfolding while its content fades in.
    const fold = foldOf(D);
    expect(StyleSheet.flatten(fold.props.style).height).toBe(0);
    expect(fold.props.accessibilityElementsHidden).toBe(false);
    expect(screen.getByText(D)).toBeTruthy();
    expect(screen.getByTestId("remove-relay-2").props.accessibilityLabel).toBe(`Remove ${D}`);
    await layOut(D, 60);
    await advance(motion.activityFold / 2);
    expect(Number(getAnimatedStyle(fold).height)).toBeGreaterThan(0);
    expect(Number(getAnimatedStyle(fold).height)).toBeLessThan(60);
    await advance(motion.activityFold / 2);
    expect(getAnimatedStyle(fold)).toMatchObject({ height: 60, opacity: 1 });
  });

  it("draws the card's hairlines from the list: none under its last relay", async () => {
    await render(<Rows saved={[A, B, C]} variant="card" />);
    const hairline = (relay: string) => {
      let node: TestInstance | null = screen.getByText(relay, HIDDEN);
      while (node && StyleSheet.flatten(node.props.style)?.minHeight !== 64) node = node.parent;
      return StyleSheet.flatten(node!.props.style).borderBottomWidth ?? 0;
    };
    expect([A, B, C].map(hairline)).toEqual([1, 1, 0]);
    await fireEvent.press(screen.getByTestId("remove-relay-2"));
    // B is the last relay at once; C folds away under it.
    expect([A, B, C].map(hairline)).toEqual([1, 0, 0]);
  });

  it("removes and adds a relay at once with Reduce Motion", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const editor: { current: RelaysEditor | null } = { current: null };
    await render(<Rows saved={[A, B, C]} editorRef={editor} />);
    await fireEvent.press(screen.getByTestId("remove-relay-1"));
    expect(screen.queryByText(B, HIDDEN)).toBeNull();
    expect(screen.getByTestId("remove-relay-1").props.accessibilityLabel).toBe(`Remove ${C}`);

    await act(async () => {
      expect(editor.current!.add("d.relay.example")).toBeNull();
    });
    // Neither folded nor faded: there at once.
    const fold = foldOf(D);
    expect(StyleSheet.flatten(fold.props.style).height).toBeUndefined();
    expect(getAnimatedStyle(fold).opacity).toBe(1);
  });
});

describe("Fold", () => {
  function Folding({ open, enter }: { open: boolean; enter?: boolean }) {
    return (
      <Fold open={open} enter={enter}>
        <Text>Content</Text>
      </Fold>
    );
  }

  /** The fold's own view and the view it measures. */
  function parts() {
    const measured = screen.getByText("Content", HIDDEN).parent!;
    return { fold: measured.parent!, measured };
  }

  /** Laid out `height` high, then a frame drawn. */
  async function measure(height: number) {
    await fireEvent(parts().measured, "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 300, height } }
    });
    await advance(16);
  }

  it("folds its content away and back, its height eased frame by frame", async () => {
    const screenView = await render(<Folding open />);
    await measure(80);
    expect(getAnimatedStyle(parts().fold)).toMatchObject({ height: 80, opacity: 1 });

    await screenView.rerender(<Folding open={false} />);
    expect(parts().fold.props.accessibilityElementsHidden).toBe(true);
    await advance(motion.activityFold / 2);
    expect(Number(getAnimatedStyle(parts().fold).height)).toBeGreaterThan(0);
    expect(Number(getAnimatedStyle(parts().fold).height)).toBeLessThan(80);
    await advance(motion.activityFold / 2);
    expect(getAnimatedStyle(parts().fold)).toMatchObject({ height: 0, opacity: 0 });

    await screenView.rerender(<Folding open />);
    expect(parts().fold.props.accessibilityElementsHidden).toBe(false);
    await advance(motion.activityFold);
    expect(getAnimatedStyle(parts().fold)).toMatchObject({ height: 80, opacity: 1 });
  });

  it("enters folded, then folds in once measured", async () => {
    await render(<Folding open enter />);
    expect(StyleSheet.flatten(parts().fold.props.style).height).toBe(0);
    expect(getAnimatedStyle(parts().fold).opacity).toBe(0);
    await measure(40);
    await advance(motion.activityFold);
    expect(getAnimatedStyle(parts().fold)).toMatchObject({ height: 40, opacity: 1 });
  });

  it("changes its height at once with Reduce Motion", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const screenView = await render(<Folding open />);
    await measure(80);
    await screenView.rerender(<Folding open={false} />);
    await advance(0);
    expect(getAnimatedStyle(parts().fold).height).toBe(0);
  });
});
