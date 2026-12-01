import { act, render, screen } from "@testing-library/react-native";
import { Dimensions, StyleSheet, type TextStyle } from "react-native";

import { ScreenTitle } from "@/components/ui/Heading";
import { Text } from "@/components/ui/Text";

import { expectWrappingLineBox } from "../../jest/line-box";

// The module the web and Android build (Jest resolves the iOS one, text-line-box.ios.ts).
const { useLineBox: otherPlatforms } = jest.requireActual<
  typeof import("@/components/ui/text-line-box")
>("../components/ui/text-line-box.ts");

/** A title: 26 px in a line of 1.15, under a margin of 12. */
const TITLE: TextStyle = {
  fontFamily: "PlusJakartaSans-ExtraBold",
  fontSize: 26,
  lineHeight: 29.9,
  marginTop: 12
};
// The font's line (1.5 em) is 39 px: 4.55 more above and below.
const D = (39 - 29.9) / 2;

function styleOf(text: string): TextStyle {
  return StyleSheet.flatten(screen.getByText(text).props.style) as TextStyle;
}

async function setFontScale(fontScale: number) {
  const window = { ...Dimensions.get("window"), fontScale };
  await act(async () => {
    Dimensions.set({ window, screen: window });
  });
}

describe("Text on iOS", () => {
  // React Native's Jest setup reports a text size of 2.
  const initial = Dimensions.get("window").fontScale;
  beforeEach(async () => {
    await setFontScale(1);
  });
  afterEach(async () => {
    await setFontScale(initial);
  });

  it("draws a tight line whole: its view reaches above and below its box, the caller's margins kept", async () => {
    await render(<Text style={TITLE}>Écran</Text>);
    const style = styleOf("Écran");
    expect(style.lineHeight).toBe(29.9);
    expect(style.marginTop).toBeCloseTo(12 - D, 10);
    expect(style.marginBottom).toBeCloseTo(-D, 10);
    expect(style.paddingTop).toBeCloseTo(2 * D, 10);
  });

  it("keeps a text on one line in its font's line, without padding (baseline rows)", async () => {
    await render(
      <>
        <Text style={TITLE} numberOfLines={1}>
          One
        </Text>
        <Text style={TITLE} singleLine>
          Two
        </Text>
      </>
    );
    for (const text of ["One", "Two"]) {
      const style = styleOf(text);
      expect(style.lineHeight).toBe(39);
      expect(style.paddingTop).toBeUndefined();
      expect(style.marginTop).toBeCloseTo(12 - D, 10);
    }
    // `singleLine` is this component's: the native text does not get it.
    expect(screen.getByText("Two").props.singleLine).toBeUndefined();
  });

  it("leaves a span of a paragraph to its paragraph", async () => {
    await render(
      <Text style={TITLE}>
        Écran <Text style={{ ...TITLE, marginTop: 0 }}>principal</Text>
      </Text>
    );
    expect(styleOf("principal")).toEqual({ ...TITLE, marginTop: 0 });
  });

  it("leaves a line as tall as the font's alone", async () => {
    await render(<Text style={{ ...TITLE, lineHeight: 39 }}>Écran</Text>);
    expect(styleOf("Écran")).toEqual({ ...TITLE, lineHeight: 39 });
  });

  it("follows the system's text size, capped as React Native caps it", async () => {
    await setFontScale(1.5);
    await render(
      <>
        <Text style={TITLE}>Scaled</Text>
        <Text style={TITLE} maxFontSizeMultiplier={1.2}>
          Capped
        </Text>
        <Text style={TITLE} allowFontScaling={false}>
          Fixed
        </Text>
      </>
    );
    expect(styleOf("Scaled").paddingTop).toBeCloseTo(2 * D * 1.5, 10);
    expect(styleOf("Capped").paddingTop).toBeCloseTo(2 * D * 1.2, 10);
    expect(styleOf("Fixed").paddingTop).toBeCloseTo(2 * D, 10);
  });

  it("follows a change of the system's text size", async () => {
    await render(<Text style={TITLE}>Écran</Text>);
    await setFontScale(2);
    expect(styleOf("Écran").marginBottom).toBeCloseTo(-D * 2, 10);
  });
});

describe("touches on a text that reaches beyond its box on iOS", () => {
  function Opaque() {
    return null;
  }

  it("go through a text nothing in which is pressed, to the view under it", async () => {
    await render(
      <>
        <Text style={TITLE}>Plain</Text>
        <Text style={TITLE} onPress={() => undefined}>
          Pressed
        </Text>
        <Text style={TITLE}>
          Read <Text onPress={() => undefined}>the terms</Text>
        </Text>
        <Text style={TITLE}>
          With <Opaque />
        </Text>
        <Text style={TITLE} selectable>
          Selectable
        </Text>
        <Text style={TITLE} pointerEvents="auto">
          Asked
        </Text>
        <Text style={{ ...TITLE, lineHeight: 39 }}>Roomy</Text>
      </>
    );
    expect(screen.getByText("Plain").props.pointerEvents).toBe("none");
    // A text pressed, a span pressed, a component that may hold one, a selection: kept.
    expect(screen.getByText("Pressed").props.pointerEvents).toBeUndefined();
    expect(screen.getByText(/^Read/).props.pointerEvents).toBeUndefined();
    expect(screen.getByText(/^With/).props.pointerEvents).toBeUndefined();
    expect(screen.getByText("Selectable").props.pointerEvents).toBeUndefined();
    expect(screen.getByText("Asked").props.pointerEvents).toBe("auto");
    // Within its box: as it was.
    expect(screen.getByText("Roomy").props.pointerEvents).toBeUndefined();
  });
});

describe("a screen's title on iOS", () => {
  it("draws its first line whole, an accented capital included, wrapping or not", async () => {
    await render(<ScreenTitle>{"École <accent>Lakeside</accent>, à Lausanne"}</ScreenTitle>);
    expectWrappingLineBox(screen.getByText(/^École/));
  });
});

describe("Text on the web and Android", () => {
  it("keeps its style as it is: they centre a tight line themselves", async () => {
    expect(otherPlatforms({ style: TITLE }, false)).toBeUndefined();
  });
});
