import {
  Children,
  createContext,
  Fragment,
  isValidElement,
  useContext,
  type ComponentProps,
  type ReactNode
} from "react";
// The only Text of the app's code: every text goes through this one (eslint.config.js).
// eslint-disable-next-line no-restricted-imports
import { Text as NativeText } from "react-native";

import { useLineBox } from "./text-line-box";

export type TextProps = ComponentProps<typeof NativeText> & {
  /**
   * The text stays on one line, without `numberOfLines={1}` (which also truncates it): its
   * baseline is then the one a baseline row aligns on iOS. A text that wraps after all keeps its
   * font's whole line between its lines there.
   */
  singleLine?: boolean;
};

/** Inside a text: a span of its paragraph. */
const InText = createContext(false);

/**
 * React Native's Text, drawn on iOS as on the web and Android when its line is shorter than its
 * font's: whole and centred on its line, where iOS would cut off the top of tall glyphs (lineBox,
 * src/theme/line-box.ts). Every text of the app is this one (eslint.config.js).
 *
 * Its view then reaches beyond its box, over its neighbours: a text nothing in which is pressed
 * lets touches through (`pointerEvents="none"`) to the view under it, as it does outside that reach.
 */
export function Text({ singleLine, ...props }: TextProps) {
  const nested = useContext(InText);
  const box = useLineBox({ ...props, singleLine }, nested);
  const passThrough = box !== undefined && props.pointerEvents === undefined && !pressable(props);
  const text = (
    <NativeText
      {...props}
      style={box ? [props.style, box] : props.style}
      pointerEvents={passThrough ? "none" : props.pointerEvents}
    />
  );
  return nested ? text : <InText value>{text}</InText>;
}

/**
 * Whether a text, or a span in it, takes touches. A child that is no text (a component of its
 * own) may hold a pressable span: counted as one.
 */
function pressable(props: TextProps): boolean {
  if (
    props.onPress ||
    props.onLongPress ||
    props.onPressIn ||
    props.onPressOut ||
    props.selectable ||
    props.onStartShouldSetResponder ||
    props.onMoveShouldSetResponder
  ) {
    return true;
  }
  return pressableChild(props.children);
}

function pressableChild(children: ReactNode): boolean {
  let found = false;
  Children.forEach(children, (child) => {
    if (found || !isValidElement(child)) return;
    const childProps = child.props as TextProps;
    if (child.type === Fragment) found = pressableChild(childProps.children);
    else if (child.type === Text) found = pressable(childProps);
    else found = true;
  });
  return found;
}
