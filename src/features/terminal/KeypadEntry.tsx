import { useIsFocused } from "expo-router";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject
} from "react";
import type { ViewInstance } from "react-native";
import { useAnimatedStyle } from "react-native-reanimated";

import { FIGURE_LINE, FIGURE_SIZES, SYMBOL_SIZES } from "@/components/ui/AmountBlock";
import { useEased } from "@/components/ui/useEased";
import {
  PageStage,
  usePageMoves,
  type AmountPath,
  type SymbolPath
} from "@/features/payment-link/page-moves";
import { motion } from "@/theme";

import { KeypadPad, KEYPAD_SATS_GAP, KEYPAD_TOP } from "./KeypadPad";
import { measureInWindow, type Box } from "./PaidArrival";
import { usePos, usePosEntry } from "./pos";
import { PosModeSwitch } from "./PosModeSwitch";
import { WAITING_ROWS, type WaitingDensity } from "./waiting-layout";

/*
 * "Charge" on a phone's keypad: the invoice's screen shows at once, without the stack's transition
 * (pos/_layout.tsx), and draws the keypad again under it (KeypadPad's `copy`), which gives way with
 * a payment page's moves (page-moves.tsx), 490 ms. The amount leads: it shrinks to the waiting
 * screen's place and size. The keypad's own screen, underneath, never changes: "Back" finds it as
 * it was. Nothing waits for the moves: the sale is created, and its code shows, meanwhile.
 */

/** Where the waiting screen's amount is, told by that screen (useEntryTarget). */
type Target = {
  figure: RefObject<ViewInstance | null>;
  /** The currency beside it. */
  symbol: RefObject<ViewInstance | null>;
  tellDensity: (density: WaitingDensity) => void;
};

const FRAME_MS = 16;

const TargetContext = createContext<Target | null>(null);

/**
 * For the waiting screen, its rows as close as `density`: the refs of its amount's figure and
 * symbol.
 */
export function useEntryTarget(density: WaitingDensity) {
  const target = use(TargetContext);
  const tell = target?.tellDensity;
  useLayoutEffect(() => tell?.(density), [tell, density]);
  return target;
}

/** From the keypad's amount to the waiting screen's: the whole, and its symbol in it. */
type Paths = { amount: AmountPath; symbol: SymbolPath };

/** Both laid out as designed: of the symbol, its size only. */
export function designedPaths(density: WaitingDensity) {
  const rows = WAITING_ROWS[density];
  const from = FIGURE_SIZES.display;
  const to = FIGURE_SIZES[rows.amount];
  const lift = KEYPAD_TOP - rows.top;
  const scale = to / from;
  return {
    amount: {
      lift,
      lineLift: lift + (from - to) * FIGURE_LINE + KEYPAD_SATS_GAP - rows.sats,
      scale,
      dx: 0
    },
    symbol: { dx: 0, dy: 0, scale: SYMBOL_SIZES[rows.amount] / SYMBOL_SIZES.display / scale }
  } satisfies Paths;
}

const middle = (box: Box) => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });

/**
 * As laid out, boxes measured in the window: the keypad's figure, in its `block`, goes to the
 * waiting screen's, and its symbol to that one's. The symbol's button is wider than it, its size is
 * not the figure's, and a long amount is made smaller (`fit`) to fit its space.
 */
export function measuredPaths(
  from: { block: Box; figure: Box; symbol: Box },
  to: { figure: Box; symbol: Box },
  fit = 1
) {
  // Not laid out (yet): no path.
  if ([from.figure, from.symbol, to.figure, to.symbol].some(({ width }) => width === 0)) {
    return null;
  }
  const scale = to.figure.width / from.figure.width;
  // Where a box of the block is once it shrank to the middle of its top.
  const top = { x: middle(from.block).x, y: from.block.y };
  const shrunk = (box: Box) => ({
    x: top.x + (middle(box).x - top.x) * scale,
    y: top.y + (middle(box).y - top.y) * scale
  });
  const dx = middle(to.figure).x - shrunk(from.figure).x;
  const lift = shrunk(from.figure).y - middle(to.figure).y;
  // The symbol moves in the block, whose scales make its own moves smaller.
  const own = scale * fit;
  return {
    amount: { scale, dx, lift },
    symbol: {
      dx: (middle(to.symbol).x - shrunk(from.symbol).x - dx) / own,
      dy: (middle(to.symbol).y - shrunk(from.symbol).y + lift) / own,
      scale: to.symbol.width / from.symbol.width / scale
    }
  };
}

/**
 * The keypad giving way to the waiting screen, when "Charge" just left one (PosEntry): once, as
 * the invoice's screen mounts. `waiting`: a phone's waiting screen shows; anything else, or another
 * screen over it, cuts the moves short.
 */
export function useKeypadEntry(waiting: boolean) {
  const { profile, views, setEntry } = usePos();
  const left = usePosEntry();
  const focused = useIsFocused();
  const [entry] = useState(waiting ? left : null);
  const [paths, setPaths] = useState<Paths | null>(null);
  const moves = usePageMoves(paths && "code", {
    over: entry === null || !waiting || !focused,
    crossfade: true
  });
  const { phase } = moves;
  const fit = entry?.measured?.scale;
  const { amount: amountPath, symbol: symbolPath } = paths ?? designedPaths("regular");
  const over = phase === "done";

  const block = useRef<ViewInstance>(null);
  const figure = useRef<ViewInstance>(null);
  const symbol = useRef<ViewInstance>(null);
  const waitingFigure = useRef<ViewInstance>(null);
  const waitingSymbol = useRef<ViewInstance>(null);
  const density = useRef<WaitingDensity>("regular");
  const target = useMemo<Target>(
    () => ({
      figure: waitingFigure,
      symbol: waitingSymbol,
      tellDensity: (shown) => {
        density.current = shown;
      }
    }),
    []
  );

  // The first frame is the keypad as it was, at rest. Measured at the next one, once the amounts
  // are laid out, the moves start. Without an answer by the one after, they start as designed: a
  // timer, which the web's measure (a timer too, sooner) is never behind, as it may be a frame.
  useEffect(() => {
    if (over) return;
    let late: ReturnType<typeof setTimeout>;
    const frame = requestAnimationFrame(() => {
      let started = false;
      const start = (measured: ReturnType<typeof measuredPaths>) => {
        if (started) return;
        started = true;
        clearTimeout(late);
        const { amount, symbol } = designedPaths(density.current);
        setPaths({
          amount: { ...amount, ...measured?.amount },
          symbol: measured?.symbol ?? symbol
        });
      };
      late = setTimeout(() => start(null), FRAME_MS);
      const views = [block, figure, symbol, waitingFigure, waitingSymbol];
      void Promise.all(views.map(({ current }) => measureInWindow(current))).then(
        ([at, fromFigure, fromSymbol, toFigure, toSymbol]) =>
          start(
            at && fromFigure && fromSymbol && toFigure && toSymbol
              ? measuredPaths(
                  { block: at, figure: fromFigure, symbol: fromSymbol },
                  { figure: toFigure, symbol: toSymbol },
                  fit
                )
              : null
          )
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
    };
  }, [over, fit]);

  // Gone once over, or as this screen leaves: the stack has its transition back.
  useEffect(() => {
    if (entry === null || over) return;
    return () => setEntry((current) => (current === entry ? null : current));
  }, [entry, over, setEntry]);

  // The header's, with Reduce Motion too.
  const leave = useEased(phase === "form" ? 1 : 0, { duration: motion.fast });
  const come = useEased(phase === "form" ? 0 : 1, {
    duration: motion.sheetPageIn,
    delay: motion.sheetPageInDelay
  });
  const leaving = useAnimatedStyle(() => ({ opacity: leave.get() }));
  const coming = useAnimatedStyle(() => ({ opacity: over ? 1 : come.get() }), [over]);

  return {
    /** For PosFrame's `arrival`. */
    header: {
      from: over ? null : views.length > 1 ? <PosModeSwitch /> : profile.businessName,
      leaving,
      coming
    },
    moves,
    target,
    /** The keypad, while it gives way. */
    keypad:
      entry && !over ? (
        <KeypadPad
          shown={entry.shown}
          copy={{
            height: entry.height,
            measured: entry.measured,
            path: amountPath,
            symbolPath,
            amountRef: block,
            figureRef: figure,
            symbolRef: symbol
          }}
        />
      ) : null
  };
}

/**
 * The content of a phone's charge screen, over the keypad that gives way to it. Always the same
 * tree: the waiting screen is not mounted again once the keypad is gone.
 */
export function EntryStage({
  entry: { moves, target, keypad },
  children
}: {
  entry: Pick<ReturnType<typeof useKeypadEntry>, "moves" | "target" | "keypad">;
  children: ReactNode;
}) {
  return (
    <TargetContext value={target}>
      <PageStage moves={moves} form={keypad} sale={children} fill />
    </TargetContext>
  );
}
