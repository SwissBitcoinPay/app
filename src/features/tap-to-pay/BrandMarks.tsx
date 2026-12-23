import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  LinearGradient,
  Path,
  Rect,
  Stop,
  Text as SvgText
} from "react-native-svg";

import type { CardBrand } from "@/config/tap-to-pay";
import { makeStyles } from "@/theme";

/*
 * The card brands shown with the bank card's button (cardBrandsOf): each on a tile of the same
 * size, drawn from the brands' own geometry and colours (Visa's wordmark from Simple Icons, CC0;
 * Mastercard's two circles; the CB tile's gradient), never a picture of them. France's rules want
 * every accepted brand clearly recognisable and of the same size.
 */

/** A tile's proportions (Visa's and Mastercard's acceptance marks are 34 by 22). */
const TILE = { width: 34, height: 22 };

const VISA_PATH =
  "M9.112 8.262L5.97 15.758H3.92L2.374 9.775c-.094-.368-.175-.503-.461-.658C1.447 8.864.677 8.627 0 8.479l.046-.217h3.3a.904.904 0 01.894.764l.817 4.338 2.018-5.102zm8.033 5.049c.008-1.979-2.736-2.088-2.717-2.972.006-.269.262-.555.822-.628a3.66 3.66 0 011.913.336l.34-1.59a5.207 5.207 0 00-1.814-.333c-1.917 0-3.266 1.02-3.278 2.479-.012 1.079.963 1.68 1.698 2.04.756.367 1.01.603 1.006.931-.005.504-.602.725-1.16.734-.975.015-1.54-.263-1.992-.473l-.351 1.642c.453.208 1.289.39 2.156.398 2.037 0 3.37-1.006 3.377-2.564m5.061 2.447H24l-1.565-7.496h-1.656a.883.883 0 00-.826.55l-2.909 6.946h2.036l.405-1.12h2.488zm-2.163-2.656l1.02-2.815.588 2.815zm-8.16-4.84l-1.603 7.496H8.34l1.605-7.496z";

function VisaMark({ width }: { width: number }) {
  const height = (width * TILE.height) / TILE.width;
  return (
    <Svg width={width} height={height} viewBox="0 0 34 22" accessibilityLabel="Visa">
      <Rect x={0.5} y={0.5} width={33} height={21} rx={3.5} fill="#FFFFFF" stroke="#D9DCE3" />
      {/* The wordmark, 24 units wide in its own box, centred. */}
      <Path d={VISA_PATH} fill="#1A1F71" transform="translate(5 -1) scale(1)" />
    </Svg>
  );
}

function MastercardMark({ width }: { width: number }) {
  const height = (width * TILE.height) / TILE.width;
  return (
    <Svg width={width} height={height} viewBox="0 0 34 22" accessibilityLabel="Mastercard">
      <Rect x={0.5} y={0.5} width={33} height={21} rx={3.5} fill="#FFFFFF" stroke="#D9DCE3" />
      <Circle cx={13.6} cy={11} r={6.6} fill="#EB001B" />
      <Circle cx={20.4} cy={11} r={6.6} fill="#F79E1B" />
      {/* Where the circles overlap. */}
      <Path d="M17 5.34a6.6 6.6 0 0 1 0 11.32a6.6 6.6 0 0 1 0-11.32z" fill="#FF5F00" />
    </Svg>
  );
}

function CbMark({ width }: { width: number }) {
  const height = (width * TILE.height) / TILE.width;
  return (
    <Svg width={width} height={height} viewBox="0 0 34 22" accessibilityLabel="CB">
      <Defs>
        <LinearGradient id="cb-tile" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#1C9AD6" />
          <Stop offset="0.55" stopColor="#1B4E9B" />
          <Stop offset="1" stopColor="#1F8A4C" />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={34} height={22} rx={4} fill="url(#cb-tile)" />
      <SvgText x={17} y={15.2} fill="#FFFFFF" fontSize={11.5} fontWeight="bold" textAnchor="middle">
        CB
      </SvgText>
    </Svg>
  );
}

const MARKS: Record<CardBrand, (props: { width: number }) => React.JSX.Element> = {
  cb: CbMark,
  visa: VisaMark,
  mastercard: MastercardMark
};

/**
 * The brands' marks in a row, each `width` wide (34 by default: Visa's and Mastercard's), `gap`
 * apart (negative: one over the edge of the other).
 */
export function BrandMarks({
  brands,
  width = TILE.width,
  gap = 4,
  testID
}: {
  brands: readonly CardBrand[];
  width?: number;
  gap?: number;
  testID?: string;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row} testID={testID}>
      {brands.map((brand, i) => {
        const Mark = MARKS[brand];
        return (
          <View
            key={brand}
            style={i > 0 && { marginLeft: gap }}
            testID={testID && `${testID}-${brand}`}
          >
            <Mark width={width} />
          </View>
        );
      })}
    </View>
  );
}

/**
 * The symbol Apple's guidelines give Tap to Pay on iPhone (SF Symbols' `wave.3.right.circle`),
 * drawn: a circle around three waves, in the label's colour. Never Apple's logo.
 */
export function TapToPayGlyph({ size = 17, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20" fill="none">
      <Circle cx={10} cy={10} r={8.6} stroke={color} strokeWidth={1.7} />
      <Path
        d="M7.3 8.3a2.6 2.6 0 0 1 0 3.4"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
      <Path d="M9.6 6.9a5 5 0 0 1 0 6.2" stroke={color} strokeWidth={1.6} strokeLinecap="round" />
      <Path
        d="M11.9 5.5a7.4 7.4 0 0 1 0 9"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </Svg>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: "row", alignItems: "center" }
}));
