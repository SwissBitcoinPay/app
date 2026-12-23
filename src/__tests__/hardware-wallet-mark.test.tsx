import { render } from "@testing-library/react-native";

import { HardwareWalletMark } from "@/components/ui/HardwareWalletMark";
import { CONTACT_BRANDS } from "@/config/contacts";
import { palette } from "@/theme";

import { drawn, svgColour } from "../../jest/svg";

describe("a hardware wallet's mark", () => {
  it.each(CONTACT_BRANDS)("draws %s in the colour asked, without any id", async (brand) => {
    const screen = await render(
      <HardwareWalletMark brand={brand} size={24} color={palette.orange} />
    );
    const paths = drawn("RNSVGPath", screen.container);
    expect(paths.length).toBeGreaterThan(0);
    for (const path of paths) {
      expect(svgColour(path.props.fill)).toEqual({ rgb: palette.orange.toUpperCase(), alpha: 1 });
    }
    // On the web, every SVG of the page shares one namespace of ids.
    expect(screen.container.queryAll((node) => node.props.id !== undefined)).toEqual([]);
  });
});
