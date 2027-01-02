import type { ReactNode } from "react";
import { View, type ViewStyle } from "react-native";
import Animated, {
  useAnimatedStyle,
  type AnimatedStyle,
  type SharedValue
} from "react-native-reanimated";

import { Masked } from "@/components/ui/Discreet";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { usePosProfile } from "@/features/terminal/pos";
import { formatPercent } from "@/lib/locale/format";
import { makeStyles, radius, sans, space, type, useTheme } from "@/theme";

/** The size of a row's disc: an icon, an avatar, a logo. */
export const DISC = 32;

export type BreakdownRow = {
  id: string;
  /** DISC wide. */
  disc: ReactNode;
  name: string;
  amount: string;
  /** In percent of the total: as written, and as drawn (not rounded). */
  percent: number;
  share: number;
  /** What the row drew for the period shown before; 0 without one. */
  before: number;
};

/**
 * What a part of the sales makes of their total: a card of rows, each with its amount, and its
 * share as a bar that slides from the former period's to its own as `grown` goes from 0 to 1, and
 * stays there while the period leaves (`leaving`).
 */
export function SalesBreakdown({
  title,
  rows,
  grown,
  leaving,
  figures,
  testID
}: {
  title: string;
  rows: readonly BreakdownRow[];
  grown: SharedValue<number>;
  leaving: boolean;
  figures: AnimatedStyle<ViewStyle>;
  testID: string;
}) {
  const styles = useStyles();
  const { languageTag } = usePosProfile();
  return (
    <View style={styles.card} testID={testID}>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.title}>
        {title}
      </Text>
      {rows.map(({ id, disc, name, amount, percent, share, before }) => (
        <View key={id} style={styles.row} testID={`${testID}-${id}`}>
          {disc}
          <View style={styles.text}>
            <View style={styles.line}>
              <Text numberOfLines={1} style={styles.name}>
                {name}
              </Text>
              <Animated.View style={[styles.amountBox, figures]}>
                <Masked>
                  <Text singleLine style={styles.amount}>
                    {amount}
                  </Text>
                </Masked>
              </Animated.View>
            </View>
            <View style={styles.line}>
              <View style={styles.track}>
                <Share share={share} before={before} grown={grown} leaving={leaving} />
              </View>
              <Animated.View style={[styles.percentBox, figures]}>
                <Text singleLine style={styles.percent}>
                  {percent === 0
                    ? `< ${formatPercent(1, languageTag)}`
                    : formatPercent(percent, languageTag)}
                </Text>
              </Animated.View>
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

function Share({
  share,
  before,
  grown,
  leaving
}: {
  share: number;
  before: number;
  grown: SharedValue<number>;
  leaving: boolean;
}) {
  const styles = useStyles();
  const from = leaving || share === 0 ? 1 : before / share;
  const sliding = useAnimatedStyle(
    () => ({ transform: [{ scaleX: from + (1 - from) * grown.get() }] }),
    [from, grown]
  );
  return <Animated.View style={[styles.share, { width: `${share}%` }, sliding]} />;
}

/** A row's icon, in a sand disc. */
export function IconDisc({ icon }: { icon: IconName }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.disc}>
      <Icon name={icon} size={13} color={colors.text.primary} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  card: {
    // As tall as the others beside it, on a computer.
    flexGrow: 1,
    paddingBottom: space[3],
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card
  },
  title: {
    ...sans(700),
    paddingTop: 14,
    paddingHorizontal: space[6],
    paddingBottom: space[2],
    fontSize: type.body,
    color: colors.text.primary
  },
  row: {
    minHeight: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    paddingVertical: space[3],
    paddingHorizontal: space[6]
  },
  disc: {
    width: DISC,
    height: DISC,
    borderRadius: DISC / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  },
  text: { flex: 1, minWidth: 0, gap: 3 },
  line: { flexDirection: "row", alignItems: "center", gap: space[5] },
  name: {
    ...sans(600),
    flex: 1,
    minWidth: 0,
    fontSize: type.body,
    lineHeight: 20,
    color: colors.text.primary
  },
  amountBox: { flexShrink: 0 },
  amount: {
    ...sans(600),
    fontSize: type.body,
    lineHeight: 20,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: radius.pill,
    overflow: "hidden",
    backgroundColor: colors.background.subtle
  },
  share: {
    height: "100%",
    // A share under 1 % still shows.
    minWidth: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.background.accent,
    transformOrigin: "left"
  },
  percentBox: { minWidth: 34, alignItems: "flex-end" },
  percent: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 17,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  }
}));
