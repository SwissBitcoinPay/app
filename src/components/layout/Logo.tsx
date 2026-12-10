import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { palette, useTheme, type ColorScheme } from "@/theme";

import { LOGO_HEIGHT, LOGO_PATHS, LOGO_WIDTH } from "./logo-paths";

type LogoTone = "dark" | "light";

/** The tone the logo takes without one given: the theme's, `light` in the dark theme. */
function themeTone(scheme: ColorScheme): LogoTone {
  return scheme === "dark" ? "light" : "dark";
}

/** The colour of the logo's "sattle" in `tone`: white over ink (`light`), the ink otherwise. */
function wordmarkColor(tone: LogoTone): string {
  return tone === "light" ? palette.white : palette.ink;
}

/**
 * The colour of the logo's "sattle" as `Logo` draws it without a `tone` in `scheme`: a text set
 * beside the logo in it reads as one with the logo.
 */
export function logoWordmarkColor(scheme: ColorScheme): string {
  return wordmarkColor(themeTone(scheme));
}

/**
 * The horizontal brand logo, a vector: sharp at any density, no image file to load on the web.
 * `light`, over ink (the desktop side bar): "sattle" in white, ".me" keeps
 * its orange, as the brand kit's dark icon draws its "s." (white on ink). Without a `tone`, the
 * theme's: `light` in the dark theme.
 */
export function Logo({ width, tone: toneProp }: { width: number; tone?: LogoTone }) {
  const { scheme } = useTheme();
  const tone = toneProp ?? themeTone(scheme);
  const height = (width * LOGO_HEIGHT) / LOGO_WIDTH;
  return (
    <View
      accessible
      accessibilityLabel="sattle.me"
      accessibilityRole="image"
      style={{ width, height }}
    >
      <Svg width={width} height={height} viewBox={`0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}`}>
        {LOGO_PATHS.map(({ fill, d }, index) => (
          <Path key={index} fill={fill === palette.ink ? wordmarkColor(tone) : fill} d={d} />
        ))}
      </Svg>
    </View>
  );
}
