import Svg, { Path } from "react-native-svg";

import type { ContactBrand } from "@/config/contacts";

/**
 * The hardware wallets' marks a contact may show, each one path in one colour on a 24 × 24 square,
 * simplified to stay readable in a 24 px disc. They belong to their owners: they only name the
 * wallet a contact stands for. Sources (the version, or the commit read) and licences: above each.
 */
const MARKS: Record<ContactBrand, string> = {
  // Redrawn with a thicker line after @web3icons/core 4.0.62 (MIT), wallets/mono/ledger.
  ledger:
    "M1.09 2.18H9.38V4.58H3.49V8.62H1.09ZM14.62 2.18H22.91V8.62H20.51V4.58H14.62ZM1.09 15.38H3.49V19.42H9.38V21.82H1.09ZM20.51 15.38H22.91V21.82H14.62V19.42H20.51ZM9.38 8.62H11.78V12.98H14.62V15.38H9.38Z",
  // @web3icons/core 4.0.62 (MIT), wallets/mono/bitbox.
  bitbox:
    "M2 17.76V12.54L6.46 10.72V2.58L10.89 0.75V14.11ZM22 17.81V12.59L17.54 10.77V2.63L13.11 0.81V14.16ZM12.01 15.94L3.14 19.61 12.01 23.25 20.9 19.59Z",
  // Simple Icons 16.41.0 (CC0-1.0) "Trezor".
  trezor:
    "M17.58 5.88C17.58 2.98 15.06 0.57 12 0.57 8.94 0.57 6.42 2.98 6.42 5.88V7.57H4.12V19.76L12 23.43 19.88 19.76V7.62H17.58ZM9.26 5.88C9.26 4.51 10.47 3.41 12 3.41 13.53 3.41 14.73 4.51 14.73 5.88V7.57H9.26ZM16.7 17.8L12 19.98 7.3 17.8V10.47H16.7Z",
  // Its greys in one colour (Apache-2.0):
  // github.com/sparrowwallet/sparrow/blob/26c6e1928413f6f8369c9325f20b468439757636/src/main/resources/image/walletmodel/jade-icon.svg.
  jade: "M11.35 16.2L7.79 12.66H0.84L11.35 23.13ZM12.65 23.18L23.15 12.66H16.22L12.65 16.23ZM12.65 0.83V7.76L16.25 11.35H23.19Z",
  // Not the brand's own mark, a name unreadable this small: "CC" in its frame (Apache-2.0):
  // github.com/sparrowwallet/sparrow/blob/26c6e1928413f6f8369c9325f20b468439757636/src/main/resources/image/walletmodel/coldcard-icon.svg.
  coldcard:
    "M2.6 3.2H21.4L23.6 5.4V18.6L21.4 20.8H2.6L0.4 18.6V5.4ZM3.6 5H20.4L21.8 6.4V17.6L20.4 19H3.6L2.2 17.6V6.4ZM4.6 7.4H11V9.8H7V14.2H11V16.6H4.6ZM13 7.4H19.4V9.8H15.4V14.2H19.4V16.6H13Z",
  // Not the brand's own mark, a name unreadable this small: "SS" in its pill (MIT):
  // github.com/SeedSigner/seedsigner/blob/cffdf248151ed1b7fc1984c5ee3aa198db756e3c/docs/img/logo.svg.
  seedsigner:
    "M8.2 3.6H15.8A8 8 0 0 1 23.8 11.6V12.4A8 8 0 0 1 15.8 20.4H8.2A8 8 0 0 1 0.2 12.4V11.6A8 8 0 0 1 8.2 3.6ZM11 6.9H7.4A3.1 3.1 0 0 0 7.4 13.1H7.9A0.9 0.9 0 0 1 7.9 14.9H4.3V17.1H7.9A3.1 3.1 0 0 0 7.9 10.9H7.4A0.9 0.9 0 0 1 7.4 9.1H11ZM19.7 6.9H16.1A3.1 3.1 0 0 0 16.1 13.1H16.6A0.9 0.9 0 0 1 16.6 14.9H13V17.1H16.6A3.1 3.1 0 0 0 16.6 10.9H16.1A0.9 0.9 0 0 1 16.1 9.1H19.7Z"
};

/** `size`: its width and height. */
export function HardwareWalletMark({
  brand,
  size,
  color
}: {
  brand: ContactBrand;
  size: number;
  color: string;
}) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      accessible={false}
      importantForAccessibility="no"
    >
      <Path d={MARKS[brand]} fill={color} fillRule="evenodd" />
    </Svg>
  );
}
