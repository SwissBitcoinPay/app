import { useTranslation } from "react-i18next";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Icon } from "@/components/ui/Icon";
import { qrRuns } from "@/components/ui/qr-modules";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, radius, sans, stroke, useTheme } from "@/theme";

import {
  MiniPill,
  MiniTitle,
  SceneFrame,
  SceneImage,
  Tap,
  useSceneClock,
  type SceneProps
} from "./Scene";

/** What the drawn codes hold: no address. */
const SAMPLE = "sattle.me";

/*
 * The poster of "Receive": "Poster to print" under the code, its phrase then "Print", the sheet out
 * of the printer, then on the counter, a customer's phone scanning it. The same on a computer and a
 * phone, whose images leave out what does not fit.
 */
export function PosterScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const desktop = layout === "desktop";
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.centred}>
        {desktop ? <MiniTitle>{t("wallet.receive.title")}</MiniTitle> : null}
        <View style={styles.plate}>
          <MiniCode size={desktop ? 60 : 46} />
        </View>
        <View style={styles.secondary}>
          <Icon name="print" size={7} color={colors.text.primary} />
          <Text numberOfLines={1} style={styles.secondaryLabel}>
            {t(desktop ? "wallet.poster.open" : "wallet.poster.title")}
          </Text>
          <Tap clock={clock} index={0} style={styles.tap} />
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={1} style={desktop ? styles.beside : styles.under}>
        <MiniPoster unit={desktop ? 0.92 : 0.44} />
        <View style={desktop && styles.settings}>
          {desktop ? (
            <>
              <MiniTitle>{t("wallet.poster.title")}</MiniTitle>
              <View style={styles.tabs}>
                <View style={[styles.tab, styles.tabShown]}>
                  <Text numberOfLines={1} style={[styles.choice, styles.choiceOn]}>
                    {t("wallet.poster.phrase")}
                  </Text>
                </View>
                <View style={styles.tab}>
                  <Text numberOfLines={1} style={styles.choice}>
                    {t("wallet.poster.format")}
                  </Text>
                </View>
              </View>
            </>
          ) : null}
          <View style={styles.chips}>
            <View style={[styles.chip, styles.chipOn]}>
              <Icon name="check" size={5} color={colors.text.accent} />
              <Text numberOfLines={1} style={[styles.choice, styles.choiceOn]}>
                {t("wallet.poster.phrases.tip")}
              </Text>
            </View>
            {(desktop ? (["donation", "custom"] as const) : (["donation"] as const)).map(
              (phrase) => (
                <View key={phrase} style={styles.chip}>
                  <Text numberOfLines={1} style={styles.choice}>
                    {t(`wallet.poster.phrases.${phrase}`)}
                  </Text>
                </View>
              )
            )}
          </View>
        </View>
        <View style={desktop ? styles.print : styles.printUnder}>
          <MiniPill icon="print" label={t("wallet.poster.print")} wide />
          <Tap clock={clock} index={1} size={18} style={styles.tapPrint} />
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.printing}>
        <View style={[styles.printer, desktop ? styles.printerWide : styles.printerNarrow]}>
          <View style={styles.light} />
        </View>
        <View style={styles.out}>
          <MiniPoster unit={desktop ? 0.84 : 0.54} />
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.counter}>
        <View style={[styles.standing, { gap: desktop ? 20 : 8 }]}>
          <MiniPoster unit={desktop ? 0.74 : 0.42} />
          <View style={[styles.phone, desktop ? styles.phoneLarge : styles.phoneSmall]}>
            <View style={[styles.viewfinder, desktop ? styles.viewLarge : styles.viewSmall]}>
              <Icon name="bolt" size={desktop ? 13 : 9} color={palette.orange} />
            </View>
          </View>
        </View>
        <View style={[styles.ground, { height: desktop ? 18 : 12 }]} />
      </SceneImage>
    </SceneFrame>
  );
}

/** A drawn code. */
function MiniCode({ size }: { size: number }) {
  const { count, path } = qrRuns(SAMPLE);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${count} ${count}`}>
      <Path d={path} fill={palette.ink} />
    </Svg>
  );
}

/** The poster, 100 × 141 of `unit`: a logo, the invitation, the code and two lines; white paper. */
function MiniPoster({ unit }: { unit: number }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const line = { height: 3.4 * unit, borderRadius: 2 * unit };
  return (
    <View
      style={[
        styles.poster,
        { width: 100 * unit, height: 141 * unit, paddingVertical: 7 * unit, gap: 4 * unit }
      ]}
    >
      <View
        style={[styles.logo, { width: 15 * unit, height: 15 * unit, borderRadius: 7.5 * unit }]}
      />
      <Text
        numberOfLines={2}
        style={[
          styles.invitation,
          { maxWidth: 76 * unit, fontSize: 10 * unit, lineHeight: 11 * unit }
        ]}
      >
        {t("featurePreviews.scenes.posterPhrase")}
      </Text>
      <MiniCode size={52 * unit} />
      <View style={[styles.address, line, { width: 54 * unit }]} />
      <View style={[styles.how, line, { width: 38 * unit }]} />
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  centred: { alignItems: "center", justifyContent: "center", gap: 8, padding: 8 },
  plate: {
    padding: 5,
    borderRadius: 8,
    backgroundColor: palette.white,
    boxShadow: `0 0 0 1px ${colors.border.faint}`
  },
  secondary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 18,
    maxWidth: "100%",
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    borderWidth: stroke.hairline,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface
  },
  secondaryLabel: { ...sans(700), flexShrink: 1, fontSize: 7, color: colors.text.primary },
  tap: { left: "50%", marginLeft: -2, top: -3 },
  beside: { flexDirection: "row", gap: 12 },
  under: { alignItems: "center", gap: 5, padding: 6 },
  settings: { flex: 1, minWidth: 0, gap: 7, paddingVertical: 2 },
  tabs: {
    flexDirection: "row",
    padding: 1.5,
    borderRadius: radius.pill,
    backgroundColor: colors.background.subtle
  },
  tab: {
    flex: 1,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.pill
  },
  tabShown: { backgroundColor: colors.background.surface },
  chips: { flexDirection: "row", gap: 2 },
  // A longer language's last chip goes past the image's edge rather than cut its words.
  chip: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    height: 14,
    paddingHorizontal: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: colors.background.subtle
  },
  chipOn: { borderColor: palette.orange, backgroundColor: colors.background.surface },
  choice: { ...sans(600), flexShrink: 1, fontSize: 6, color: colors.text.secondary },
  choiceOn: { color: colors.text.primary },
  print: { position: "absolute", left: 116, right: 12, bottom: 14 },
  printUnder: { alignSelf: "stretch", marginHorizontal: 2 },
  tapPrint: { left: "50%", marginLeft: -9, top: -1.5 },
  printing: { alignItems: "center", justifyContent: "center", gap: 0, padding: 8 },
  printer: {
    zIndex: 1,
    justifyContent: "center",
    alignItems: "flex-end",
    paddingRight: 7,
    borderRadius: 7,
    backgroundColor: colors.sidebar.bg,
    boxShadow: `0 0 0 1px ${colors.border.subtle}`
  },
  printerWide: { width: 114, height: 20 },
  printerNarrow: { width: 84, height: 12 },
  light: { width: 4, height: 4, borderRadius: 2, backgroundColor: palette.orange },
  out: { marginTop: -6 },
  counter: { justifyContent: "flex-end", gap: 0, padding: 0 },
  standing: { flexDirection: "row", alignItems: "flex-end", justifyContent: "center" },
  ground: {
    borderTopWidth: stroke.hairline,
    borderTopColor: colors.border.subtle,
    backgroundColor: colors.background.subtle
  },
  phone: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.illustration.phone,
    transform: [{ translateY: -12 }, { rotate: "-8deg" }]
  },
  phoneLarge: { width: 46, height: 84, borderRadius: 7 },
  phoneSmall: { width: 28, height: 52, borderRadius: 5 },
  viewfinder: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: palette.white,
    borderRadius: 5
  },
  viewLarge: { width: 29, height: 29 },
  viewSmall: { width: 18, height: 18 },
  poster: {
    flexShrink: 0,
    alignItems: "center",
    borderRadius: 2,
    backgroundColor: palette.white,
    boxShadow: `0 0 0 1px ${colors.border.faint}, ${shadow.card}`
  },
  logo: { backgroundColor: colors.cardFace.lagoon },
  invitation: { ...sans(700), textAlign: "center", color: palette.ink },
  address: { backgroundColor: palette.stone },
  how: { backgroundColor: palette.stoneLight, opacity: 0.5 }
}));
