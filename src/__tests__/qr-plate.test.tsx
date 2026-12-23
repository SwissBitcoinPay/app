import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { useReducedMotion } from "react-native-reanimated";
import type { TestInstance } from "test-renderer";

import { CodePlate } from "@/components/ui/CodePlate";
import { qrLevel, qrRuns } from "@/components/ui/qr-modules";
import { MARK_SHARE } from "@/components/ui/QrMarkDisc";
import { QrPlate } from "@/components/ui/QrPlate";
import { motion, palette, qr, radius } from "@/theme";

import { getAnimatedStyle } from "../../jest/animated-style";
import { drawn, svgColour } from "../../jest/svg";

// Reanimated runs for real here (driven by fake timers); only Reduce Motion is switchable.
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));

const VALUE = "lightning:lnbc490u1p5test";

/** The first view inside `parent`. */
function firstOf(parent: TestInstance | null): TestInstance {
  const [child] = parent?.children ?? [];
  if (child === undefined || typeof child === "string") throw new Error("Nothing drawn inside");
  return child;
}

/** The disc of the mark drawn in the middle of a code. */
const discOf = (mark: string) =>
  firstOf(screen.getByTestId(`qr-mark-${mark}`, { includeHiddenElements: true }));

describe("QrPlate", () => {
  it("draws the code on its plate, inside its quiet zone", async () => {
    const { root } = await render(<QrPlate value={VALUE} size={200} />);
    expect(root).toHaveStyle({
      padding: qr.quietZone,
      borderRadius: radius.lg
    });
  });

  it("draws all its dark modules as one path, without a view for each", async () => {
    const { count, rows } = qrRuns(VALUE);
    const { root } = await render(<QrPlate value={VALUE} size={200} />);
    const [svg] = drawn("RNSVGSvgView");
    expect(svg.props).toMatchObject({ minX: 0, minY: 0, vbWidth: count, vbHeight: count });
    expect(svg).toHaveStyle({ width: 200, height: 200 });
    const paths = drawn("RNSVGPath");
    expect(paths).toHaveLength(1);
    expect((paths[0].props.d as string).match(/M/g)).toHaveLength(rows.flat().length);
    expect(svgColour(paths[0].props.fill)).toEqual({ rgb: palette.ink, alpha: 1 });
    expect(root?.queryAll(() => true).length).toBeLessThan(10);
  });

  it("draws the mark of a network in its middle, on a code that spares room for it", async () => {
    const plain = qrRuns(VALUE);
    const marked = qrRuns(VALUE, qrLevel("lightning"));
    expect(qrLevel(null)).toBe("M");
    expect(qrLevel("bitcoin")).toBe("Q");
    // More modules for the same text: what the mark hides is read from the others.
    expect(marked.count).toBeGreaterThan(plain.count);

    await render(<QrPlate value={VALUE} size={200} />);
    expect(screen.queryByTestId(/^qr-mark-/, { includeHiddenElements: true })).toBeNull();
    await screen.unmount();
    await render(<QrPlate value={VALUE} size={200} mark="bitcoin" />);
    expect(screen.getByTestId("qr-mark-bitcoin", { includeHiddenElements: true })).toBeTruthy();
  });

  it.each([200, 232, 340])("hides a fifth of a code of %i at most", async (size) => {
    // What error correction Q restores, with a margin.
    expect(MARK_SHARE).toBeLessThanOrEqual(0.2);
    await render(<QrPlate value={VALUE} size={size} mark="lightning" />);
    const { width, height } = StyleSheet.flatten(discOf("lightning").props.style);
    expect(width).toBeLessThanOrEqual(size * 0.2);
    expect(height).toBe(width);
  });

  it("fades its modules alone, its plate as it is, for a code nobody can pay any more", async () => {
    const sharp = await render(<QrPlate value={VALUE} size={200} />);
    expect(firstOf(sharp.root)).not.toHaveStyle({ opacity: 0.18 });
    await sharp.unmount();

    const { root } = await render(<QrPlate value={VALUE} size={200} faded />);
    expect(root).not.toHaveStyle({ opacity: 0.18 });
    expect(firstOf(root)).toHaveStyle({ opacity: 0.18 });
  });
});

describe("CodePlate, its code changed for one of another network", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    jest.mocked(useReducedMotion).mockReturnValue(false);
  });

  const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));
  const left = () => screen.queryByTestId("qr-left", { includeHiddenElements: true });

  /** The opacity and the scale of the new code's mark, now. */
  function markNow() {
    const { opacity, transform } = getAnimatedStyle(discOf("bitcoin"));
    const [{ scale }] = transform as [{ scale: number }];
    return { opacity: Number(opacity), scale };
  }

  /** The unified code, settled, then Bitcoin's. */
  async function change() {
    const { rerender } = await render(<CodePlate value={VALUE} size={232} />);
    await advance(1000);
    expect(left()).toBeNull();
    await rerender(<CodePlate value="bitcoin:bc1qtest" size={232} mark="bitcoin" />);
    expect(left()).not.toBeNull();
  }

  it("pops the mark in once the code left is gone, a little over its size first", async () => {
    await change();
    expect(markNow()).toEqual({ opacity: 0, scale: 0.5 });
    await advance(120);
    expect(markNow()).toEqual({ opacity: 0, scale: 0.5 });
    const scales: number[] = [];
    for (let ms = 0; ms < 400; ms += 16) {
      await advance(16);
      scales.push(markNow().scale);
    }
    expect(Math.max(...scales)).toBeGreaterThan(1);
    expect(markNow()).toEqual({ opacity: 1, scale: 1 });
    expect(left()).toBeNull();
  });

  it("only fades one code into the other with Reduce Motion, the mark still", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await change();
    // In place from the start, under the code left, whose fade shows it.
    expect(markNow()).toEqual({ opacity: 1, scale: 1 });
    await advance(motion.fast / 2);
    expect(left()).not.toBeNull();
    expect(markNow()).toEqual({ opacity: 1, scale: 1 });
    await advance(motion.fast);
    expect(left()).toBeNull();
    expect(markNow()).toEqual({ opacity: 1, scale: 1 });
  });
});
