import "@/i18n";

import { fireEvent, render, screen } from "@testing-library/react-native";
import { StyleSheet } from "react-native";

import { ownerRubrics, ownerSections } from "@/features/settings/OwnerSettings";
import {
  SettingsEntries,
  type SettingsEntry,
  type SettingsEntryGroup
} from "@/features/settings/parts";
import { lightColors as colors } from "@/theme";

type Node = ReturnType<typeof screen.getByTestId>;

const entry = (key: string, extra: Partial<SettingsEntry> = {}): SettingsEntry => ({
  key,
  title: key,
  summary: `${key}…`,
  icon: "circle-info",
  onPress: jest.fn(),
  testID: `entry-${key}`,
  ...extra
});

const group = (key: string, entries: SettingsEntry[]): SettingsEntryGroup => ({
  key,
  label: `Group ${key}`,
  entries
});

const style = (node: Node) => StyleSheet.flatten(node.props.style) ?? {};

/** The first view under `node` (itself excluded) that `match`es, depth first. */
function descendant(node: Node, match: (node: Node) => boolean): Node | null {
  for (const child of node.children) {
    if (typeof child === "string") continue;
    if (match(child as Node)) return child as Node;
    const found = descendant(child as Node, match);
    if (found) return found;
  }
  return null;
}

/** The row of an entry, inside its press area: its height, its line under it. */
const rowOf = (testID: string) =>
  descendant(screen.getByTestId(testID), (node) => style(node).height !== undefined)!;

describe('SettingsEntries ("Settings" on a phone)', () => {
  it("titles each theme's card when there are several, never a lone one", async () => {
    await render(
      <SettingsEntries
        groups={[group("a", [entry("a1"), entry("a2")]), group("b", [entry("b1")])]}
      />
    );
    expect(screen.getAllByRole("header").map((node) => node.props.children)).toEqual([
      "Group a",
      "Group b"
    ]);

    // A card holder's, an employee's: one card, without its title.
    await render(<SettingsEntries groups={[group("a", [entry("a1"), entry("a2")])]} />);
    expect(screen.queryAllByRole("header")).toHaveLength(0);
    expect(screen.getByTestId("entry-a1")).toBeTruthy();
  });

  it("shows no title nor card for a theme without entries", async () => {
    await render(<SettingsEntries groups={[group("a", [entry("a1")]), group("b", [])]} />);
    expect(screen.queryAllByRole("header")).toHaveLength(0);
  });

  it("reads each entry as a button named by its title and summary, and opens it", async () => {
    const onPress = jest.fn();
    await render(
      <SettingsEntries
        groups={[group("a", [entry("a1", { onPress }), entry("a2", { summary: undefined })])]}
      />
    );
    expect(screen.getByRole("button", { name: "a1, a1…" })).toBeTruthy();
    // Without a summary (no address typed yet): its title alone.
    expect(screen.getByTestId("entry-a2")).toHaveAccessibleName("a2");
    await fireEvent.press(screen.getByTestId("entry-a1"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("parts a card's rows by a line, none under its last", async () => {
    await render(
      <SettingsEntries groups={[group("a", [entry("a1"), entry("a2"), entry("a3")])]} />
    );
    expect(style(rowOf("entry-a1")).borderBottomWidth).toBe(1);
    expect(style(rowOf("entry-a2")).borderBottomWidth).toBe(1);
    expect(style(rowOf("entry-a3")).borderBottomWidth).toBeUndefined();
  });

  it("greys a disabled entry on sand: still a button, disabled, opening nothing", async () => {
    const onPress = jest.fn();
    await render(
      <SettingsEntries
        groups={[
          group("a", [
            entry("a1", { onPress, disabled: true }),
            entry("a2", { disabled: true, summary: undefined }),
            entry("help")
          ])
        ]}
      />
    );
    const locked = screen.getByTestId("entry-a1");
    expect(locked).toBeDisabled();
    expect(locked.props.accessibilityRole).toBe("button");
    expect(locked).toHaveAccessibleName("a1, a1…");
    expect(screen.getByTestId("entry-a2")).toHaveAccessibleName("a2");
    // Sand across the card's width (disabled is sand, never opacity), its line kept.
    expect(style(locked).backgroundColor).toBe(colors.background.subtle);
    expect(style(locked).opacity).toBeUndefined();
    expect(style(rowOf("entry-a1")).borderBottomWidth).toBe(1);
    await fireEvent.press(locked);
    expect(onPress).not.toHaveBeenCalled();
    // The one that works ("Help" in till mode): enabled, on its card's white.
    expect(screen.getByTestId("entry-help")).toBeEnabled();
    expect(screen.getByTestId("entry-help").props.accessibilityState?.disabled).toBeFalsy();
  });
});

describe("ownerSections (a phone's rubrics, by theme)", () => {
  it.each([false, true])("holds every rubric once (card holder: %s)", (cardHolder) => {
    const rubrics = ownerSections(cardHolder).flatMap((section) => section.rubrics);
    expect([...rubrics].sort()).toEqual([...ownerRubrics(cardHolder)].sort());
  });

  it("groups a merchant's by business (its promotion too), payments and app, a card holder's in one", () => {
    expect(ownerSections(false)).toEqual([
      { key: "business", rubrics: ["identity", "address", "billing", "promotion"] },
      { key: "payments", rubrics: ["charging", "printing", "payouts"] },
      { key: "app", rubrics: ["display", "network", "security", "account", "help"] }
    ]);
    expect(ownerSections(true)).toEqual([
      { key: "app", rubrics: ["display", "network", "security", "account", "help"] }
    ]);
  });
});
