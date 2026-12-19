import Svg, { Path } from "react-native-svg";

/** Spark's mark (spark.money/logo/Mark.svg), in one colour: a Spark address's sign. */
const MARK =
  "M39.7159 24.6777L40.8727 0H26.4219L27.5787 24.678L4.46555 15.9518L0 29.6953L23.8282 36.2212L8.38717 55.506L20.0781 64L33.6483 43.3542L47.2179 63.9992L58.9089 55.5052L43.4679 36.2206L67.2937 29.6954L62.8281 15.9518L39.7159 24.6777ZM33.6472 33.031L33.647 33.0304H33.6466L33.6462 33.0317L33.6472 33.031Z";

/** `size`: its height, as a glyph's (Icon); its width keeps the mark's ratio. */
export function SparkMark({ size, color }: { size: number; color: string }) {
  return (
    <Svg
      width={(size * 68) / 64}
      height={size}
      viewBox="0 0 68 64"
      accessible={false}
      importantForAccessibility="no"
    >
      <Path d={MARK} fill={color} fillRule="evenodd" />
    </Svg>
  );
}
