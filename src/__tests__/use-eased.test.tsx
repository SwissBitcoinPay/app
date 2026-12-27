import { act, renderHook } from "@testing-library/react-native";
import { withTiming } from "react-native-reanimated";

import { useEased } from "@/components/ui/useEased";

jest.mock("react-native-reanimated", () => {
  const actual =
    jest.requireActual<typeof import("react-native-reanimated")>("react-native-reanimated");
  return { ...actual, withTiming: jest.fn(actual.withTiming) };
});

const timing = jest.mocked(withTiming);
const targets = () => timing.mock.calls.map(([target]) => target);

describe("useEased", () => {
  it("animates nothing as it mounts: its value is at the target already", async () => {
    const { result } = await renderHook(() => useEased(40));
    expect(result.current.get()).toBe(40);
    expect(targets()).toEqual([]);
  });

  it("eases to each target that changes, back to the first one too", async () => {
    const { rerender } = await renderHook(({ target }: { target: number }) => useEased(target), {
      initialProps: { target: 0 }
    });
    await rerender({ target: 1 });
    expect(targets()).toEqual([1]);
    await rerender({ target: 1 });
    expect(targets()).toEqual([1]);
    await rerender({ target: 0 });
    expect(targets()).toEqual([1, 0]);
  });

  it("jumps to its target without `animate`", async () => {
    const { result, rerender } = await renderHook(
      ({ target }: { target: number }) => useEased(target, { animate: false }),
      { initialProps: { target: 10 } }
    );
    await act(async () => undefined);
    await rerender({ target: 20 });
    expect(result.current.get()).toBe(20);
    expect(targets()).toEqual([]);
  });
});
