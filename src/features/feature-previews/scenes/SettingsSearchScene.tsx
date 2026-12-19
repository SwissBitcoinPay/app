import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans, useTheme } from "@/theme";

import {
  MiniField,
  MiniLines,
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
 * The search at the top of "Settings": the field empty, a word typed, the settings found, then the
 * one chosen. On a phone, the field, the word, and the setting found, chosen.
 */
export function SettingsSearchScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const term = t("featurePreviews.scenes.term");
  const styles = useStyles();
  if (layout === "mobile") {
    return (
      <SceneFrame layout={layout} style={style}>
        <SceneImage clock={clock} index={0}>
          <MiniField text="" />
        </SceneImage>
        <SceneImage clock={clock} index={1}>
          <MiniField text={term} focused />
        </SceneImage>
        <SceneImage clock={clock} index={2}>
          <MiniField text={term} focused />
          <Found />
        </SceneImage>
        <SceneImage clock={clock} index={3}>
          <MiniField text={term} />
          <View>
            <Found chosen />
            <Tap clock={clock} index={3} size={20} style={styles.foundTap} />
          </View>
        </SceneImage>
      </SceneFrame>
    );
  }
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0}>
        <Header text="" />
        <Tabs />
        <MiniLines widths={[86, 62, 74]} />
      </SceneImage>
      <SceneImage clock={clock} index={1}>
        <Header text={term.slice(0, Math.max(1, term.length - 1))} focused />
        <Tabs />
        <MiniLines widths={[86, 62, 74]} />
      </SceneImage>
      <SceneImage clock={clock} index={2}>
        <Header text={term} focused />
        <View style={styles.results}>
          <MiniList>
            <MiniRow
              icon="file-invoice"
              title={t("settings.groups.billing")}
              caption={t("settings.rubrics.billingSummary", {
                currency: "CHF",
                rate: t("featurePreviews.scenes.rate")
              })}
              active
            >
              <Tap clock={clock} index={2} size={18} style={styles.resultTap} />
            </MiniRow>
            <MiniRow
              icon="coins"
              title={t("settings.groups.charging")}
              caption={t("featurePreviews.scenes.chargingVat")}
              last
            />
          </MiniList>
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={3}>
        <Header text={term} />
        <MiniTitle>{t("settings.groups.billing")}</MiniTitle>
        <Text numberOfLines={1} style={styles.label}>
          {t("featurePreviews.scenes.vatRate")}
        </Text>
        <View style={styles.input}>
          <Text numberOfLines={1} style={styles.inputText}>
            {t("featurePreviews.scenes.rate")}
          </Text>
        </View>
      </SceneImage>
    </SceneFrame>
  );
}

function Header({ text, focused = false }: { text: string; focused?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <MiniTitle>{t("settings.title")}</MiniTitle>
      <MiniField
        text={text}
        placeholder={t("settings.search.placeholder")}
        focused={focused}
        style={styles.headerField}
      />
    </View>
  );
}

function Tabs() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const tabs = [
    { icon: "store", name: t("settings.groups.identity") },
    { icon: "map", name: t("settings.groups.address") },
    { icon: "file-invoice", name: t("settings.groups.billing") }
  ] as const;
  return (
    <View style={styles.tabs}>
      {tabs.map((tab) => (
        <View key={tab.icon} style={styles.tab}>
          <Icon name={tab.icon} size={7} color={colors.text.secondary} />
          <Text numberOfLines={1} style={styles.tabLabel}>
            {tab.name}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** The setting found: "Billing" and its VAT, `chosen` in an orange ring. */
function Found({ chosen = false }: { chosen?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={[styles.found, chosen && styles.foundChosen]}>
      <Text numberOfLines={1} style={styles.foundTitle}>
        {t("settings.groups.billing")}
      </Text>
      <View style={styles.foundRow}>
        <Text style={styles.mark}>{t("featurePreviews.scenes.term")}</Text>
        <Text numberOfLines={1} style={styles.foundRate}>
          {t("featurePreviews.scenes.rate")}
        </Text>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  header: { flexDirection: "row", alignItems: "center", gap: 8 },
  headerField: { flex: 1 },
  tabs: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.faint
  },
  tab: { flexDirection: "row", alignItems: "center", gap: 3, flexShrink: 1 },
  tabLabel: { ...sans(600), fontSize: 7, color: colors.text.secondary, flexShrink: 1 },
  results: { marginLeft: 48 },
  resultTap: { right: 6, top: 4 },
  label: { ...sans(500), fontSize: 7, color: colors.text.secondary },
  input: {
    alignSelf: "flex-start",
    minWidth: 90,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: palette.orange,
    backgroundColor: colors.background.surface
  },
  inputText: { ...sans(700), fontSize: 9, color: colors.text.primary },
  found: {
    padding: 7,
    gap: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface
  },
  foundChosen: { borderColor: palette.orange, borderWidth: 1.5 },
  foundTitle: { ...sans(700), fontSize: 8.5, color: colors.text.primary },
  foundRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  mark: {
    ...sans(600),
    fontSize: 6.5,
    color: colors.text.accent,
    backgroundColor: colors.background.accentSubtle,
    paddingHorizontal: 2,
    borderRadius: 2
  },
  foundRate: { ...sans(500), fontSize: 6.5, color: colors.text.secondary },
  foundTap: { right: 10, top: 8 }
}));
