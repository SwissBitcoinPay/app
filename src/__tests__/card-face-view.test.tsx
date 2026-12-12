import { act, render, screen } from "@testing-library/react-native";
import { StyleSheet, View, type ImageStyle, type StyleProp } from "react-native";

import {
  CARD_HEIGHT,
  CARD_WIDTH,
  CardFaceView,
  CardMini,
  CardUnderFace
} from "@/features/card/CardFaceView";
import { CARD_ASPECT } from "@/features/card/card-look";
import { loadImage, rememberImage } from "@/features/media/images";
import { lightColors as colors, palette } from "@/theme";

import { DESIGN_IMAGES, DESIGNED_UIDS } from "../../jest/card-designs";
import type * as CardDesignsFake from "../../jest/card-designs";
import { drawn, svgColour } from "../../jest/svg";

jest.mock("@/features/card/card-designs.generated", () =>
  jest.requireActual<typeof CardDesignsFake>("../../jest/card-designs").fakeCardDesigns()
);

const CARD_ID = "04a1b2c3d4e5f6";
/** A card of no design (the fake NTAG 424's UID). */
const UID = "04996c6a926980";
const IMAGE = { key: "11".repeat(32), hash: "22".repeat(32) };
const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const ISSUER = { image: IMAGE, number: "4821-0937-5530-1186", white: false };
/** The size of a design's file (assets/images/card-designs/). */
const DESIGN_FILE = { width: 900, height: 568 };
const FILL = { position: "absolute", top: 0, left: 0 } as const;

/**
 * An image's style as it lays out: a bundled image's own size first, then the style it was given
 * (React Native's order, react-native-web's too). What the style does not set, the file's size does.
 */
function laidOut(style: StyleProp<ImageStyle>) {
  return StyleSheet.flatten([DESIGN_FILE, style]);
}

describe("a card's face", () => {
  it("writes nothing over a v2 card's visual, even the name its holder gave it, nor its number", async () => {
    rememberImage(IMAGE, PNG);
    await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Everyday"
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(screen.queryByText("Everyday")).toBeNull();
    expect(screen.queryByText("4821-0937-5530-1186")).toBeNull();
  });

  it('writes nothing over a v2 card\'s visual without a name: never "Card 0403"', async () => {
    rememberImage(IMAGE, PNG);
    await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Card 0403"
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(screen.queryByText("4821-0937-5530-1186")).toBeNull();
  });

  it("draws no stage's mark over a v2 card's visual where it is held", async () => {
    rememberImage(IMAGE, PNG);
    await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Everyday"
        mark={<View testID="mark" />}
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(screen.queryByTestId("mark")).toBeNull();
  });

  it("draws a v2 card's pause stripes over its visual in its ink", async () => {
    rememberImage(IMAGE, PNG);
    const dark = await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Everyday"
        paused
        testID="face"
      />
    );
    const [stripes] = drawn("RNSVGPath");
    expect(svgColour(stripes.props.fill).rgb).toBe(palette.white);
    expect(dark.queryByTestId("face-label")).toBeNull();
    await dark.unmount();

    await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: { ...ISSUER, white: true } }}
        label="Everyday"
        paused
        testID="face"
      />
    );
    const [light] = drawn("RNSVGPath");
    expect(svgColour(light.props.fill).rgb).toBe(palette.ink);
  });

  it("writes a v2 card's label and the stage's mark while its visual is not read, never its number", async () => {
    await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Card 0403"
        mark={<View testID="mark" />}
        testID="face"
      />
    );
    // Read from the relays, which do not hold it (the face's own read, shared): the sand, the name
    // over it in ink, once the read is over too.
    expect(await act(() => loadImage(IMAGE))).toBeNull();
    expect(screen.getByTestId("face-label")).toHaveTextContent("Card 0403");
    expect(screen.getByTestId("face-label")).toHaveStyle({ color: palette.ink });
    expect(screen.getByTestId("mark")).toBeTruthy();
    expect(screen.queryByTestId("face-image")).toBeNull();
    expect(screen.queryByText("4821-0937-5530-1186")).toBeNull();
  });

  it("writes the name over a colour and over an image its holder imported", async () => {
    const colour = await render(
      <CardFaceView
        card={{
          cardId: CARD_ID,
          uid: UID,
          look: { kind: "color", color: "plum" },
          issuer: null
        }}
        label="Everyday"
        testID="face"
      />
    );
    expect(colour.getByTestId("face-label")).toHaveTextContent("Everyday");
    await colour.unmount();

    rememberImage(IMAGE, PNG);
    await render(
      <CardFaceView
        card={{
          cardId: CARD_ID,
          uid: UID,
          look: { kind: "image", image: IMAGE, ink: "dark" },
          issuer: null
        }}
        label="Everyday"
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.getByTestId("face-label")).toHaveTextContent("Everyday");
  });

  it("keeps the name over an image its holder imported, a v2 visual without image beside it", async () => {
    rememberImage(IMAGE, PNG);
    await render(
      <CardFaceView
        card={{
          cardId: CARD_ID,
          uid: UID,
          look: { kind: "image", image: IMAGE, ink: "dark" },
          issuer: null
        }}
        label="Everyday"
        legacy={{ number: ISSUER.number, white: true, image: { status: "none" } }}
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.getByTestId("face-label")).toHaveTextContent("Everyday");
  });

  it("fills the face with a v2 card's visual or an image its holder imported, at the face's size", async () => {
    rememberImage(IMAGE, PNG);
    const issuer = await render(
      <CardFaceView
        card={{ cardId: CARD_ID, uid: UID, look: null, issuer: ISSUER }}
        label="Everyday"
        testID="face"
      />
    );
    // Read from the relays ({ uri }): no size of its own, only the face's.
    expect(issuer.getByTestId("face-image").props.source).toHaveProperty("uri");
    expect(StyleSheet.flatten(issuer.getByTestId("face-image").props.style)).toMatchObject({
      ...FILL,
      width: CARD_WIDTH,
      height: CARD_HEIGHT
    });
    await issuer.unmount();

    await render(
      <CardFaceView
        card={{
          cardId: CARD_ID,
          uid: UID,
          look: { kind: "image", image: IMAGE, ink: "dark" },
          issuer: null
        }}
        label="Everyday"
        width={240}
        testID="face"
      />
    );
    expect(StyleSheet.flatten(screen.getByTestId("face-image").props.style)).toMatchObject({
      ...FILL,
      width: 240,
      height: Math.round(240 / CARD_ASPECT)
    });
  });

  it("writes a v2 card found's label and number over its colour only, never over its visual", async () => {
    const card = {
      cardId: CARD_ID,
      uid: UID,
      look: { kind: "color", color: "plum" } as const,
      issuer: null
    };
    const legacy = { number: ISSUER.number, white: true };
    const colour = await render(
      <CardFaceView
        card={card}
        label="Card 0403"
        legacy={{ ...legacy, image: { status: "none" } }}
      />
    );
    expect(colour.getByText("Card 0403")).toBeTruthy();
    expect(colour.getByText("4821-0937-5530-1186")).toBeTruthy();
    await colour.unmount();

    const loading = await render(
      <CardFaceView
        card={card}
        label="Card 0403"
        legacy={{ ...legacy, image: { status: "loading" } }}
      />
    );
    expect(loading.getByText("Card 0403")).toBeTruthy();
    expect(loading.queryByText("4821-0937-5530-1186")).toBeNull();
    await loading.unmount();

    await render(
      <CardFaceView
        card={card}
        label="Everyday"
        legacy={{ ...legacy, image: { status: "shown", uri: "data:image/jpeg;base64,AA==" } }}
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(screen.queryByText("Everyday")).toBeNull();
    expect(screen.queryByText("4821-0937-5530-1186")).toBeNull();
  });
});

describe("a card's printed design", () => {
  const designed = (uid: string = DESIGNED_UIDS.alps) => ({
    cardId: CARD_ID,
    uid,
    look: { kind: "color", color: "plum" } as const,
    issuer: null
  });

  it("is drawn at once from the bundle, nothing written over it, its pause stripes in its ink", async () => {
    const light = await render(
      <CardFaceView card={designed()} label="Everyday" paused testID="face" />
    );
    expect(light.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.alps);
    expect(light.queryByTestId("face-label")).toBeNull();
    expect(light.queryByText("Everyday")).toBeNull();
    expect(svgColour(drawn("RNSVGPath")[0].props.fill).rgb).toBe(palette.white);
    await light.unmount();

    await render(
      <CardFaceView card={designed(DESIGNED_UIDS.lake)} label="Everyday" paused testID="face" />
    );
    expect(screen.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.lake);
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(svgColour(drawn("RNSVGPath")[0].props.fill).rgb).toBe(palette.ink);
  });

  it('writes nothing over it without a name: never "Card 0403"', async () => {
    await render(<CardFaceView card={designed()} label="Card 0403" testID="face" />);
    expect(screen.getByTestId("face-image")).toBeTruthy();
    expect(screen.queryByTestId("face-label")).toBeNull();
  });

  it("draws it alone where the card is held: neither its name nor the stage's mark", async () => {
    await render(
      <CardFaceView
        card={designed()}
        label="Everyday"
        mark={<View testID="mark" />}
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.alps);
    expect(screen.queryByTestId("face-label")).toBeNull();
    expect(screen.queryByTestId("mark")).toBeNull();
  });

  it("shows at once on a v2 card found, before its visual is downloaded or shown", async () => {
    for (const image of [
      { status: "loading" } as const,
      { status: "shown", uri: "data:image/jpeg;base64,AA==" } as const
    ]) {
      const found = await render(
        <CardFaceView
          card={designed()}
          label="Card 0403"
          legacy={{ number: ISSUER.number, white: true, image }}
          testID="face"
        />
      );
      expect(found.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.alps);
      expect(found.queryByTestId("face-label")).toBeNull();
      expect(found.queryByText("4821-0937-5530-1186")).toBeNull();
      await found.unmount();
    }
  });

  it("never writes a v2 card's number over it", async () => {
    await render(
      <CardFaceView
        card={designed()}
        label="Card 0403"
        legacy={{ number: ISSUER.number, white: true, image: { status: "none" } }}
        testID="face"
      />
    );
    expect(screen.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.alps);
    expect(screen.queryByText("4821-0937-5530-1186")).toBeNull();
  });

  it("comes before a v2 card's visual, even not read, and a card of no design keeps its colour", async () => {
    // The v2 visual not read (no image remembered): the design shows all the same, at once.
    const issuer = await render(
      <CardFaceView card={{ ...designed(), issuer: ISSUER }} label="Everyday" testID="face" />
    );
    expect(issuer.getByTestId("face-image").props.source).toBe(DESIGN_IMAGES.alps);
    expect(issuer.queryByTestId("face-label")).toBeNull();
    await issuer.unmount();

    await render(<CardFaceView card={designed(UID)} label="Everyday" testID="face" />);
    expect(screen.queryByTestId("face-image")).toBeNull();
    expect(screen.getByTestId("face-label")).toHaveTextContent("Everyday");
  });

  it("fills the face, whole, at the face's size and never its file's", async () => {
    const face = await render(<CardFaceView card={designed()} label="Everyday" testID="face" />);
    expect(laidOut(face.getByTestId("face-image").props.style)).toMatchObject({
      ...FILL,
      width: CARD_WIDTH,
      height: CARD_HEIGHT
    });
    expect(face.getByTestId("face-image").props.resizeMode).toBe("cover");
    await face.unmount();

    // Any width ("Customize"): its height the shape of a bank card, as the face's.
    await render(<CardFaceView card={designed()} label="Everyday" width={240} testID="face" />);
    expect(laidOut(screen.getByTestId("face-image").props.style)).toMatchObject({
      ...FILL,
      width: 240,
      height: Math.round(240 / CARD_ASPECT)
    });
    expect(screen.getByTestId("face")).toHaveStyle({
      width: 240,
      height: Math.round(240 / CARD_ASPECT)
    });
  });

  it("shows in miniature, whole, at the miniature's size", async () => {
    const HIDDEN = { includeHiddenElements: true };
    const mini = await render(<CardMini card={designed()} />);
    const image = mini.getByTestId("card-mini-image", HIDDEN);
    expect(image.props.source).toBe(DESIGN_IMAGES.alps);
    expect(laidOut(image.props.style)).toMatchObject({ ...FILL, width: 30, height: 19 });
    expect(mini.getByTestId("card-mini", HIDDEN)).toHaveStyle({ width: 30, height: 19 });
    await mini.unmount();

    await render(<CardMini card={designed(UID)} />);
    expect(screen.getByTestId("card-mini", HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId("card-mini-image", HIDDEN)).toBeNull();
  });
});

describe("a v2 card's printed number", () => {
  it("shows under the face, out of its layout, where the name starts", async () => {
    await render(<CardUnderFace number={ISSUER.number} width={150} />);
    expect(screen.getByTestId("card-printed-number")).toHaveTextContent("4821-0937-5530-1186");
    // The face's padding (18 px at 300 px) scaled to its width: the name's left, as far from the
    // right edge.
    expect(screen.getByTestId("card-under-face")).toHaveStyle({
      position: "absolute",
      top: "100%",
      left: 9,
      right: 9
    });
    // Out of the layout, in the 14 px its parents keep: never grown by the system's font size.
    expect(screen.getByTestId("card-printed-number").props.maxFontSizeMultiplier).toBe(1);
    expect(screen.queryByTestId("card-face-status")).toBeNull();
  });

  it("shows nothing without a number nor a status", async () => {
    await render(<CardUnderFace number={null} status={null} />);
    expect(screen.queryByTestId("card-under-face")).toBeNull();
  });
});

describe("a card's status under its face", () => {
  it("shows under its right, the number whole at its left, the status cut if it must", async () => {
    await render(<CardUnderFace number={ISSUER.number} status="Paused" />);
    expect(screen.getByTestId("card-under-face")).toHaveStyle({
      flexDirection: "row",
      left: 18,
      right: 18
    });
    expect(screen.getByTestId("card-printed-number")).toHaveStyle({ flexShrink: 0 });
    const status = screen.getByTestId("card-face-status");
    expect(status).toHaveTextContent("Paused");
    expect(status).toHaveStyle({ flexShrink: 1, marginLeft: "auto", color: colors.warning.fg });
    expect(status.props.numberOfLines).toBe(1);
    expect(status.props.maxFontSizeMultiplier).toBe(1);
  });

  it("shows at the right without a number", async () => {
    await render(<CardUnderFace number={null} status="Paused" />);
    expect(screen.queryByTestId("card-printed-number")).toBeNull();
    expect(screen.getByTestId("card-face-status")).toHaveStyle({ marginLeft: "auto" });
  });
});
