import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, radius, sans, stroke, useTheme } from "@/theme";

import type { Layout } from "../registry";
import {
  MiniList,
  MiniRow,
  MiniTitle,
  SceneFrame,
  SceneImage,
  Tap,
  useSceneClock,
  type SceneProps
} from "./Scene";

/*
 * The receipt of a sale: "Print the receipt" under the amount paid, the paper coming out of the
 * printer, then all of it, then "Automatic printing" of "Settings". The same on a computer and a
 * phone, smaller there.
 */
export function ReceiptScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const desktop = layout === "desktop";
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.paid}>
        <View style={[styles.disc, desktop ? styles.discLarge : styles.discSmall]}>
          <Icon name="check" size={desktop ? 15 : 11} color={colors.state.settled.fg} />
        </View>
        <Text style={[styles.amount, desktop ? styles.amountLarge : styles.amountSmall]}>
          {t("featurePreviews.scenes.amount")}
        </Text>
        <View style={[styles.button, { height: desktop ? 22 : 18 }]}>
          <Icon name="print" size={desktop ? 8 : 7} color={colors.text.primary} />
          <Text numberOfLines={1} style={[styles.buttonLabel, { fontSize: desktop ? 9 : 7 }]}>
            {t("receipts.print")}
          </Text>
          <Tap clock={clock} index={0} style={styles.tapButton} />
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={1} style={styles.printing}>
        <Printer layout={layout} out={false} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.printing}>
        <Printer layout={layout} out />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={desktop ? styles.settings : styles.settingsSmall}>
        <MiniTitle compact={!desktop}>{t("settings.groups.printing")}</MiniTitle>
        <MiniList style={!desktop && styles.listSmall}>
          <MiniRow
            icon="print"
            title={t(
              desktop ? "receipts.settings.builtIn" : "featurePreviews.scenes.receiptBuiltIn"
            )}
            chevron={false}
            compact={!desktop}
          >
            {desktop ? (
              <View style={styles.ready}>
                <Text style={styles.readyLabel}>{t("receipts.settings.ready")}</Text>
              </View>
            ) : null}
          </MiniRow>
          <MiniRow
            icon={desktop ? "wand-magic-sparkles" : undefined}
            title={t(desktop ? "receipts.settings.auto" : "featurePreviews.scenes.receiptAuto")}
            chevron={false}
            compact={!desktop}
            last
          >
            <View style={styles.track}>
              <View style={styles.knob} />
              <Tap clock={clock} index={3} style={styles.tapSwitch} />
            </View>
          </MiniRow>
        </MiniList>
      </SceneImage>
    </SceneFrame>
  );
}

/** The printer and its paper, all of it `out` or its first lines; white paper in both themes. */
function Printer({ layout, out }: { layout: Layout; out: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const desktop = layout === "desktop";
  const line = (
    <View style={styles.line}>
      <View style={[styles.bar, styles.article]} />
      <View style={[styles.bar, styles.price]} />
    </View>
  );
  return (
    <>
      <View style={[styles.printer, desktop ? styles.printerWide : styles.printerNarrow]}>
        <View style={styles.light} />
      </View>
      <View
        style={[
          styles.paper,
          desktop ? styles.paperWide : styles.paperNarrow,
          !out && { height: desktop ? 38 : 26 }
        ]}
      >
        <Text numberOfLines={1} style={[styles.name, { fontSize: desktop ? 8 : 6 }]}>
          {t("featurePreviews.scenes.business")}
        </Text>
        {out ? (
          <>
            <View style={styles.rule} />
            {line}
            {line}
            <View style={styles.rule} />
            <Text numberOfLines={1} style={desktop ? styles.totalLarge : styles.totalSmall}>
              {t("featurePreviews.scenes.amount")}
            </Text>
            <View style={styles.rule} />
            <Text numberOfLines={1} style={[styles.thanks, { fontSize: desktop ? 8 : 6 }]}>
              {t("receipts.ticket.thanks")}
            </Text>
          </>
        ) : (
          line
        )}
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  paid: { alignItems: "center", justifyContent: "center", gap: 6, padding: 4 },
  disc: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill,
    backgroundColor: colors.state.settled.bg
  },
  discLarge: { width: 38, height: 38 },
  discSmall: { width: 26, height: 26 },
  amount: { ...sans(700), color: colors.text.primary },
  amountLarge: { fontSize: 19, lineHeight: 22 },
  amountSmall: { fontSize: 13, lineHeight: 16 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: "100%",
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    borderWidth: stroke.hairline,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface
  },
  buttonLabel: { ...sans(700), flexShrink: 1, color: colors.text.primary },
  tapButton: { right: 12, top: 0 },
  printing: { alignItems: "center", gap: 0, paddingTop: 12 },
  // As the poster's (PosterScene.tsx).
  printer: {
    zIndex: 1,
    justifyContent: "center",
    alignItems: "flex-end",
    backgroundColor: colors.sidebar.bg
  },
  printerWide: { width: 114, height: 20, paddingRight: 8, borderRadius: 7 },
  printerNarrow: { width: 72, height: 12, paddingRight: 8, borderRadius: 5 },
  light: { width: 4, height: 4, borderRadius: 2, backgroundColor: palette.orange },
  paper: {
    alignItems: "center",
    overflow: "hidden",
    backgroundColor: palette.white,
    boxShadow: shadow.card
  },
  paperWide: { width: 84, gap: 3, paddingHorizontal: 8, paddingTop: 5, paddingBottom: 7 },
  paperNarrow: { width: 54, gap: 2.5, paddingHorizontal: 5, paddingTop: 4, paddingBottom: 5 },
  name: { ...sans(700), color: palette.ink },
  rule: {
    alignSelf: "stretch",
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderTopColor: palette.stone
  },
  line: { alignSelf: "stretch", flexDirection: "row", justifyContent: "space-between" },
  bar: { height: 3, borderRadius: 2, backgroundColor: palette.stone, opacity: 0.5 },
  article: { width: "58%" },
  price: { width: "20%" },
  totalLarge: { ...sans(700), fontSize: 12, lineHeight: 14, color: palette.ink },
  totalSmall: { ...sans(700), fontSize: 8, lineHeight: 10, color: palette.ink },
  thanks: { ...sans(500), color: palette.ink },
  settings: { justifyContent: "center", paddingHorizontal: 23 },
  settingsSmall: { justifyContent: "center", gap: 5, padding: 5 },
  // On the phone panel's white ground.
  listSmall: { backgroundColor: colors.background.app },
  ready: {
    height: 14,
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.state.settled.bg
  },
  readyLabel: { ...sans(700), fontSize: 6.5, color: colors.state.settled.fg },
  track: {
    width: 22,
    height: 13,
    alignItems: "flex-end",
    justifyContent: "center",
    paddingHorizontal: 2,
    borderRadius: radius.pill,
    backgroundColor: palette.orange
  },
  knob: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: palette.white },
  tapSwitch: { right: -5, top: -4.5 }
}));
