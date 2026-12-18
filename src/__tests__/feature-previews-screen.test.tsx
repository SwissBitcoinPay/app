import "@/i18n";

import { act, fireEvent, render, renderHook, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { PreviewDeck } from "@/features/feature-previews/PreviewDeck";
import { PreviewBlock, PreviewDot } from "@/features/feature-previews/PreviewPhone";
import { type Layout, type PreviewId } from "@/features/feature-previews/registry";
import { SCENES } from "@/features/feature-previews/scenes";
import {
  SCENE_FRAMES,
  SCENE_MS,
  SCENE_SIZE,
  STILL,
  frameOpacity,
  useSceneClock
} from "@/features/feature-previews/scenes/Scene";
import {
  ARRIVAL_DELAY_MS,
  usePreviews,
  type Previews
} from "@/features/feature-previews/usePreviews";
import {
  FeaturePreviewsProvider,
  useFeaturePreviews
} from "@/features/feature-previews/PreviewHost";
import { desktopBottom } from "@/features/notifications/NotificationsProvider";
import { useHintBubbleShown } from "@/features/profiles/hint";
import { resetFeaturePreviews, syncFeaturePreviews } from "@/features/feature-previews/sync";
import { getAppInfo } from "@/lib/app-info";
import { FEATURE_PREVIEWS_KEY, serializePreviews } from "@/lib/feature-previews/state-format";
import { ThemeContext, darkTheme, lightTheme, space, type Theme } from "@/theme";

import { getAnimatedStyle } from "../../jest/animated-style";
import type * as SecureStoreFake from "../../jest/expo-secure-store";

const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));
jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: jest.fn()
}));
// The previews of a version being made, whether release-notes/next/ exists or not: this file's
// staging app of 3.0.0 shows them, the released versions' being after its own.
jest.mock("../features/feature-previews/releases.generated", () => ({
  PREVIEW_RELEASES: { next: ["promotion", "settings-search"] }
}));
// The bubble "Your cards are here" as a test sets it (src/features/profiles/hint.ts).
jest.mock("../features/profiles/hint", () => ({
  ...jest.requireActual("../features/profiles/hint"),
  useHintBubbleShown: jest.fn(() => false)
}));

/*
 * The feature previews on screen (src/features/feature-previews/): their scenes, a computer's stack,
 * a phone's dot and block. Their place in the app's shells is in navigation.test.tsx.
 */

beforeEach(() => {
  // The account closed (till mode), its device's copy of before the previews.
  secureStore.items.set(FEATURE_PREVIEWS_KEY, serializePreviews({ since: null, seen: [] }));
  jest.mocked(useReducedMotion).mockReturnValue(false);
  jest.mocked(useHintBubbleShown).mockReturnValue(false);
  jest.mocked(getAppInfo).mockReturnValue({
    version: "3.0.0",
    variant: "staging",
    buildNumber: null,
    commit: null,
    updates: null
  });
});

function previewsOf(due: PreviewId[], arrived = true): Previews {
  return { due, arrived, close: jest.fn(), act: jest.fn() };
}

const themed = (theme: Theme, children: ReactNode) => (
  <ThemeContext value={theme}>{children}</ThemeContext>
);

describe("a preview's scene", () => {
  it("draws each preview in both layouts and both themes, in the app's language", async () => {
    for (const [id, Scene] of Object.entries(SCENES)) {
      for (const layout of ["desktop", "mobile"] as Layout[]) {
        for (const theme of [lightTheme, darkTheme]) {
          const { unmount } = await render(
            themed(theme, <Scene playing={false} layout={layout} />)
          );
          const frame = screen.getByTestId("feature-preview-scene", {
            includeHiddenElements: true
          });
          expect([id, layout, theme.scheme, StyleSheet.flatten(frame.props.style)]).toEqual([
            id,
            layout,
            theme.scheme,
            expect.objectContaining({
              ...SCENE_SIZE[layout],
              // On the content's ground in a computer's card, on the panel's in a phone's.
              backgroundColor:
                layout === "desktop" ? theme.colors.background.app : theme.colors.background.surface
            })
          ]);
          // A drawing: out of the screen readers' reach, the card's title says it.
          expect(screen.queryByTestId("feature-preview-scene")).toBeNull();
          await unmount();
        }
      }
    }
  });

  it("shows its images in turn, the third alone when still", () => {
    expect(SCENE_FRAMES).toBe(4);
    const alone = (clock: number) =>
      Array.from({ length: SCENE_FRAMES }, (_, index) => frameOpacity(clock, index));
    expect(alone(STILL)).toEqual([0, 0, 1, 0]);
    expect(alone(0.125)).toEqual([1, 0, 0, 0]);
    // Two at once only while one fades into the next, the last into the first.
    const crossing = alone(0.25);
    expect(crossing[0]! + crossing[1]!).toBeCloseTo(1);
    const looping = alone(0);
    expect(looping[3]! + looping[0]!).toBeCloseTo(1);
  });

  it("plays in a loop, stands still when it does not play or with Reduce Motion", async () => {
    jest.useFakeTimers();
    try {
      const playing = await renderHook(() => useSceneClock(true));
      expect(playing.result.current.get()).toBe(0);
      await act(async () => {
        jest.advanceTimersByTime(SCENE_MS / 2);
      });
      expect(playing.result.current.get()).toBeGreaterThan(0.3);
      expect(playing.result.current.get()).toBeLessThan(0.7);
      await playing.unmount();

      const still = await renderHook(() => useSceneClock(false));
      await act(async () => {
        jest.advanceTimersByTime(SCENE_MS / 2);
      });
      expect(still.result.current.get()).toBe(STILL);
      await still.unmount();

      jest.mocked(useReducedMotion).mockReturnValue(true);
      const reduced = await renderHook(() => useSceneClock(true));
      await act(async () => {
        jest.advanceTimersByTime(SCENE_MS / 2);
      });
      expect(reduced.result.current.get()).toBe(STILL);
      await reduced.unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("a computer's stack of previews", () => {
  it("shows the first in front, an edge of the next behind, its title, sentence and buttons", async () => {
    const previews = previewsOf(["promotion", "settings-search"]);
    await render(<PreviewDeck previews={previews} />);
    const deck = screen.getByTestId("feature-preview-deck");
    expect(deck).toHaveAccessibleName("New features to discover");
    // Its texts: its line of the notes' (release-notes/3.0.10/en.md).
    expect(screen.getByText("Make your business known, for free")).toBeTruthy();
    expect(screen.getByText(/the app prepares the email for you/)).toBeTruthy();
    expect(screen.getByText("New · 1 of 2")).toBeTruthy();
    expect(
      screen.getByTestId("feature-preview-behind", { includeHiddenElements: true })
    ).toBeTruthy();
    expect(screen.queryByTestId("feature-preview-settings-search")).toBeNull();

    await fireEvent.press(screen.getByTestId("feature-preview-close-promotion"));
    expect(previews.close).toHaveBeenCalledWith("promotion");
    await fireEvent.press(screen.getByTestId("feature-preview-try-promotion"));
    expect(previews.act).toHaveBeenCalledWith("promotion", expect.any(Function));
  });

  it('says "New" alone for a single preview, no edge behind it', async () => {
    await render(<PreviewDeck previews={previewsOf(["promotion"])} />);
    expect(screen.getByText("New")).toBeTruthy();
    expect(
      screen.queryByTestId("feature-preview-behind", { includeHiddenElements: true })
    ).toBeNull();
  });

  it("lets the card tried leave only once its screen opens, the next one staying", async () => {
    // "Try it" with the account closed: the passkey first (usePreviews), `onGo` once it opened.
    let go: (() => void) | undefined;
    const previews: Previews = {
      ...previewsOf(["promotion", "settings-search"]),
      act: jest.fn((_id: PreviewId, onGo?: () => void) => {
        go = onGo;
      })
    };
    const { rerender } = await render(<PreviewDeck previews={previews} />);
    await fireEvent.press(screen.getByTestId("feature-preview-try-promotion"));
    // Waiting for the passkey: the card stays, still in front.
    expect(screen.getByTestId("feature-preview-promotion")).toBeTruthy();
    await act(async () => {
      go?.();
    });
    await rerender(<PreviewDeck previews={{ ...previews, due: ["settings-search"] }} />);
    // The next one in front, the stack still there, the one tried leaving over it.
    expect(screen.getByTestId("feature-preview-deck")).toBeTruthy();
    expect(screen.getByTestId("feature-preview-settings-search")).toBeTruthy();
    expect(screen.getByText("New")).toBeTruthy();
  });

  it("is not there before the previews arrived, nor once none is due", async () => {
    jest.useFakeTimers();
    try {
      const { rerender } = await render(
        <PreviewDeck previews={previewsOf(["promotion"], false)} />
      );
      expect(screen.queryByTestId("feature-preview-deck")).toBeNull();
      await rerender(<PreviewDeck previews={previewsOf(["promotion"])} />);
      expect(screen.getByTestId("feature-preview-deck")).toBeTruthy();
      await rerender(<PreviewDeck previews={previewsOf([])} />);
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(screen.queryByTestId("feature-preview-deck")).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  it("keeps the notifications clear of it, raised above it where they would overlap", () => {
    const deck = { right: 22, bottom: 22, width: 272, height: 300 };
    // No stack of previews: the notifications' own place.
    const usual = desktopBottom(1280, 248, null);
    expect(usual).toBe(space[8]);
    // 1024 wide, the content from 248: the centred stack reaches the card.
    expect(desktopBottom(1024, 248, deck)).toBe(22 + 300 + space[5]);
    // 1920 wide: room enough between them.
    expect(desktopBottom(1920, 248, deck)).toBe(usual);
  });
});

describe("a phone's previews", () => {
  it("are told by an orange dot, there only while shown", async () => {
    const { rerender } = await render(<PreviewDot shown testID="dot" />);
    expect(screen.getByTestId("dot", { includeHiddenElements: true })).toBeTruthy();
    await rerender(<PreviewDot shown={false} testID="dot" />);
    expect(screen.queryByTestId("dot", { includeHiddenElements: true })).toBeNull();
  });

  it("show one at a time at the top of the panel, each closed or tried", async () => {
    const previews = previewsOf(["promotion", "settings-search"]);
    const onLeave = jest.fn();
    await render(<PreviewBlock previews={previews} open onLeave={onLeave} />);
    expect(screen.getByTestId("feature-preview-block")).toBeTruthy();
    expect(screen.getByText("New · 1 of 2")).toBeTruthy();
    expect(screen.getByText("Make your business known, for free")).toBeTruthy();
    // The next one beside it, out of reach until swiped to.
    expect(screen.queryByText("Find a setting in one word")).toBeNull();

    await fireEvent.press(screen.getByTestId("feature-preview-close-promotion"));
    expect(previews.close).toHaveBeenCalledWith("promotion");
    await fireEvent.press(screen.getByTestId("feature-preview-try-promotion"));
    expect(onLeave).toHaveBeenCalled();
    expect(previews.act).toHaveBeenCalledWith("promotion");
  });

  it("keep their text whole beside the scene, in a column of its own width", async () => {
    await render(
      <PreviewBlock
        previews={previewsOf(["promotion", "settings-search"])}
        open
        onLeave={() => undefined}
      />
    );
    // The block of a 390 pt phone's panel.
    await fireEvent(screen.getByTestId("feature-preview-block"), "layout", {
      nativeEvent: { layout: { x: 0, y: 0, width: 314, height: 220 } }
    });
    const column = screen.getByTestId("feature-preview-text-promotion");
    // The page's width less its padding, the scene and the gap: never `flex`, never wider.
    expect(StyleSheet.flatten(column.props.style)).toMatchObject({
      width: 314 - 2 * 12 - SCENE_SIZE.mobile.width - 12
    });
    // Each page as wide as the block, side by side.
    expect(
      StyleSheet.flatten(
        screen.getByTestId("feature-preview-settings-search", { includeHiddenElements: true }).props
          .style
      )
    ).toMatchObject({ width: 314 });
    // Its title and sentence on as many lines as they take: none cut.
    for (const text of ["Make your business known, for free", /the app prepares the email/]) {
      expect(screen.getByText(text).props.numberOfLines).toBeUndefined();
    }
  });

  it("keep 14 pt under the block, folded away with it once the last one is seen", async () => {
    jest.useFakeTimers();
    try {
      const { rerender } = await render(
        <PreviewBlock previews={previewsOf(["promotion"])} open onLeave={() => undefined} />
      );
      const fold = () =>
        screen.getByTestId("feature-preview-fold", { includeHiddenElements: true });
      // Before the block is measured: the gap alone.
      expect(getAnimatedStyle(fold())).toMatchObject({ marginBottom: 14 });
      await fireEvent(screen.getByTestId("feature-preview-block"), "layout", {
        nativeEvent: { layout: { x: 0, y: 0, width: 320, height: 156 } }
      });
      await act(async () => {
        jest.advanceTimersByTime(16);
      });
      expect(getAnimatedStyle(fold())).toMatchObject({ height: 156, marginBottom: 14 });

      await rerender(<PreviewBlock previews={previewsOf([])} open onLeave={() => undefined} />);
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
      expect(getAnimatedStyle(fold())).toMatchObject({ height: 0, marginBottom: 0, opacity: 0 });
    } finally {
      jest.useRealTimers();
    }
  });

  it("are no block at all when none is due", async () => {
    await render(<PreviewBlock previews={previewsOf([])} open onLeave={() => undefined} />);
    expect(
      screen.queryByTestId("feature-preview-block", { includeHiddenElements: true })
    ).toBeNull();
  });
});

describe("the previews a profile shows", () => {
  const owner = (calm = true, allowed = true) => ({
    audience: "owner" as const,
    allowed,
    calm,
    unlock: null
  });

  it("come once known and calm for ARRIVAL_DELAY_MS, and leave as soon as it is not calm", async () => {
    expect(ARRIVAL_DELAY_MS).toBeLessThan(1000);
    jest.useFakeTimers();
    try {
      const { result, rerender } = await renderHook(
        ({ calm }: { calm: boolean }) => usePreviews(owner(calm)),
        { initialProps: { calm: true } }
      );
      // The account closed: read from the device's copy as it mounts.
      await act(async () => undefined);
      expect(result.current.due).toEqual(["promotion", "settings-search"]);
      expect(result.current.arrived).toBe(false);
      await act(async () => {
        jest.advanceTimersByTime(ARRIVAL_DELAY_MS - 1);
      });
      expect(result.current.arrived).toBe(false);
      await act(async () => {
        jest.advanceTimersByTime(1);
      });
      expect(result.current.arrived).toBe(true);
      await rerender({ calm: false });
      expect(result.current.arrived).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('wait for the bubble "Your cards are here" to be gone', async () => {
    jest.mocked(useHintBubbleShown).mockReturnValue(true);
    jest.useFakeTimers();
    try {
      const { result, rerender } = await renderHook(() => useFeaturePreviews(), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <FeaturePreviewsProvider audience="owner" allowed calm unlock={null}>
            {children}
          </FeaturePreviewsProvider>
        )
      });
      await act(async () => {
        await syncFeaturePreviews();
      });
      expect(result.current.due).toEqual(["promotion", "settings-search"]);
      await act(async () => {
        jest.advanceTimersByTime(ARRIVAL_DELAY_MS * 2);
      });
      expect(result.current.arrived).toBe(false);

      jest.mocked(useHintBubbleShown).mockReturnValue(false);
      await rerender({});
      await act(async () => {
        jest.advanceTimersByTime(ARRIVAL_DELAY_MS);
      });
      expect(result.current.arrived).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it("are an owner's only for an owner's previews: none for a card holder", async () => {
    const { result } = await renderHook(() =>
      usePreviews({ audience: "cardHolder", allowed: true, calm: true, unlock: null })
    );
    await act(async () => {
      await syncFeaturePreviews();
    });
    expect(result.current.due).toEqual([]);
  });

  it("are none while what the profile saw is unknown: no device's copy, or one unreadable", async () => {
    for (const stored of [null, '{"version":2}']) {
      resetFeaturePreviews();
      if (stored === null) secureStore.items.delete(FEATURE_PREVIEWS_KEY);
      else secureStore.items.set(FEATURE_PREVIEWS_KEY, stored);
      const { result, unmount } = await renderHook(() => usePreviews(owner()));
      await act(async () => {
        await syncFeaturePreviews();
      });
      expect([stored, result.current.due]).toEqual([stored, []]);
      await unmount();
    }
  });

  it("are none while not allowed (a card holder's account locked)", async () => {
    const { result } = await renderHook(() => usePreviews(owner(true, false)));
    await act(async () => {
      await syncFeaturePreviews();
    });
    expect(result.current.due).toEqual([]);
  });

  it('ask the passkey for "Try it" with the account closed: refused, nothing changes', async () => {
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    try {
      const unlock = jest.fn(() => Promise.resolve(false));
      const onGo = jest.fn();
      const { result } = await renderHook(() =>
        usePreviews({ audience: "owner", allowed: true, calm: true, unlock })
      );
      await act(async () => undefined);
      await act(async () => result.current.act("promotion", onGo));
      expect(unlock).toHaveBeenCalledTimes(1);
      expect(push).not.toHaveBeenCalled();
      expect(onGo).not.toHaveBeenCalled();
      expect(result.current.due).toEqual(["promotion", "settings-search"]);
    } finally {
      push.mockRestore();
    }
  });

  it("open a screen of till mode at once with the account closed, no passkey asked", async () => {
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    try {
      const unlock = jest.fn(() => Promise.resolve(true));
      const onGo = jest.fn();
      const { result } = await renderHook(() =>
        usePreviews({ audience: "owner", allowed: true, calm: true, unlock })
      );
      await act(async () => undefined);
      await act(async () => result.current.act("settings-search", onGo));
      expect(unlock).not.toHaveBeenCalled();
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith("/settings");
      expect(result.current.due).toEqual(["promotion"]);
    } finally {
      push.mockRestore();
    }
  });

  it('open the screen of "Try it" once the shell shows the account open, then see it', async () => {
    const push = jest.spyOn(router, "push").mockImplementation(() => undefined);
    try {
      let open: (opened: boolean) => void = () => undefined;
      const unlock = jest.fn(
        () =>
          new Promise<boolean>((resolve) => {
            open = resolve;
          })
      );
      const onGo = jest.fn();
      const { result, rerender } = await renderHook(
        ({ locked }: { locked: boolean }) =>
          usePreviews({
            audience: "owner",
            allowed: true,
            calm: true,
            unlock: locked ? unlock : null
          }),
        { initialProps: { locked: true } }
      );
      await act(async () => undefined);
      await act(async () => result.current.act("promotion", onGo));
      await act(async () => open(true));
      // The prompt resolved, the shell not yet shown open: its guarded screens not there yet.
      expect(push).not.toHaveBeenCalled();
      await rerender({ locked: false });
      expect(onGo).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith("/settings/promotion");
      expect(result.current.due).toEqual(["settings-search"]);
      expect(secureStore.items.get(FEATURE_PREVIEWS_KEY)).toBe(
        serializePreviews({ since: null, seen: ["promotion"] })
      );
    } finally {
      push.mockRestore();
    }
  });
});
