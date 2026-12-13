import "@/i18n";

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { useReducedMotion } from "react-native-reanimated";

import { closeAccount, updateAccount } from "@/features/account/session";
import type { NavigationProps } from "@/features/navigation/AppShell";
import { DockAreaProvider } from "@/features/navigation/dock-area";
import { DEFAULT_DOCK, type Destination } from "@/features/navigation/destinations";
import { DOCK } from "@/features/navigation/dock-layout";
import { saveDock } from "@/features/navigation/dock-store";
import { MobileNavigation } from "@/features/navigation/MobileNavigation";
import { motion } from "@/theme";

import { openMerchantAccount } from "../../jest/account";
import { getAnimatedStyle } from "../../jest/animated-style";
import type * as FileSystemFake from "../../jest/expo-file-system";
import type * as SecureStoreFake from "../../jest/expo-secure-store";

// Reanimated runs for real here (driven by fake timers); only Reduce Motion is switchable.
jest.mock("react-native-reanimated", () => ({
  __esModule: true,
  ...jest.requireActual("react-native-reanimated"),
  useReducedMotion: jest.fn(() => false)
}));

type Node = ReturnType<typeof screen.getByTestId>;

/**
 * The till-mode layer as Chromium lays it out (Pixel 7): "Charge" after the
 * dock's padding, then "Settings" 4 pt further, as wide as the padlock.
 */
const CHARGE = { left: DOCK.padding, width: 104 };
const SETTINGS = { left: DOCK.padding + 104 + 4, width: DOCK.lock };

function dock({
  current,
  unlocked = false,
  navigate = () => undefined
}: {
  current: Destination | null;
  unlocked?: boolean;
  navigate?: (destination: Destination) => void;
}) {
  const props: NavigationProps = {
    kind: "merchant",
    current,
    unlocked,
    unlocking: false,
    preparing: false,
    invoiceShown: false,
    fullScreen: false,
    navigate,
    unlock: () => undefined,
    lock: () => undefined,
    profilesOpen: false,
    onProfiles: () => undefined
  };
  // As the shell draws it (AppShell): in its dock's area.
  return (
    <DockAreaProvider docked hidden={false}>
      <MobileNavigation {...props} />
    </DockAreaProvider>
  );
}

const hidden = { includeHiddenElements: true };

/** Jest has no layout: the till-mode layer's "Charge" and "Settings" get the places above. */
async function layOutTill() {
  const layout = ({ left, width }: { left: number; width: number }) => ({
    nativeEvent: { layout: { x: left, y: DOCK.padding, width, height: DOCK.item } }
  });
  await fireEvent(screen.getByTestId("dock-charge"), "layout", layout(CHARGE));
  await fireEvent(screen.getByTestId("dock-settings"), "layout", layout(SETTINGS));
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

const mark = () =>
  getAnimatedStyle(screen.getByTestId("dock-till-mark", hidden)) as Record<string, number>;
const fill = (testID: string) =>
  StyleSheet.flatten(screen.getByTestId(testID, hidden).props.style).backgroundColor;

describe("MobileNavigation (an owner's dock, mobile)", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.mocked(useReducedMotion).mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it("marks the till's screen before the layer is laid out, then by a mark placed at once", async () => {
    const view = await render(dock({ current: "pos" }));
    // Before the layout: the sand fill on "Charge" itself, no mark yet.
    expect(screen.queryByTestId("dock-till-mark", hidden)).toBeNull();
    expect(fill("dock-charge")).toBeDefined();
    expect(fill("dock-settings")).toBeUndefined();
    await view.rerender(dock({ current: "settings" }));
    expect(fill("dock-charge")).toBeUndefined();
    expect(fill("dock-settings")).toBeDefined();

    await layOutTill();
    // Under "Settings" at once, nothing slides; the buttons lose their own fill.
    expect(mark()).toMatchObject(SETTINGS);
    expect(fill("dock-charge")).toBeUndefined();
    expect(fill("dock-settings")).toBeUndefined();
  });

  it("slides the till's mark to Settings and back", async () => {
    const navigate = jest.fn();
    const view = await render(dock({ current: "pos", navigate }));
    await layOutTill();
    expect(mark()).toMatchObject(CHARGE);

    await fireEvent.press(screen.getByTestId("dock-settings"));
    expect(navigate).toHaveBeenCalledWith("settings");
    await view.rerender(dock({ current: "settings", navigate }));
    await advance(motion.navIndicator / 2);
    // On the way: between the two, narrowing from the width of "Charge" to the padlock's.
    expect(mark().left).toBeGreaterThan(CHARGE.left);
    expect(mark().left).toBeLessThan(SETTINGS.left);
    expect(mark().width).toBeLessThan(CHARGE.width);
    expect(mark().width).toBeGreaterThan(SETTINGS.width);
    await advance(motion.navIndicator);
    expect(mark()).toMatchObject(SETTINGS);

    // Back to the till, and a route outside the destinations: under "Charge", as before.
    await view.rerender(dock({ current: null, navigate }));
    await advance(motion.navIndicator);
    expect(mark()).toMatchObject(CHARGE);
  });

  it("with Reduce Motion, moves the till's mark at once", async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const view = await render(dock({ current: "pos" }));
    await layOutTill();

    await view.rerender(dock({ current: "settings" }));
    await advance(1);
    expect(mark()).toMatchObject(SETTINGS);
  });

  it("lets the slots take taps once unlocked: their box-none from a sheet, never inline", async () => {
    const navigate = jest.fn();
    const view = await render(dock({ current: "settings", navigate }));
    // The slots' container (above each slot's place).
    const slots = () => screen.getByTestId("dock-slot-0", hidden).parent!.parent as Node;
    expect(StyleSheet.flatten(slots().props.style).pointerEvents).toBe("none");

    // The web drops an inline box-none, which leaves till mode's `none` in place: the dock would
    // take no tap after the passkey. ESLint refuses an inline one (eslint.config.js); here,
    // the style's entry that sets it is a sheet's, the same object at every render.
    await view.rerender(dock({ current: "settings", navigate, unlocked: true }));
    const entries = () =>
      (slots().props.style as object[]).flat().filter((entry) => entry && "pointerEvents" in entry);
    const [boxNone] = entries();
    expect(entries()).toEqual([{ pointerEvents: "box-none" }]);
    await view.rerender(dock({ current: "wallet", navigate, unlocked: true }));
    expect(entries()[0]).toBe(boxNone);

    await fireEvent.press(screen.getByTestId("dock-slot-2"));
    expect(navigate).toHaveBeenCalledWith("settings");
  });
});

describe("the dock of a device that never customised it", () => {
  const fileSystem = jest.requireMock<typeof FileSystemFake>("expo-file-system");
  const secureStore = jest.requireMock<typeof SecureStoreFake>("expo-secure-store");

  beforeEach(() => {
    fileSystem.resetFileSystem();
    secureStore.resetSecureStore();
  });

  afterEach(() => {
    closeAccount();
  });

  /** The destination each of the three slots opens, as pressed. */
  async function slots(): Promise<Destination[]> {
    const navigate = jest.fn();
    await render(dock({ current: "pos", unlocked: true, navigate }));
    // The stored dock read (none here unless a test saved one).
    await act(async () => undefined);
    for (const slot of [0, 1, 2]) {
      await fireEvent.press(screen.getByTestId(`dock-slot-${slot}`));
    }
    expect(screen.queryByTestId("dock-slot-3")).toBeNull();
    return navigate.mock.calls.map(([destination]) => destination as Destination);
  }

  it("is the default one: Charge, Wallet, Settings, the profile's chip first", async () => {
    await openMerchantAccount();
    await expect(slots()).resolves.toEqual(["pos", "wallet", "settings"]);
    expect(DEFAULT_DOCK).toEqual(["pos", "wallet", "settings"]);
    expect(screen.getByTestId("profile-chip")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("dock-more"));
    expect(screen.getByTestId("more-employees")).toBeTruthy();
  });

  it('is the same for an account that holds cards: no "Cards", each card a profile of its own', async () => {
    await openMerchantAccount({ withCards: true });
    await expect(slots()).resolves.toEqual(["pos", "wallet", "settings"]);
    await fireEvent.press(screen.getByTestId("dock-more"));
    expect(screen.getByTestId("more-employees")).toBeTruthy();
    expect(screen.queryByTestId("more-cards")).toBeNull();
  });

  it("stays the default one as the account's settings come (another device's)", async () => {
    await openMerchantAccount();
    const navigate = jest.fn();
    await render(dock({ current: "pos", unlocked: true, navigate }));
    await act(async () => {
      await updateAccount({ withCards: true });
    });
    await fireEvent.press(screen.getByTestId("dock-slot-2"));
    expect(navigate).toHaveBeenCalledWith("settings");
  });

  it("keeps the dock this device saved, its first three slots of a dock of four", async () => {
    await saveDock(["pos", "articles", "wallet"]);
    await openMerchantAccount({ withCards: true });
    await expect(slots()).resolves.toEqual(["pos", "articles", "wallet"]);
  });

  it("shows the till mode's layer as ever: Charge and Settings, without the passkey", async () => {
    await openMerchantAccount({ withCards: true });
    await render(dock({ current: "pos" }));
    expect(screen.getByTestId("dock-charge")).toBeTruthy();
    expect(screen.getByTestId("dock-settings")).toBeTruthy();
    const slotsArea = screen.getByTestId("dock-slot-0", hidden).parent!.parent as Node;
    expect(StyleSheet.flatten(slotsArea.props.style).pointerEvents).toBe("none");
  });
});
