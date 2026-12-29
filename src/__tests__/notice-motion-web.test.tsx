import { renderHook } from "@testing-library/react-native";
import { useReducedMotion } from "react-native-reanimated";

import type { NoticeRows, ShownNotice } from "@/features/terminal/notice-motion";
import { useNoticeMotion } from "@/features/terminal/notice-motion.web";
import { motion } from "@/theme";

jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));

type Slide = { transform: string; options: object; cancel: jest.Mock; progress: number | null };

/** A row in the browser, as the hook reads it: its place in its parent, and the slides it got. */
class FakeRow {
  children: FakeRow[] = [];
  parentElement: FakeRow | null = null;
  scrollTop = 0;
  clientHeight = 0;
  /** React Native's, which react-native-web gives a scroll view's element in place of the browser's. */
  scrollTo = jest.fn();
  slides: Slide[] = [];
  constructor(
    public offsetTop: number,
    public offsetHeight: number,
    ...children: FakeRow[]
  ) {
    this.children = children;
    for (const child of children) child.parentElement = this;
  }
  /** Under another screen (`display: none`): no place nor size. */
  hidden = false;
  get offsetParent(): FakeRow | null {
    return this.hidden ? null : this.parentElement;
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  animate(keyframes: { transform: string }[], options: object) {
    expect(keyframes[1]).toEqual({ transform: "none" });
    const slide: Slide = {
      transform: keyframes[0].transform,
      options,
      cancel: jest.fn(),
      progress: 0
    };
    this.slides.push(slide);
    const effect = { getComputedTiming: () => ({ progress: slide.progress }) };
    return { effect, cancel: slide.cancel };
  }
}

const global = globalThis as { HTMLElement?: unknown };
const HTMLElementBefore = global.HTMLElement;
beforeAll(() => {
  global.HTMLElement = FakeRow;
});
afterAll(() => {
  global.HTMLElement = HTMLElementBefore;
});
afterEach(() => {
  jest.mocked(useReducedMotion).mockReturnValue(false);
});

/** The charge screen's rows in a view 700 high, and the hook over them. */
async function follow(first: ShownNotice | null = null) {
  const figure = new FakeRow(0, 56);
  const sats = new FakeRow(67, 21);
  const amount = new FakeRow(0, 88, figure, sats);
  const sale = new FakeRow(6, 88, amount);
  const code = new FakeRow(116, 346);
  const buttons = new FakeRow(32, 56);
  const ways = new FakeRow(476, 154, buttons);
  const content = new FakeRow(0, 700, sale, code, ways);
  const view = new FakeRow(0, 700, content);
  view.clientHeight = 700;
  const refs = Object.fromEntries(
    Object.entries({ scroll: view, amount, sale, code, ways, buttons }).map(([name, row]) => [
      name,
      { current: row }
    ])
  ) as unknown as NoticeRows;
  const hook = await renderHook(
    ({ notice }: { notice: ShownNotice | null }) => useNoticeMotion(refs, notice),
    { initialProps: { notice: first } }
  );
  return {
    ...{ figure, sats, code, buttons, ways, view },
    show: (notice: ShownNotice | null) => hook.rerender({ notice })
  };
}

const SHOWN = { shown: true, height: 179 };

describe("the charge screen's rows around a notice on the web", () => {
  it("follow their places at once until a notice shows", async () => {
    const { code, show } = await follow();
    code.offsetTop = 80;
    await show(null);
    expect(code.slides).toEqual([]);
  });

  it("slide to their new places, the code never scaled", async () => {
    const { code, sats, ways, buttons, show } = await follow();
    code.offsetTop = 82;
    code.offsetHeight = 344;
    sats.offsetTop = 52;
    buttons.offsetTop = 191;
    await show(SHOWN);
    expect(code.slides).toEqual([
      expect.objectContaining({
        transform: "translateY(34px)",
        options: {
          duration: motion.sheet,
          easing: "cubic-bezier(0.2, 0.9, 0.3, 1)",
          composite: "add"
        }
      })
    ]);
    expect(sats.slides[0].transform).toBe("translateY(15px)");
    expect(buttons.slides[0].transform).toBe("translateY(-159px)");
    // In the place it had: still.
    expect(ways.slides).toEqual([]);
  });

  it("shrink the amount's figure from its size, its top where it was", async () => {
    const { figure, show } = await follow();
    figure.offsetHeight = 28;
    await show(SHOWN);
    // Twice its new size around its middle, 14 lower.
    expect(figure.slides[0].transform).toBe("translateY(14px) scale(2)");
  });

  it("go on with a slide under way, or leave from where it was for another place", async () => {
    const { buttons, show } = await follow();
    buttons.offsetTop = 132;
    await show({ shown: true, height: 0 });
    const [first] = buttons.slides;
    first.progress = 0.25;
    // A render that moves nothing (the countdown).
    await show({ shown: true, height: 0 });
    expect(buttons.slides).toHaveLength(1);
    expect(first.cancel).not.toHaveBeenCalled();
    buttons.offsetTop = 112;
    await show(SHOWN);
    expect(first.cancel).toHaveBeenCalledTimes(1);
    // 75 % of its 100 left, and the 20 of its new place.
    expect(buttons.slides[1].transform).toBe("translateY(-55px)");
  });

  it("do not slide in as the screen shows again from under another", async () => {
    const { code, show } = await follow(SHOWN);
    code.hidden = true;
    code.offsetTop = 0;
    await show(SHOWN);
    code.hidden = false;
    code.offsetTop = 82;
    await show(SHOWN);
    expect(code.slides).toEqual([]);
  });

  it("are placed at once with Reduce Motion", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const { code, buttons, view, show } = await follow();
    code.offsetTop = 82;
    buttons.offsetTop = 191;
    await show(SHOWN);
    expect(code.slides).toEqual([]);
    expect(view.scrollTo).toHaveBeenCalledWith({ y: 29, animated: false });
  });

  it("scroll down to the buttons when they do not fit, once for a notice", async () => {
    const { buttons, view, show } = await follow();
    buttons.offsetTop = 191;
    // Not before its height is known: the rows make room for it first.
    await show({ shown: true, height: 0 });
    expect(view.scrollTo).not.toHaveBeenCalled();
    await show(SHOWN);
    // 476 + 191 + 56, and 6 under them, in 700.
    expect(view.scrollTo.mock.calls).toEqual([[{ y: 29, animated: true }]]);
    await show(SHOWN);
    expect(view.scrollTo).toHaveBeenCalledTimes(1);
  });

  it("stay where they are when all fits", async () => {
    const { view, show } = await follow();
    await show(SHOWN);
    expect(view.scrollTo).not.toHaveBeenCalled();
  });
});
