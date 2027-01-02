import "@/i18n";

import { act, render, screen } from "@testing-library/react-native";
import { useIsFocused } from "expo-router";
import { useEffect } from "react";
import { Text } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { Arriving } from "@/features/payment-link/page-moves";
import {
  designedPaths,
  EntryStage,
  measuredPaths,
  useEntryTarget,
  useKeypadEntry
} from "@/features/terminal/KeypadEntry";
import { ArrivalStage, PAID_ARRIVAL_MS, usePaidArrival } from "@/features/terminal/PaidArrival";
import type { PosEntry } from "@/features/terminal/pos";

import { getAnimatedStyle } from "../../jest/animated-style";

/*
 * The keypad giving way to the charge screen. Reanimated runs for real here (driven by fake
 * timers); only Reduce Motion is switchable. Jest lays nothing out: the amount takes its designed
 * path.
 */
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));
jest.mock("expo-router", () => ({
  ...jest.requireActual("expo-router"),
  useIsFocused: jest.fn(() => true)
}));

let mockEntry: PosEntry | null = null;
const mockSetEntry = jest.fn();
jest.mock("../features/terminal/pos", () => ({
  usePos: () => ({
    profile: { businessName: "Fine Bakery" },
    views: ["amount"],
    setEntry: mockSetEntry
  }),
  usePosEntry: () => mockEntry
}));

const ENTRY: PosEntry = {
  tappedAt: 1,
  shown: {
    amount: "18.40",
    minor: 1840,
    glyphs: "0123456789.",
    currency: "CHF",
    languageTag: "en",
    sats: { value: "23 000", label: "23,000 sats" },
    message: null,
    worth: null,
    note: "",
    due: "CHF 18.40"
  },
  height: 600,
  measured: undefined
};

const mounts = jest.fn();
const PARTS = ["amount", "note", "code", "wallet", "receipt"] as const;

function Waiting({ code }: { code: string }) {
  useEntryTarget("regular");
  useEffect(() => {
    mounts();
  }, []);
  return PARTS.map((part) => (
    <Arriving key={part} part={part}>
      <Text testID={`part-${part}`}>{part === "code" ? code : part}</Text>
    </Arriving>
  ));
}

/** The charge screen's use of it (src/app/(app)/pos/charge.tsx), on a phone. */
function Screen({ paid = false, code = "spinner" }: { paid?: boolean; code?: string }) {
  const arrival = usePaidArrival(paid ? "paid" : "open", false);
  const entry = useKeypadEntry(!paid);
  return (
    <>
      <Text testID="title">{entry.header.from === null ? "none" : "keypad's"}</Text>
      <EntryStage entry={entry}>
        <ArrivalStage
          stage={arrival.stage}
          stageRef={arrival.stageRef}
          waiting={!paid || arrival.active ? <Waiting code={code} /> : null}
          outcome={paid ? <Text>Paid</Text> : null}
          check={null}
        />
      </EntryStage>
    </>
  );
}

const HIDDEN = { includeHiddenElements: true };
const copy = () => screen.queryByTestId("keypad-copy", HIDDEN);

type Node = ReturnType<typeof screen.getByTestId>;

/** How a view shows, every animated view around it counted. */
function shown(view: Node) {
  const moved = { opacity: 1, y: 0, scale: 1 };
  for (let node: Node | null = view; node; node = node.parent) {
    if (!("jestAnimatedStyle" in node.props)) continue;
    const style = getAnimatedStyle(node) as {
      opacity?: number;
      transform?: { translateY?: number; scale?: number }[];
    };
    moved.opacity *= style.opacity ?? 1;
    for (const { translateY = 0, scale = 1 } of style.transform ?? []) {
      moved.y += translateY;
      moved.scale *= scale;
    }
  }
  return moved;
}
const seen = (testID: string) => shown(screen.getByTestId(testID, HIDDEN));
/** The keypad's amount. */
const figure = () => shown(screen.getByText("18.40", HIDDEN));
const symbol = () => shown(screen.getByText("CHF", HIDDEN));

const REST = { opacity: 1, y: 0, scale: 1 };

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** The frames before the moves start: the amounts are laid out, then measured. */
const START = 34;
/** A move is at its end at the frame that follows it. */
const FRAME = 17;

/** At `ms` of the moves. */
function clock() {
  let now = 0;
  return async (ms: number) => {
    await advance(ms - now);
    now = ms;
  };
}

describe("the keypad giving way to the charge screen", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mounts.mockClear();
    mockSetEntry.mockClear();
    mockEntry = ENTRY;
    jest.mocked(useReducedMotion).mockReturnValue(false);
    jest.mocked(useIsFocused).mockReturnValue(true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("starts as the keypad was, the charge screen unseen over it", async () => {
    await render(<Screen />);
    expect(figure()).toEqual(REST);
    expect(seen("key-5")).toEqual(REST);
    expect(seen("charge")).toEqual(REST);
    for (const part of PARTS) expect(seen(`part-${part}`).opacity).toBe(0);
    expect(screen.getByTestId("title")).toHaveTextContent("keypad's");
    // Out of reach: the keys, and "Charge".
    expect(screen.queryByTestId("charge")).toBeNull();
    expect(copy()).toHaveStyle({ pointerEvents: "none", height: 600 });
  });

  it("shrinks the amount, sinks the keypad and then its button, and lets the code rise", async () => {
    await render(<Screen />);
    await advance(START);
    const at = clock();

    await at(100);
    expect(seen("key-5").y).toBeGreaterThan(0);
    expect(seen("key-5").opacity).toBeLessThan(seen("charge").opacity);
    expect(seen("part-code")).toEqual({ opacity: 0, y: 38, scale: 1 });

    await at(180 + FRAME);
    expect(seen("key-5")).toEqual({ opacity: 0, y: 26, scale: 1 });
    expect(seen("charge").opacity).toBeGreaterThan(0);
    await at(215 + FRAME);
    expect(seen("charge")).toEqual({ opacity: 0, y: 26, scale: 1 });

    await at(300 + FRAME);
    const { lift, scale } = designedPaths("regular").amount;
    expect(figure().y).toBeCloseTo(-lift);
    expect(figure().scale).toBeCloseTo(scale);
    // The currency, 22 beside the keypad's figure, ends as the charge screen's: 18.
    expect(symbol().scale).toBeCloseTo(18 / 22);
    expect(seen("part-note")).toEqual(REST);
    expect(seen("part-receipt").opacity).toBeLessThan(1);

    await at(420 + FRAME);
    expect(seen("part-code")).toEqual(REST);
    await at(455 + FRAME);
    expect(seen("part-wallet")).toEqual(REST);
    expect(copy()).not.toBeNull();
    await at(490 + 2 * FRAME);
    for (const part of PARTS) expect(seen(`part-${part}`)).toEqual(REST);
    expect(copy()).toBeNull();
    expect(screen.getByTestId("title")).toHaveTextContent("none");
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it("shows the code as soon as it is ready, in the middle of its rise", async () => {
    const view = await render(<Screen />);
    await advance(START);
    const at = clock();
    await at(200);
    const { opacity, y } = seen("part-code");
    await view.rerender(<Screen code="lightning:lnbc" />);
    expect(screen.getByText("lightning:lnbc")).toBeTruthy();
    expect(seen("part-code")).toMatchObject({ opacity, y });
    expect(copy()).not.toBeNull();
    await at(420 + FRAME);
    expect(seen("part-code")).toEqual(REST);
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it("never lets the amount pale", async () => {
    await render(<Screen />);
    for (let frame = 0; frame < 40 && copy(); frame++) {
      const under = 1 - figure().opacity;
      const over = 1 - seen("part-amount").opacity;
      expect(1 - under * over).toBeGreaterThan(0.9);
      await advance(16);
    }
    expect(copy()).toBeNull();
    expect(seen("part-amount").opacity).toBe(1);
  });

  it("fades with Reduce Motion, and moves nothing", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await render(<Screen />);
    await advance(START);
    const at = clock();
    const still = () => {
      if (copy()) expect(figure()).toMatchObject({ y: 0, scale: 1 });
      if (copy()) expect(seen("key-5")).toMatchObject({ y: 0, scale: 1 });
      for (const part of PARTS) expect(seen(`part-${part}`)).toMatchObject({ y: 0, scale: 1 });
    };
    await at(64);
    still();
    expect(seen("key-5").opacity).toBeLessThan(1);
    expect(seen("part-code").opacity).toBe(0);
    await at(140 + FRAME);
    still();
    expect(seen("key-5").opacity).toBe(0);
    expect(seen("part-code").opacity).toBeGreaterThan(0);
    expect(seen("part-code").opacity).toBeLessThan(1);
    await at(300 + 2 * FRAME);
    still();
    expect(seen("part-code").opacity).toBe(1);
    expect(copy()).toBeNull();
  });

  it("is cut short by a payment, the waiting screen never mounted again", async () => {
    const view = await render(<Screen />);
    await advance(START + 100);
    await view.rerender(<Screen paid />);
    expect(copy()).toBeNull();
    for (const part of PARTS) expect(seen(`part-${part}`)).toMatchObject({ y: 0, scale: 1 });
    await advance(PAID_ARRIVAL_MS + 100);
    expect(screen.getByText("Paid")).toBeTruthy();
    expect(mounts).toHaveBeenCalledTimes(1);
  });

  it("is cut short by another screen over it", async () => {
    const view = await render(<Screen />);
    await advance(START + 100);
    jest.mocked(useIsFocused).mockReturnValue(false);
    await view.rerender(<Screen />);
    expect(copy()).toBeNull();
    await advance(FRAME);
    for (const part of PARTS) expect(seen(`part-${part}`)).toEqual(REST);
    // Shown again: not played again.
    jest.mocked(useIsFocused).mockReturnValue(true);
    await view.rerender(<Screen />);
    expect(copy()).toBeNull();
  });

  it("gives the stack its transition back once over, or left", async () => {
    const cleared = () => {
      const [[update] = []] = mockSetEntry.mock.calls as [(current: PosEntry) => unknown][];
      return update && [update(ENTRY), update({ ...ENTRY })];
    };
    const played = await render(<Screen />);
    expect(mockSetEntry).not.toHaveBeenCalled();
    await advance(START);
    await advance(490);
    // Its own only: not a later sale's.
    expect(cleared()).toEqual([null, ENTRY]);
    await played.unmount();
    expect(mockSetEntry).toHaveBeenCalledTimes(1);

    mockSetEntry.mockClear();
    const left = await render(<Screen />);
    await advance(100);
    await left.unmount();
    expect(cleared()).toEqual([null, ENTRY]);
  });

  it("shows the charge screen at once without a keypad to start from", async () => {
    mockEntry = null;
    await render(<Screen />);
    expect(copy()).toBeNull();
    for (const part of PARTS) expect(seen(`part-${part}`)).toEqual(REST);
  });
});

describe("the amount's path", () => {
  it("is designed for how close the charge screen's rows are", () => {
    const regular = designedPaths("regular");
    expect(regular.amount).toMatchObject({ lift: 16, scale: 52 / 76, dx: 0 });
    expect(regular.amount.lineLift).toBeCloseTo(16 + 24 * 1.08);
    expect(designedPaths("medium").amount).toMatchObject({ lift: 16, scale: 44 / 76 });
    const compact = designedPaths("compact");
    expect(compact.amount).toMatchObject({ lift: 22, scale: 44 / 76 });
    expect(compact.amount.lineLift).toBeCloseTo(22 + 32 * 1.08 + 7);
    // The symbol ends as big as the charge screen's (18), from the keypad's (22).
    for (const { amount, symbol } of [regular, compact]) {
      expect(22 * amount.scale * symbol.scale).toBeCloseTo(18);
    }
  });

  const from = {
    block: { x: 20, y: 100, width: 360, height: 82 },
    figure: { x: 130, y: 100, width: 200, height: 82 },
    symbol: { x: 60, y: 140, width: 44, height: 28 }
  };
  const to = {
    figure: { x: 150, y: 84, width: 120, height: 50 },
    symbol: { x: 106, y: 106, width: 36, height: 23 }
  };

  // A long amount is drawn smaller than designed, its symbol's own moves with it.
  it.each([1, 0.8])("is measured from one amount to the other (fitted: %s)", (fit) => {
    const { amount, symbol } = measuredPaths(from, to, fit)!;
    expect(amount.scale).toBe(0.6);
    // Shrunk to the middle of its block's top (200, 100), then moved.
    const carried = (x: number, y: number) => ({
      x: 200 + (x - 200) * amount.scale + amount.dx,
      y: 100 + (y - 100) * amount.scale - amount.lift
    });
    const figure = carried(230, 141);
    expect(figure.x).toBeCloseTo(210);
    expect(figure.y).toBeCloseTo(109);
    // The symbol, moved and scaled in its block's own points: over the other one, as big.
    const own = carried(82 + symbol.dx * fit, 154 + symbol.dy * fit);
    expect(own.x).toBeCloseTo(124);
    expect(own.y).toBeCloseTo(117.5);
    expect(44 * amount.scale * symbol.scale).toBeCloseTo(36);
  });

  it("is not measured from an amount that is not laid out", () => {
    const none = { x: 0, y: 0, width: 0, height: 0 };
    expect(measuredPaths({ ...from, figure: none }, to)).toBeNull();
    expect(measuredPaths(from, { ...to, symbol: none })).toBeNull();
  });
});
