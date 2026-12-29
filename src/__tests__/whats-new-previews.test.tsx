import "@/i18n";

import { render, screen, within } from "@testing-library/react-native";

import { PreviewCard } from "@/features/feature-previews/PreviewCard";
import { WhatsNewSheet } from "@/features/release-notes/WhatsNewSheet";
import { getAppInfo } from "@/lib/app-info";

/*
 * "What's new" (src/features/release-notes/WhatsNewSheet.tsx): a line that presents feature previews
 * (its markers, src/lib/release-notes/markdown.ts) shows its title, its text and their scenes; with
 * several, each beside the title and sentence of its card.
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
    "- **Bank card**: link it in **Settings**, then charge. " +
    "<!-- preview:card-links --> <!-- preview:newer-two --> <!-- preview:bank-card -->\n" +
    "- No title here. <!-- preview:contacts -->\n" +
    "- **Other**: a line as written.";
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

  it("shows the scenes of its several previews in order, each with its card's texts", async () => {
    await render(<WhatsNewSheet visible onClose={() => undefined} fresh={null} />);
    expect(await screen.findByText("Bank card")).toBeTruthy();
    // The rest of the line under its title, its bold kept.
    expect(screen.getByText("link it in Settings, then charge.")).toBeTruthy();
    expect(screen.getByText("Settings", { exact: true })).toBeTruthy();
    const ids = screen
      .getAllByTestId(/^whats-new-preview-(card-links|bank-card|newer-two)$/)
      .map((row) => String(row.props.testID));
    expect(ids).toEqual(["whats-new-preview-card-links", "whats-new-preview-bank-card"]);
    for (const [id, title, body] of [
      ["card-links", "Remote card", /^Your payment links and invoices/],
      ["bank-card", "Visa & Mastercard", /^Contactless on your Android phone/]
    ] as const) {
      const row = within(screen.getByTestId(`whats-new-preview-${id}`));
      expect(row.getByText(title)).toBeTruthy();
      expect(row.getByText(body)).toBeTruthy();
      expect(row.getByTestId("feature-preview-scene", HIDDEN)).toBeTruthy();
    }
  });

  it("shows a marked line without a title as written, then its scene", async () => {
    await render(<WhatsNewSheet visible onClose={() => undefined} fresh={null} />);
    const line = within(await screen.findByTestId("whats-new-preview-contacts"));
    expect(line.getByText("No title here.")).toBeTruthy();
    expect(line.getByTestId("feature-preview-scene", HIDDEN)).toBeTruthy();
  });

  it("leaves the preview's card its own texts", async () => {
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
    expect(screen.getByText("Make your business known, for free")).toBeTruthy();
    expect(screen.getByText(/^sattle\.me announces it on its networks/)).toBeTruthy();
  });

  it("is a line as written, without a scene, for a preview this app does not know", async () => {
    await render(<WhatsNewSheet visible onClose={() => undefined} fresh={null} />);
    expect(await screen.findByText(/its sentence\./)).toBeTruthy();
    expect(screen.queryByTestId("whats-new-preview-newer-one", HIDDEN)).toBeNull();
    expect(screen.getAllByTestId("feature-preview-scene", HIDDEN)).toHaveLength(4);
  });
});
