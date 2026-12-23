import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { formatClock } from "@/components/ui/Countdown";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, mono, palette, qr, sans, type, useTheme } from "@/theme";

const STROKE = 4;
/** The background between the plate and the ring. */
const APART = 10;
/** Of the ring's outer edge: concentric with the plate's corners. */
const RADIUS = 36;
/** From the code to the ring's outer edge, on each side. */
export const RING_EDGE = qr.quietZone + APART + STROKE;
/** The time's own padding, and the ring's break beyond it. */
const TIME_PADDING = 13;
const BREAK = 6;
/** The time's width ("09:42" and its clock), until it is measured. */
const TIME_WIDTH = 94;

/**
 * The ring's path, `side` its outer edge, broken for `gap` in the middle of its top: from the right
 * of the break clockwise to its left. A break wider than the top's straight part starts in the
 * corners. Its length, for its dashes: react-native-svg draws no `pathLength`.
 */
export function ringPath(side: number, gap: number): { d: string; length: number } {
  const near = STROKE / 2;
  const far = side - near;
  const corner = side - RADIUS;
  const r = RADIUS - near;
  const start = side / 2 + gap / 2;
  // How far into the corners the break goes, as an angle of their arcs: 0 when it does not.
  const angle = Math.asin(Math.min(1, Math.max(0, start - corner) / r));
  const cornerX = corner + r * Math.sin(angle);
  const x = Math.min(start, cornerX);
  const y = RADIUS - r * Math.cos(angle);
  const at = (...values: number[]) => values.map((n) => Math.round(n * 100) / 100).join(" ");
  const arc = `A${r} ${r} 0 0 1 `;
  const d =
    `M${at(x, y)}H${at(cornerX)}${arc}${at(far, RADIUS)}V${corner}${arc}${at(corner, far)}` +
    `H${RADIUS}${arc}${at(near, corner)}V${RADIUS}${arc}${at(side - cornerX, y)}H${at(side - x)}`;
  const straight = 2 * (cornerX - x) + 3 * (corner - RADIUS);
  return { d, length: straight + r * 2 * (Math.PI - angle) };
}

/**
 * The dash that draws what is left of a path (`progress`, 1 to 0), at its end: what is gone grows
 * from its start. Null when nothing is left (its round caps would still draw a dot).
 */
export function ringLeft(
  length: number,
  progress: number
): { strokeDasharray: number[]; strokeDashoffset: number } | null {
  const left = length * Math.max(0, Math.min(1, progress));
  if (left === 0) return null;
  return { strokeDasharray: [left, length], strokeDashoffset: left - length };
}

/**
 * A payment code's plate (`children`, its code `size` wide) in a ring that empties with the time
 * left, clockwise from the right of the time, which is written on the ring's top, never over the
 * plate. `caption`: the label written before the time too, not only told to screen readers.
 * `hidden`: ring and time kept in place, unseen and out of screen readers' reach.
 */
export function CodeRing({
  size,
  label,
  caption = false,
  seconds,
  progress,
  hidden = false,
  children
}: {
  size: number;
  label: string;
  caption?: boolean;
  /** Seconds left. */
  seconds: number;
  /** Share of the time left, 0 to 1. */
  progress: number;
  hidden?: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [timeWidth, setTimeWidth] = useState(TIME_WIDTH);
  const side = size + RING_EDGE * 2;
  const { d, length } = ringPath(side, timeWidth + BREAK);
  const left = ringLeft(length, progress);
  const clock = formatClock(seconds);
  return (
    <View style={[styles.ring, { width: side, height: side }]}>
      <Svg
        width={side}
        height={side}
        style={[StyleSheet.absoluteFill, hidden && styles.hidden]}
        testID="code-ring"
      >
        <Path d={d} fill="none" stroke={colors.border.subtle} {...LINE} />
        {left ? <Path d={d} fill="none" stroke={palette.orange} {...LINE} {...left} /> : null}
      </Svg>
      {children}
      <View
        style={[styles.time, hidden && styles.hidden]}
        aria-hidden={hidden}
        accessible={!hidden}
        accessibilityRole="timer"
        accessibilityLabel={`${label} ${clock}`}
      >
        <View
          style={styles.timeRow}
          onLayout={(event) => {
            const { width } = event.nativeEvent.layout;
            if (width > 0) setTimeWidth(Math.ceil(width));
          }}
        >
          <Icon name="clock-regular" size={12} color={colors.text.secondary} />
          {caption ? (
            <Text style={styles.caption} numberOfLines={1}>
              {label}
            </Text>
          ) : null}
          <Text style={styles.clock}>{clock}</Text>
        </View>
      </View>
    </View>
  );
}

const LINE = { strokeWidth: STROKE, strokeLinecap: "round" } as const;
const TIME_HEIGHT = 24;

const useStyles = makeStyles(({ colors }) => ({
  ring: { alignItems: "center", justifyContent: "center" },
  hidden: { opacity: 0 },
  // Centred on the ring's line.
  time: {
    position: "absolute",
    top: (STROKE - TIME_HEIGHT) / 2,
    left: 0,
    right: 0,
    height: TIME_HEIGHT,
    alignItems: "center",
    pointerEvents: "none"
  },
  timeRow: {
    height: TIME_HEIGHT,
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: TIME_PADDING
  },
  caption: { ...sans(500), flexShrink: 1, fontSize: type.caption, color: colors.text.secondary },
  clock: { ...mono(700), fontSize: type.timer, lineHeight: TIME_HEIGHT, color: colors.text.primary }
}));
