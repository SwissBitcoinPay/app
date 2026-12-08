import { useState } from "react";
import { Image, View, type StyleProp, type ViewStyle } from "react-native";

import { useImageView, type ImageViewState, type LoadedImage } from "@/features/media/images";
import type { ImageView } from "@/lib/media/image";
import type { RelayChannel } from "@/lib/nostr/relay";
import { palette, radius, useTheme } from "@/theme";

import { Arrival } from "./Arrival";

/** The light plate a logo without a version for the dark theme is drawn on there: its padding. */
export const LOGO_PLATE_PADDING = { vertical: 8, horizontal: 12 } as const;

/**
 * The size an image of `width` × `height` pixels is drawn at, whole, in a box of `maxWidth` ×
 * `maxHeight` (as `contain`); the box itself when its size is not known.
 */
export function fitLogo(
  image: Pick<LoadedImage, "width" | "height">,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  if (!image.width || !image.height) return { width: maxWidth, height: maxHeight };
  const scale = Math.min(maxWidth / image.width, maxHeight / image.height);
  return { width: image.width * scale, height: image.height * scale };
}

/** What a logo shows, in the theme of the screen: an image, on the light plate or not. */
export type ShownLogo = { image: LoadedImage; plate: boolean } | null;

/**
 * Which image shows in `scheme`: in the light theme, the logo; in the dark theme, its light
 * version as it is, else the logo on the light plate. A light version announced is waited for
 * (nothing meanwhile: no logo shown, then replaced); the logo on its plate only once the light
 * version is known missing (not found, or no answer).
 */
export function shownLogo(
  scheme: "light" | "dark",
  main: ImageViewState | null,
  onDark: ImageViewState | null
): ShownLogo {
  const mainImage = main?.status === "found" ? main.image : null;
  if (scheme === "light") return mainImage ? { image: mainImage, plate: false } : null;
  if (onDark?.status === "found") return { image: onDark.image, plate: false };
  if (onDark?.status === "loading") return null;
  return mainImage ? { image: mainImage, plate: true } : null;
}

/**
 * The business's full logo as its customers see it (the point of sale's code, the payment links'
 * page): whole, at its proportions, within `width` × `height` (its box, which keeps its height
 * while the logo is read, or when it cannot be: nothing moves), read from its view
 * (src/lib/media/image.ts) on `relays` over `channel`. The image follows the theme of the screen
 * that shows it (shownLogo), never the merchant's; a light plate, as the code's, keeps a logo
 * without a version for the dark theme readable there. Without a logo, or none read: an empty box.
 * It fades in once read (Arrival: motion.loadingArrival, kept with Reduce Motion); one already in
 * memory shows at once. Its name for screen readers is the business's.
 */
export function BusinessLogo({
  logo,
  logoOnDark,
  relays,
  channel,
  name,
  width,
  height,
  align = "center",
  style,
  testID = "business-full-logo"
}: {
  logo: ImageView | null;
  logoOnDark: ImageView | null;
  /** Where the views are read: the link's relays on a payer's page; the device's otherwise. */
  relays?: readonly string[];
  channel: RelayChannel;
  name: string;
  width: number;
  height: number;
  align?: "center" | "left";
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { scheme } = useTheme();
  const main = useImageView(logo, { relays, channel });
  // The light version is read in the dark theme only: the light theme never shows it.
  const onDark = useImageView(scheme === "dark" && logo ? logoOnDark : null, { relays, channel });
  const shown = shownLogo(scheme, main, onDark);
  // What was in memory at the first frame shows at once; what is read afterwards fades in.
  const [atOnce] = useState(() => shown?.image.uri ?? null);
  const box: ViewStyle = {
    height,
    maxWidth: width,
    justifyContent: "center",
    alignItems: align === "left" ? "flex-start" : "center"
  };
  if (!shown) return <View style={[box, style]} testID={testID} />;
  const plate = shown.plate;
  const size = fitLogo(
    shown.image,
    width - (plate ? 2 * LOGO_PLATE_PADDING.horizontal : 0),
    height - (plate ? 2 * LOGO_PLATE_PADDING.vertical : 0)
  );
  const image = (
    <Image
      source={{ uri: shown.image.uri }}
      resizeMode="contain"
      accessible
      accessibilityRole="image"
      accessibilityLabel={name}
      style={size}
      testID={`${testID}-image`}
    />
  );
  return (
    <View style={[box, style]} testID={testID}>
      <Arrival
        // Another image (the theme changed, the light version missing) arrives as the first did.
        key={`${scheme}.${plate}`}
        fade={shown.image.uri !== atOnce}
      >
        {plate ? (
          <View
            style={{
              backgroundColor: palette.white,
              borderRadius: radius.sm,
              paddingVertical: LOGO_PLATE_PADDING.vertical,
              paddingHorizontal: LOGO_PLATE_PADDING.horizontal
            }}
            testID={`${testID}-plate`}
          >
            {image}
          </View>
        ) : (
          image
        )}
      </Arrival>
    </View>
  );
}
