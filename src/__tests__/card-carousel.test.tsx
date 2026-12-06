import { act, render, screen } from "@testing-library/react-native";
import { Platform, StyleSheet } from "react-native";

import { CardCarousel, type CarouselCard } from "@/features/card/CardCarousel";
import { loadImage, rememberImage } from "@/features/media/images";
import type { CardState } from "@/lib/card/card-record";

import { DESIGNED_UIDS } from "../../jest/card-designs";
import type * as CardDesignsFake from "../../jest/card-designs";

jest.mock("@/features/card/card-designs.generated", () =>
  jest.requireActual<typeof CardDesignsFake>("../../jest/card-designs").fakeCardDesigns()
);

/** What the carousel and a face read of a card (CardFaceView: its id, look and issuer). */
function carouselCard(cardId: string, label: string): CarouselCard {
  const card = { cardId, look: null, issuer: null } as unknown as CardState;
  return { card, label, status: null, paused: false };
}

const CARDS = [carouselCard("04a1b2c3d4e5f6", "Card A"), carouselCard("04f6e5d4c3b2a1", "Card B")];

type Handler = (event: { nativeEvent: { pageX: number; pageY: number } }) => unknown;

/** The carousel's responder handler `name`, called as React Native would, at (x, y). */
async function touch(name: string, x: number, y: number): Promise<unknown> {
  const handler = screen.getByTestId("cards-carousel").props[name] as Handler;
  let result: unknown;
  await act(async () => {
    result = handler({ nativeEvent: { pageX: x, pageY: y } });
  });
  return result;
}

describe('the carousel of "Cards"', () => {
  it("keeps a slide sideways from the screen's scroll, drifting up and down, and goes on a card", async () => {
    const onSelect = jest.fn();
    await render(<CardCarousel cards={CARDS} index={0} onSelect={onSelect} />);
    expect(await touch("onStartShouldSetResponderCapture", 200, 300)).toBe(false);
    // Sideways more than up: the row's.
    expect(await touch("onMoveShouldSetResponderCapture", 190, 296)).toBe(true);
    // Taken: the native scroll (Android's) is blocked for the rest of the slide (React Native's
    // responder blocks the host one when the grant returns true).
    expect(await touch("onResponderGrant", 190, 296)).toBe(true);
    expect(await touch("onResponderTerminationRequest", 150, 330)).toBe(false);
    // Drifting down on the way, it still slides the row: the next card.
    await touch("onResponderMove", 150, 330);
    await touch("onResponderRelease", 120, 340);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("keeps where the first finger went down when a second one touches the row meanwhile", async () => {
    const onSelect = jest.fn();
    await render(<CardCarousel cards={CARDS} index={0} onSelect={onSelect} />);
    await touch("onStartShouldSetResponderCapture", 200, 300);
    expect(await touch("onMoveShouldSetResponderCapture", 180, 302)).toBe(true);
    await touch("onResponderGrant", 180, 302);
    // A second finger, further left: the slide is still measured from the first one's start.
    await touch("onStartShouldSetResponderCapture", 60, 300);
    await touch("onResponderMove", 120, 300);
    await touch("onResponderRelease", 120, 300);
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("leaves a slide up or down to the screen's scroll", async () => {
    const onSelect = jest.fn();
    await render(<CardCarousel cards={CARDS} index={0} onSelect={onSelect} />);
    await touch("onStartShouldSetResponderCapture", 200, 300);
    expect(await touch("onMoveShouldSetResponderCapture", 192, 280)).toBe(false);
    // A move of a few points, a tap's: neither.
    await touch("onStartShouldSetResponderCapture", 200, 300);
    expect(await touch("onMoveShouldSetResponderCapture", 196, 301)).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("lets a browser scroll the page up and down only, never sideways over it", async () => {
    // In the app, no such style (React Native has none).
    await render(<CardCarousel cards={CARDS} index={0} onSelect={() => {}} />);
    expect(StyleSheet.flatten(screen.getByTestId("cards-carousel").props.style)).not.toHaveProperty(
      "touchAction"
    );
    await screen.unmount();

    const os = jest.replaceProperty(Platform, "OS", "web");
    await render(<CardCarousel cards={CARDS} index={0} onSelect={() => {}} />);
    expect(StyleSheet.flatten(screen.getByTestId("cards-carousel").props.style)).toMatchObject({
      touchAction: "pan-y pinch-zoom"
    });
    os.restore();
  });
});

describe("the chosen card's name above the carousel", () => {
  /** A card of `uid`, its colour chosen, and `issuer` (a v2 card's visual) if any. */
  const named = (
    cardId: string,
    uid: string,
    label: string,
    issuer: CardState["issuer"] = null
  ): CarouselCard => ({
    card: { cardId, uid, look: { kind: "color", color: "plum" }, issuer } as unknown as CardState,
    label,
    status: null,
    paused: false
  });
  /** A card of no design (the fake NTAG 424's UID). */
  const PLAIN_UID = "04996c6a926980";
  const IMAGE = { key: "11".repeat(32), hash: "22".repeat(32) };
  const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  const ROW = [
    named("c1", DESIGNED_UIDS.alps, "Everyday"),
    named("c2", PLAIN_UID, "Savings"),
    named("c3", PLAIN_UID, "Travel", { image: IMAGE, number: "4821-0937-5530-1186", white: false })
  ];
  /** The line above the row, hidden from a screen reader (each card's place says its name). */
  const above = () => screen.getByTestId("cards-carousel-name", { includeHiddenElements: true });
  /** What the faces write: their labels. */
  const written = () =>
    screen.queryAllByTestId("card-face-label").map((label) => label.props.children as string);

  it("shows over a printed design, centred and hidden from a screen reader (its place says it)", async () => {
    await render(<CardCarousel cards={ROW} index={0} onSelect={() => {}} />);
    expect(above()).toHaveTextContent("Everyday");
    expect(above()).toHaveStyle({ textAlign: "center" });
    expect(above().props.importantForAccessibility).toBe("no-hide-descendants");
    expect(screen.queryByTestId("cards-carousel-name")).toBeNull();
    // Written above only: not on its face.
    expect(written()).not.toContain("Everyday");
  });

  it("stays an empty line over a colour (its name on its face) and the place to add a card", async () => {
    await render(<CardCarousel cards={ROW} index={1} onSelect={() => {}} />);
    // The line keeps its height (a no-break space): nothing under it moves from card to card.
    expect(above().props.children).toBe("\u00a0");
    expect(written()).toContain("Savings");
    await screen.rerender(<CardCarousel cards={ROW} index={ROW.length} onSelect={() => {}} />);
    expect(above().props.children).toBe("\u00a0");
  });

  it("shows over a v2 card's visual once read, its face's label until then", async () => {
    await render(<CardCarousel cards={ROW} index={2} onSelect={() => {}} />);
    // Not on the relays: the face's sand, its name written on it, nothing above.
    expect(await act(() => loadImage(IMAGE))).toBeNull();
    expect(above().props.children).toBe("\u00a0");
    expect(written()).toContain("Travel");
    await screen.unmount();

    rememberImage(IMAGE, PNG);
    await render(<CardCarousel cards={ROW} index={2} onSelect={() => {}} />);
    expect(above()).toHaveTextContent("Travel");
    expect(written()).not.toContain("Travel");
  });
});
