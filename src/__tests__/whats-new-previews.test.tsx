import "@/i18n";

import { render, screen, within } from "@testing-library/react-native";

import { PreviewCard } from "@/features/feature-previews/PreviewCard";
import { previewTextOf } from "@/features/release-notes/releases";
import { WhatsNewSheet } from "@/features/release-notes/WhatsNewSheet";
import { getAppInfo } from "@/lib/app-info";

/*
 * "What's new" (src/features/release-notes/WhatsNewSheet.tsx): a line that presents a feature
 * preview (its marker, src/lib/release-notes/markdown.ts) shows its title, its sentence and its
 * scene, the very texts of its card.
 */

jest.mock("../lib/app-info", () => ({
  ...jest.requireActual("../lib/app-info"),
  getAppInfo: jest.fn()
}));
jest.mock("../features/release-notes/notes.generated", () => {
  const next =
    "### New\n\n" +
    "- **Make your business known**: the app prepares the email. <!-- preview:promotion -->\n" +
    "- **Of a newer app**: its sentence. <!-- preview:newer-one -->\n" +
    "- **Settings**: a line as written.";
  return {
    NOTES: {
      next: { fr: next, en: next, de: next, it: next, es: next, pt: next, fi: next }
    }
  };
});

beforeEach(() => {
  jest.mocked(getAppInfo).mockReturnValue({
    version: "3.0.0",
    variant: "staging",
    buildNumber: null,
    commit: null,
    updates: null
  });
});

const HIDDEN = { includeHiddenElements: true };

describe("a feature preview's line in What's new", () => {
  it("shows its title, its sentence, then its scene", async () => {
    await render(<WhatsNewSheet visible onClose={() => undefined} fresh={null} />);
    const line = await screen.findByTestId("whats-new-preview-promotion");
    expect(within(line).getByText("Make your business known")).toBeTruthy();
    expect(within(line).getByText("the app prepares the email.")).toBeTruthy();
    expect(within(line).getByTestId("feature-preview-scene", HIDDEN)).toBeTruthy();
    // Nothing of its marker.
    expect(screen.queryByText(/<!--/)).toBeNull();
  });

  it("says the very texts of the preview's card", async () => {
    expect(previewTextOf("promotion", "en")).toEqual({
      title: "Make your business known",
      body: "the app prepares the email."
    });
    await render(
      <PreviewCard
        id="promotion"
        index={0}
        count={1}
        playing={false}
        onClose={() => undefined}
        onTry={() => undefined}
      />
    );
    expect(screen.getByText("Make your business known")).toBeTruthy();
    expect(screen.getByText("the app prepares the email.")).toBeTruthy();
  });

  it("is a line as written, without a scene, for a preview this app does not know", async () => {
    await render(<WhatsNewSheet visible onClose={() => undefined} fresh={null} />);
    expect(await screen.findByText(/its sentence\./)).toBeTruthy();
    expect(screen.queryByTestId("whats-new-preview-newer-one", HIDDEN)).toBeNull();
    expect(screen.getAllByTestId("feature-preview-scene", HIDDEN)).toHaveLength(1);
  });
});
