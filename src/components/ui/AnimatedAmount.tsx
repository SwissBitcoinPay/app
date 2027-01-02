import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
  type Ref
} from "react";
import {
  Platform,
  Pressable,
  StyleSheet,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewInstance,
  type ViewStyle
} from "react-native";
import Animated, {
  clamp,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type AnimatedStyle
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { control, motion, useTheme } from "@/theme";

import { Icon } from "./Icon";
import { Text } from "./Text";
import { useLineBox } from "./text-line-box";

/**
 * An animated text, which Text cannot be: its style takes useLineBox itself, the line box Text
 * gives a line shorter than its font's (eslint.config.js).
 */
// eslint-disable-next-line no-restricted-syntax
const AnimatedText = Animated.Text;

/** Between the figure and the currency's symbol, as in AmountBlock's figure row. */
export const FIGURE_GAP = 8;
/** How far a glyph rises into place, or sinks out, in ems of the figure. */
const RISE = 0.2;
/**
 * A glyph is drawn in a box this much wider than its advance (in ems), overhanging it by half of it
 * on each side: a text box narrower than its glyph could wrap or be cut.
 */
const PAD = 0.5;

// Everything decelerates. Movement (slides, rises, the figure's width and scale) is dropped with
// Reduce Motion: withTiming's default follows the system setting, and the rise is 0. Fades are kept.
const EASING = Easing.out(Easing.cubic);
const SLIDE = { duration: motion.amountSlide, easing: EASING };
const ENTER = { duration: motion.amountEnter, easing: EASING };
const FADE = { reduceMotion: ReduceMotion.Never };

/** A decimal digit of any numbering system (Arabic-Indic digits included), where supported. */
const DIGIT = (() => {
  try {
    return new RegExp("^\\p{Nd}$", "u");
  } catch {
    return /^[0-9]$/;
  }
})();

/**
 * The currency's symbol as a button ("Currency of the till", the point of sale): its symbol and a
 * chevron, a touch target of 44 px at least.
 */
export type CurrencyButton = {
  /** What screen readers name it: "Change currency: CHF". */
  label: string;
  onPress: () => void;
  testID?: string;
};

/** The chevron after a symbol's button (CurrencyButton). */
export const CHEVRON_SIZE = 10;

/** -1: up, 1: down, 0: in place. */
type Lift = -1 | 0 | 1;

type Glyph = {
  /** "d<id>": a digit, which keeps its id as it slides; "s<n>": the separator with n digits on its right. */
  key: string;
  char: string;
  /** Where its right edge goes, from the figure's right edge (points). */
  right: number;
  /** When it appeared: where it started (points), its lift, and whether it was there at once. */
  from: number;
  enter: Lift;
  shown: boolean;
  /** Before it comes in (ms): its neighbour moves away first. 0 when it comes back. */
  delay: number;
  /** Null while it is part of the amount; then how it goes. */
  leave: { lift: Lift; duration: number; token: number } | null;
};

type Figure = {
  minor: number;
  amount: string;
  widths: Readonly<Record<string, number>>;
  /** Ids of the digits shown, left to right (the waiting zeros of 0,0x included). */
  sequence: number[];
  nextId: number;
  nextToken: number;
  /** Shown and going, in render order. */
  glyphs: Glyph[];
  /** The figure's width once settled. */
  width: number;
};

/**
 * The figure after a change. A key appends one digit (two with "00") and a delete removes the last
 * one, which the digits typed tell (`minor`); every digit then keeps its identity and slides one
 * place (two). What the key brings in rises into place once its neighbour moved away, from the
 * right to the left, one glyph a little after the other; under 1,00, the leading zero slides out at
 * the left. A deleted digit sinks out, a zero coming back slides in from the left, and the decimals
 * of a bare "0" fold into it. Any other change (a new sale) replaces the figure. Separators stay in
 * their places; a digit slides over one.
 */
export function nextFigure(
  previous: Figure | null,
  minor: number,
  amount: string,
  widths: Readonly<Record<string, number>>,
  fallbackWidth: number
): Figure {
  const chars = Array.from(amount);
  const count = chars.filter((char) => DIGIT.test(char)).length;
  const before = previous === null || previous.minor === 0 ? "" : String(previous.minor);
  const after = minor === 0 ? "" : String(minor);
  let mode: "init" | "same" | "type" | "delete" | "replace" = "replace";
  if (previous === null) mode = "init";
  else if (after === before) mode = "same";
  else if (
    after.length > before.length &&
    after.length - before.length <= 2 &&
    after.startsWith(before)
  )
    mode = "type";
  else if (before.length - after.length === 1 && before.startsWith(after)) mode = "delete";
  const direction = previous === null || minor >= previous.minor ? 1 : -1;

  let nextId = previous?.nextId ?? 0;
  let sequence = previous ? [...previous.sequence] : [];
  const dropped = new Set<number>(); // waiting zeros pushed out at the left
  const added = new Set<number>(); // waiting zeros coming back at the left
  let deleted: number | undefined;
  if (mode === "type") {
    for (let i = before.length; i < after.length; i++) sequence.push(nextId++);
    while (sequence.length > count) dropped.add(sequence.shift()!);
    // From a bare 0: the decimals' zeros come between it and the new digit (0 → 0,01).
    while (sequence.length < count) {
      sequence.splice(sequence.length - (after.length - before.length), 0, nextId++);
    }
  } else if (mode === "delete") {
    deleted = sequence.pop();
    while (sequence.length < count) {
      added.add(nextId);
      sequence.unshift(nextId++);
    }
    // Back to a bare 0: the decimals' zeros go, the units' 0 stays (0,01 → 0).
    while (sequence.length > count) sequence.splice(sequence.length - after.length - 1, 1);
  }
  if (mode === "init" || mode === "replace" || sequence.length !== count) {
    sequence = Array.from({ length: count }, () => nextId++);
  }

  // Places from the right.
  const places = new Map<string, { char: string; right: number }>();
  let right = 0;
  let digit = 0;
  for (let i = chars.length - 1; i >= 0; i--) {
    const char = chars[i];
    let key: string;
    if (DIGIT.test(char)) {
      key = `d${sequence[count - 1 - digit]}`;
      digit++;
    } else {
      key = `s${digit}`;
    }
    places.set(key, { char, right });
    right += widths[char] ?? fallbackWidth;
  }

  const old = new Map((previous?.glyphs ?? []).map((glyph) => [glyph.key, glyph]));
  // How far the digits move: what goes out or comes in at the left moves as much.
  let shift: number | null = null;
  for (const id of sequence) {
    const glyph = old.get(`d${id}`);
    if (glyph && glyph.leave === null) {
      shift = places.get(`d${id}`)!.right - glyph.right;
      break;
    }
  }
  // No digit stays (a currency without decimals: 0 → 5, 5 → 0): the zero moves by the width of
  // what replaces it, out at the left or back from the left, instead of fading under it.
  if (shift === null && mode === "type") {
    const first = sequence[sequence.length - (after.length - before.length)];
    const place = places.get(`d${first}`)!;
    shift = place.right + (widths[place.char] ?? fallbackWidth);
  } else if (shift === null && mode === "delete" && deleted !== undefined) {
    const glyph = old.get(`d${deleted}`);
    if (glyph) shift = -(glyph.right + (widths[glyph.char] ?? fallbackWidth));
  }
  shift ??= 0;

  let token = previous?.nextToken ?? 0;
  const glyphs: Glyph[] = [];
  for (const glyph of previous?.glyphs ?? []) {
    const place = places.get(glyph.key);
    if (place) {
      // Stays, or comes back from where it is (without waiting).
      glyphs.push({
        ...glyph,
        char: place.char,
        right: place.right,
        delay: glyph.leave === null ? glyph.delay : 0,
        leave: null
      });
      continue;
    }
    if (glyph.leave !== null) {
      glyphs.push(glyph);
      continue;
    }
    const id = glyph.key.startsWith("d") ? Number(glyph.key.slice(1)) : null;
    let lift: Lift = 0;
    let duration: number = motion.amountOut;
    let to = glyph.right;
    if (mode === "delete") {
      // The deleted digit sinks, with the decimals of a bare 0: gone before a digit slides over.
      lift = 1;
      duration = motion.amountDeleted;
    } else if (id !== null && dropped.has(id)) {
      to = glyph.right + shift; // out at the left
    } else if (mode === "replace") {
      lift = direction === 1 ? -1 : 1;
    }
    glyphs.push({ ...glyph, right: to, leave: { lift, duration, token: token++ } });
  }
  let order = 0; // of what a key brings in, from the right
  for (const [key, place] of places) {
    if (old.has(key)) continue;
    const id = key.startsWith("d") ? Number(key.slice(1)) : null;
    let enter: Lift = 0;
    let from = place.right;
    let delay = 0;
    if (mode === "type") {
      enter = 1;
      delay = motion.amountEnterDelay + motion.amountStagger * order++;
    } else if (id !== null && added.has(id)) {
      from = place.right - shift; // in from the left
    } else if (mode === "replace") {
      enter = direction === 1 ? 1 : -1;
    }
    glyphs.push({
      key,
      char: place.char,
      right: place.right,
      from,
      enter,
      shown: mode === "init",
      delay,
      leave: null
    });
  }
  return { minor, amount, widths, sequence, nextId, nextToken: token, glyphs, width: right };
}

/** What an amount measured of itself once laid out, for another one drawn just alike. */
export type AmountMeasures = {
  /** Of each glyph. */
  widths: Readonly<Record<string, number>>;
  row: number;
  currency: number;
  /** The row's, made smaller to fit its space. */
  scale: number;
};

type AnimatedAmountProps = {
  /** Formatted figure: "24,50", or "0" while nothing is typed. */
  amount: string;
  /** The same amount in minor units: tells what a key did. */
  minor: number;
  /** The currency's symbol (currencyPattern): "€", "CHF", "sats". */
  symbol: string;
  /** The symbol before the figure ("$24.50"), else after it ("24,50 €"). */
  symbolFirst?: boolean;
  /** The row's accessible name: the amount with its currency (withCurrency). */
  label: string;
  /** The symbol as a button, with a chevron (CurrencyButton); a plain text without it. */
  currencyButton?: CurrencyButton;
  fontSize: number;
  figureStyle: StyleProp<TextStyle>;
  currencyStyle: StyleProp<TextStyle>;
  /**
   * Every character the figure can show (formatFiat of 1234567890: the ten digits and both
   * separators): measured before they are needed.
   */
  glyphs?: string;
  align?: "center" | "left";
  /** Those of the same amount shown elsewhere: laid out as it from the first frame. */
  measured?: AmountMeasures;
  onMeasured?: (measures: AmountMeasures) => void;
  /** The figure, without its symbol. */
  figureRef?: Ref<ViewInstance>;
  /** The symbol, without its button's chevron. */
  symbolRef?: Ref<ViewInstance>;
  /** What moves the symbol, and its button's chevron, apart from the figure. */
  symbolMoves?: SymbolMoves;
};

export type SymbolMoves = {
  symbol: AnimatedStyle<ViewStyle>;
  chevron: AnimatedStyle<ViewStyle>;
};

/**
 * AmountBlock's figure and currency symbol for an amount typed in place (the keypad), as on a cash
 * register: each key slides the digits one place to the left and the new one rises into place on
 * the right (nextFigure). The comma stays where it is, a digit passes over it. The figure widens
 * or narrows smoothly, so that it recentres.
 *
 * Glyph widths are measured from hidden texts in the figure's style; until they are (and in Jest,
 * which has no layout), the figure is a plain text. The glyphs are placed from the measured widths:
 * an invisible "0" in the flow gives the figure its baseline. The row is scaled down, as a whole,
 * when it is wider than its space: the web has no adjustsFontSizeToFit. Screen readers get the
 * whole amount: the row's label, and a hidden text on the web. The symbol is on the side the
 * locale writes it: the glyphs are placed from the figure's right edge either way, and the figure's
 * width (FigureView) moves a symbol before it as it widens.
 */
export function AnimatedAmount({
  amount,
  minor,
  symbol,
  symbolFirst = false,
  label,
  currencyButton,
  fontSize,
  figureStyle,
  currencyStyle,
  glyphs: sample = "",
  align = "center",
  measured: given,
  onMeasured,
  figureRef,
  symbolRef,
  symbolMoves
}: AnimatedAmountProps) {
  const reduceMotion = useReducedMotion();
  const rise = reduceMotion ? 0 : RISE * fontSize;
  const chars = Array.from(amount);

  const [widths, setWidths] = useState<Readonly<Record<string, number>>>(given?.widths ?? {});
  const measured = chars.every((char) => widths[char] !== undefined);
  // From the first measured render on. A glyph not measured yet takes an approximate width, put
  // right once it is measured; a glyph measured that the figure does not show changes nothing.
  const [figure, setFigure] = useState<Figure | null>(null);
  if (
    figure === null
      ? measured
      : figure.minor !== minor ||
        figure.amount !== amount ||
        chars.some((char) => figure.widths[char] !== widths[char])
  ) {
    // An updater: a glyph gone (onGone) while this render was pending is not brought back.
    setFigure((current) => nextFigure(current, minor, amount, widths, fontSize * 0.6));
  }
  const gone = useCallback(
    (key: string, token: number) =>
      setFigure(
        (current) =>
          current && {
            ...current,
            glyphs: current.glyphs.filter(
              (glyph) => glyph.key !== key || glyph.leave?.token !== token
            )
          }
      ),
    []
  );

  const [rowWidth, setRowWidth] = useState(given?.row ?? 0);
  const [currencyWidth, setCurrencyWidth] = useState(given?.currency ?? 0);
  const natural = (figure?.width ?? 0) + FIGURE_GAP + currencyWidth;
  const known = figure !== null && rowWidth > 0 && currencyWidth > 0;
  const scale = useSharedValue(given?.scale ?? 1);
  const tell = useEffectEvent((to: number) =>
    onMeasured?.({ widths, row: rowWidth, currency: currencyWidth, scale: to })
  );
  // Placed at once the first time (a figure mounted too wide does not shrink in), then animated.
  const placed = useRef(false);
  useEffect(() => {
    if (!known) return;
    const target = Math.min(1, rowWidth / natural);
    scale.set(placed.current ? withTiming(target, SLIDE) : target);
    placed.current = true;
    tell(target);
  }, [known, rowWidth, natural, scale]);
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  const pad = PAD * fontSize;
  const unit = currencyButton ? (
    <SymbolButton
      key="symbol"
      symbol={symbol}
      textStyle={currencyStyle}
      button={currencyButton}
      symbolRef={symbolRef}
      moves={symbolMoves}
      onLayout={(event) => keepSize(event, setCurrencyWidth)}
    />
  ) : (
    <Text
      key="symbol"
      style={currencyStyle}
      onLayout={(event) => keepSize(event, setCurrencyWidth)}
    >
      {symbol}
    </Text>
  );
  // A button in the row: on iOS and Android, an accessible row hides what it holds from screen
  // readers, so the row itself acts as the button for them (its action, its hint). The web keeps
  // the button inside, a button of its own (a role on the row would nest two buttons).
  const native = Platform.OS !== "web";
  const rowButton =
    currencyButton && native
      ? {
          accessibilityRole: "button" as const,
          accessibilityHint: currencyButton.label,
          accessibilityActions: [{ name: "activate", label: currencyButton.label }],
          onAccessibilityAction: () => currencyButton.onPress()
        }
      : {};
  const shown = figure ? (
    <Fragment key="figure">
      {/* Before the glyphs: screen readers on the web read the figure as a whole, in its place.
          Across the whole row, invisible: touches go through it, to a symbol's button first. */}
      <Text
        numberOfLines={1}
        pointerEvents="none"
        style={[figureStyle, styles.hidden, styles.spoken]}
      >
        {amount}
      </Text>
      <FigureView ref={figureRef} width={figure.width}>
        <Text aria-hidden selectable={false} singleLine style={[figureStyle, styles.strut]}>
          0
        </Text>
        {figure.glyphs.map((glyph) => (
          <GlyphView
            key={glyph.key}
            glyph={glyph}
            boxWidth={(widths[glyph.char] ?? fontSize * 0.6) + pad}
            overhang={pad / 2}
            textStyle={figureStyle}
            rise={rise}
            onGone={gone}
          />
        ))}
      </FigureView>
    </Fragment>
  ) : (
    <Text key="figure" ref={figureRef} adjustsFontSizeToFit numberOfLines={1} style={figureStyle}>
      {amount}
    </Text>
  );
  return (
    <Animated.View
      style={[styles.row, align === "left" ? styles.left : styles.center, rowStyle]}
      onLayout={(event) => keepSize(event, setRowWidth)}
      accessible
      accessibilityLabel={label}
      {...rowButton}
    >
      {symbolFirst ? [unit, shown] : [shown, unit]}
      {/* Kept for every glyph seen: a web font that loads late measures them again. */}
      {Array.from(new Set([...Object.keys(widths), ...Array.from(sample), ...chars]), (char) => (
        <Text
          key={char}
          aria-hidden
          selectable={false}
          singleLine
          pointerEvents="none"
          style={[figureStyle, styles.hidden]}
          onLayout={(event) =>
            keepSize(event, (width) =>
              setWidths((known) => (known[char] === width ? known : { ...known, [char]: width }))
            )
          }
        >
          {char}
        </Text>
      ))}
    </Animated.View>
  );
}

/**
 * The symbol and a chevron, pressable: 44 px high and wide at least (react-native-web ignores
 * `hitSlop`), its text on the row's baseline.
 */
function SymbolButton({
  symbol,
  textStyle,
  button,
  symbolRef,
  moves,
  onLayout
}: {
  symbol: string;
  textStyle: StyleProp<TextStyle>;
  button: CurrencyButton;
  symbolRef?: Ref<ViewInstance>;
  moves?: SymbolMoves;
  onLayout: (event: LayoutChangeEvent) => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={button.label}
      onPress={button.onPress}
      onLayout={onLayout}
      style={({ pressed }) => [styles.symbolButton, pressed && styles.pressed]}
      testID={button.testID}
    >
      <Animated.View ref={symbolRef} style={moves?.symbol}>
        <Text style={textStyle}>{symbol}</Text>
      </Animated.View>
      {/* Small and quiet, as a row's chevron: the symbol stays what is read. */}
      <Animated.View style={moves?.chevron}>
        <Icon name="chevron-down" size={CHEVRON_SIZE} color={colors.text.tertiary} />
      </Animated.View>
    </Pressable>
  );
}

/**
 * A measured width, unless it is 0: on the web, the keypad under the invoice is `display: none`,
 * which reports every size as 0. Taken as is, the glyphs would pile up at the right, then slide
 * apart when the keypad shows again.
 */
function keepSize(event: LayoutChangeEvent, set: (width: number) => void) {
  const width = event.nativeEvent.layout.width;
  if (width > 0) set(width);
}

/** The figure: its width follows the glyphs, so that the row recentres smoothly. */
function FigureView({
  ref,
  width,
  children
}: {
  ref?: Ref<ViewInstance>;
  width: number;
  children: ReactNode;
}) {
  const animated = useSharedValue(width);
  useEffect(() => {
    animated.set(withTiming(width, SLIDE));
  }, [width, animated]);
  const style = useAnimatedStyle(() => ({ width: animated.get() }));
  return (
    <Animated.View ref={ref} style={[styles.figure, style]}>
      {children}
    </Animated.View>
  );
}

type GlyphViewProps = {
  glyph: Glyph;
  boxWidth: number;
  overhang: number;
  textStyle: StyleProp<TextStyle>;
  /** Of a glyph coming in or going out (points); 0 with Reduce Motion. */
  rise: number;
  onGone: (key: string, token: number) => void;
};

function GlyphView({ glyph, boxWidth, overhang, textStyle, rise, onGone }: GlyphViewProps) {
  const { key, right, delay, leave } = glyph;
  // Its first frame already has these values: a new glyph starts where it comes from, transparent.
  const offset = useSharedValue(glyph.from);
  const lift = useSharedValue<number>(glyph.shown ? 0 : glyph.enter);
  const opacity = useSharedValue(glyph.shown ? 1 : 0);

  useEffect(() => {
    offset.set(withTiming(right, SLIDE));
  }, [right, offset]);

  const leaveLift = leave?.lift ?? 0;
  const leaveDuration = leave?.duration ?? 0;
  const leaveToken = leave?.token ?? null;
  useEffect(() => {
    // From wherever it is: a glyph brought back on its way out turns back smoothly.
    if (leaveToken === null) {
      const config = delay ? ENTER : SLIDE;
      lift.set(withDelay(delay, withTiming(0, config)));
      opacity.set(withDelay(delay, withTiming(1, { ...config, ...FADE }), ReduceMotion.Never));
      return;
    }
    lift.set(withTiming(leaveLift, SLIDE));
    opacity.set(
      withTiming(0, { duration: leaveDuration, easing: EASING, ...FADE }, (finished) => {
        if (finished) scheduleOnRN(onGone, key, leaveToken);
      })
    );
  }, [leaveToken, leaveLift, leaveDuration, delay, key, onGone, lift, opacity]);

  // Clamped: on the web, the first frame of an animation can come out slightly below 0.
  const animatedStyle = useAnimatedStyle(
    () => ({
      opacity: clamp(opacity.get(), 0, 1),
      transform: [{ translateX: -offset.get() }, { translateY: lift.get() * rise }]
    }),
    [rise]
  );

  // An animated text, not Text: the line box Text gives a line shorter than its font's
  // (useLineBox) is set here, as on the strut the glyphs stand over.
  const box = useLineBox({ style: textStyle, singleLine: true }, false);

  return (
    <AnimatedText
      aria-hidden
      selectable={false}
      // Its box overhangs the figure (`overhang`), over a symbol's button before it.
      pointerEvents="none"
      style={[
        textStyle,
        box,
        styles.glyph,
        { width: boxWidth, marginRight: -overhang },
        animatedStyle
      ]}
    >
      {glyph.char}
    </AnimatedText>
  );
}

const styles = StyleSheet.create({
  // As wide as its space whatever the figure's width: the figure overflows it evenly, then the
  // scale brings it back in.
  row: { alignSelf: "stretch", flexDirection: "row", alignItems: "baseline", gap: FIGURE_GAP },
  center: { justifyContent: "center", transformOrigin: "center" },
  left: { justifyContent: "flex-start", transformOrigin: "left" },
  figure: { flexDirection: "row", flexShrink: 0 },
  // In the flow, invisible: the figure's baseline (the glyphs are placed freely over it).
  strut: { opacity: 0, flexShrink: 0 },
  glyph: { position: "absolute", top: 0, right: 0, flexShrink: 0, textAlign: "center" },
  // Invisible, out of the flow, over the row's start: never in the way of a touch (pointerEvents).
  hidden: { position: "absolute", top: 0, left: 0, opacity: 0 },
  symbolButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: control.min,
    minWidth: control.min,
    justifyContent: "center"
  },
  pressed: { opacity: 0.6 },
  spoken: { right: 0 }
});
