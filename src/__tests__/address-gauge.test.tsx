import "@/i18n";

import { act, render, screen } from "@testing-library/react-native";
import { useReducedMotion } from "react-native-reanimated";

import { AddressGauge } from "@/features/integrations/AddressGauge";
import type { AddressGaugeState } from "@/features/integrations/useAddressGauges";
import { lightColors, motion } from "@/theme";

import { getAnimatedStyle } from "../../jest/animated-style";

// Reanimated runs for real here (driven by fake timers); only Reduce Motion is switchable.
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));

const TRACK = 200;
const HIDDEN = { includeHiddenElements: true };

const read = (available: number, more: object = {}): AddressGaugeState => ({
  status: "read",
  available,
  inUse: 0,
  toRenew: 100 - available,
  nextChangeAt: null,
  stale: false,
  filling: false,
  ...more
});

const element = (gauge: AddressGaugeState) => (
  <AddressGauge gauge={gauge} desktop={false} onPress={jest.fn()} testID="gauge" />
);

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

/** Shows `gauge`, its track measured. */
async function show(gauge: AddressGaugeState) {
  await render(element(gauge));
  await act(async () => {
    screen.getByTestId("gauge-bar", HIDDEN).props.onLayout({
      nativeEvent: { layout: { x: 0, y: 0, width: TRACK, height: 8 } }
    });
  });
  await advance(50);
}

const fill = () => getAnimatedStyle(screen.getByTestId("gauge-bar-fill", HIDDEN)) as object;
const at = (translateX: number, color: string) => ({
  transform: [{ translateX: expect.closeTo(translateX, 3) }],
  backgroundColor: `rgba(${[1, 3, 5]
    .map((start) => parseInt(color.slice(start, start + 2), 16))
    .join(", ")}, 1)`
});
/** How far the digit `text` is from its line now. */
const lineOf = (text: string) => {
  const view = screen.getByText(text).parent!;
  return getAnimatedStyle(view) as { opacity: number; transform: [{ translateY: number }] };
};

describe("an integration's gauge", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(useReducedMotion).mockReturnValue(false);
  });
  afterEach(() => jest.useRealTimers());

  it("shows its first count in place, then slides its bar to the next, its colour fading", async () => {
    await show(read(21));
    expect(fill()).toMatchObject(at(-0.79 * TRACK, lightColors.success.solid));

    await screen.rerender(element(read(19)));
    expect(fill()).toMatchObject(at(-0.79 * TRACK, lightColors.success.solid));
    await advance(motion.gauge + 50);
    expect(fill()).toMatchObject(at(-0.81 * TRACK, lightColors.background.accent));
  });

  it("rolls the digits that change, up as it falls and down as it rises", async () => {
    await show(read(92));
    await screen.rerender(element(read(91)));
    await advance(motion.gauge / 3);
    expect(lineOf("1").transform[0].translateY).toBeGreaterThan(0);
    expect(lineOf("2").transform[0].translateY).toBeLessThan(0);
    await advance(motion.gauge);
    expect(lineOf("1")).toMatchObject({ opacity: 1, transform: [{ translateY: 0 }] });
    expect(lineOf("2").opacity).toBe(0);

    await screen.rerender(element(read(93)));
    await advance(motion.gauge / 3);
    expect(lineOf("3").transform[0].translateY).toBeLessThan(0);
    // The tens never moved.
    expect(screen.getAllByText("9")).toHaveLength(1);
  });

  it("moves nothing with Reduce Motion: the bar jumps, the digits fade", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    await show(read(92));
    await screen.rerender(element(read(41)));
    await advance(motion.gauge / 3);
    expect(fill()).toMatchObject({ transform: [{ translateX: expect.closeTo(-0.59 * TRACK, 3) }] });
    expect(lineOf("1").transform[0].translateY).toBeCloseTo(0);
    expect(lineOf("1").opacity).toBeGreaterThan(0);
    expect(lineOf("1").opacity).toBeLessThan(1);
  });

  it("counts a payment page's out of its smaller lot, low in the same proportion", async () => {
    const page = (available: number) => read(available, { toRenew: 20 - available });
    await show(page(18));
    expect(screen.getByLabelText("18 on-chain addresses available out of 20")).toBeTruthy();
    expect(fill()).toMatchObject(at(-0.1 * TRACK, lightColors.success.solid));
    await screen.rerender(element(page(3)));
    await advance(motion.gauge + 50);
    expect(fill()).toMatchObject(at(-0.85 * TRACK, lightColors.background.accent));
  });

  it("draws no bar while nothing is known", async () => {
    await show({ status: "reading" });
    expect(screen.getByLabelText("Reading the on-chain addresses")).toBeTruthy();
    expect(screen.queryByTestId("gauge-bar-fill", HIDDEN)).toBeNull();
    await screen.rerender(element({ status: "newer" }));
    expect(screen.getByLabelText("On-chain addresses: update the app")).toBeTruthy();
    expect(screen.queryByTestId("gauge-bar-fill", HIDDEN)).toBeNull();
  });
});
