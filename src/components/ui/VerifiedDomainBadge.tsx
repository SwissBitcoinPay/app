import { Pressable, View } from "react-native";

import { control, makeStyles, radius, sans, tracked, type, useTheme } from "@/theme";

import { Icon } from "./Icon";
import { Text } from "./Text";
import { useHover } from "./useHover";

/** The pill's height; as a button, its touch target reaches the 44 px floor around it. */
const HEIGHT = 36;
/** The (i)'s box, at the pill's end. */
const INFO_BOX = 30;

/**
 * A domain the device verified (src/lib/domain-proof/): a green pill, its tick, the domain, and
 * the (i) when `onInfo` tells what that proves (the whole pill is then its button). What it is
 * ("Verified domain") is not written: it is read aloud as one sentence with the domain (`label`:
 * "Verified domain: example.ch"), and heads the sheet the (i) opens. The domain is shown as it is
 * (its `xn--` form for an IDN, never one that looks like another), on one line ending in "…"
 * when too long; the tick and the (i) never shrink. Both themes: the theme's success colours.
 */
export function VerifiedDomainBadge({
  domain,
  label,
  onInfo,
  infoHint,
  compact = false,
  testID
}: {
  domain: string;
  label: string;
  /** Opens what a verified domain is; none: no (i), not a button (the point of sale's). */
  onInfo?: () => void;
  /** What a tap does, for screen readers ("What is a verified domain?"). */
  infoHint?: string;
  /** Lower, not a button (a small phone's charge screen). */
  compact?: boolean;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { hovered, hoverProps } = useHover();
  const content = (
    <>
      <Icon name="circle-check" size={15} color={colors.success.solid} />
      <Text style={styles.domain} numberOfLines={1} ellipsizeMode="tail">
        {domain}
      </Text>
    </>
  );
  if (!onInfo) {
    return (
      <View
        style={[styles.pill, styles.plain, compact && styles.compact]}
        accessible
        accessibilityLabel={label}
        testID={testID}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={infoHint}
      onPress={onInfo}
      {...hoverProps}
      style={styles.target}
      testID={testID}
    >
      {({ pressed }) => (
        <View style={[styles.pill, styles.withInfo, (hovered || pressed) && styles.active]}>
          {content}
          <View style={styles.info}>
            <Icon name="circle-info" size={15} color={colors.success.fg} />
          </View>
        </View>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // 44 px tall around its 36: the touch floor, on the web too (which ignores `hitSlop`), without
  // spacing out what is around it.
  target: {
    height: control.min,
    marginVertical: -(control.min - HEIGHT) / 2,
    maxWidth: "100%",
    minWidth: 0,
    flexShrink: 1,
    justifyContent: "center"
  },
  pill: {
    height: HEIGHT,
    maxWidth: "100%",
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingLeft: 13,
    borderRadius: radius.pill,
    backgroundColor: colors.success.bg
  },
  plain: { paddingRight: 14 },
  compact: { height: 30 },
  withInfo: { paddingRight: 4 },
  active: { opacity: 0.8 },
  domain: {
    ...sans(600),
    flexShrink: 1,
    minWidth: 0,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.success.fg
  },
  info: {
    width: INFO_BOX,
    height: INFO_BOX,
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center"
  }
}));
