import { fitLogo, shownLogo } from "@/components/ui/BusinessLogo";
import type { ImageViewState } from "@/features/media/images";

const main = { uri: "data:image/png;base64,bWFpbg==", width: 720, height: 180 };
const dark = { uri: "data:image/png;base64,ZGFyaw==", width: 720, height: 180 };
const found = (image: typeof main): ImageViewState => ({ status: "found", image });
const LOADING: ImageViewState = { status: "loading" };
const MISSING: ImageViewState = { status: "missing" };

describe("the business's logo shown to its customers", () => {
  it("is the logo itself in the light theme, never its light version", () => {
    expect(shownLogo("light", found(main), found(dark))).toEqual({ image: main, plate: false });
    expect(shownLogo("light", found(main), null)).toEqual({ image: main, plate: false });
    expect(shownLogo("light", LOADING, found(dark))).toBeNull();
    expect(shownLogo("light", MISSING, null)).toBeNull();
    expect(shownLogo("light", null, null)).toBeNull();
  });

  it("is its light version in the dark theme, else the logo on its light plate", () => {
    expect(shownLogo("dark", found(main), found(dark))).toEqual({ image: dark, plate: false });
    expect(shownLogo("dark", found(main), null)).toEqual({ image: main, plate: true });
    // A light version announced is waited for: never the logo first, then the other.
    expect(shownLogo("dark", found(main), LOADING)).toBeNull();
    // Not found, or no answer: the logo on its plate.
    expect(shownLogo("dark", found(main), MISSING)).toEqual({ image: main, plate: true });
    // Without the logo itself, nothing on a plate.
    expect(shownLogo("dark", MISSING, MISSING)).toBeNull();
    expect(shownLogo("dark", LOADING, null)).toBeNull();
  });

  it("is drawn whole, at its proportions, within its box", () => {
    // Wide: as wide as the box. Square or tall: as high as it.
    expect(fitLogo(main, 180, 48)).toEqual({ width: 180, height: 45 });
    expect(fitLogo({ width: 400, height: 400 }, 180, 48)).toEqual({ width: 48, height: 48 });
    expect(fitLogo({ width: 120, height: 360 }, 180, 48)).toEqual({ width: 16, height: 48 });
    // Its size not known (not a PNG's header): the box, the image drawn in it as `contain`.
    expect(fitLogo({ width: null, height: null }, 180, 48)).toEqual({ width: 180, height: 48 });
  });
});
