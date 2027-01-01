import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans, useTheme } from "@/theme";

import { Paid } from "./BankCardScene";
import {
  MiniList,
  MiniPill,
  MiniRow,
  MiniTitle,
  SceneFrame,
  SceneImage,
  Tap,
  useSceneClock,
  type SceneProps
} from "./Scene";

const KEYS = [
  ["7", "8", "9"],
  ["4", "5", "6"],
  ["1", "2", "3"]
] as const;

/*
 * A payment page: the finger on "Create a payment page" in "Integrations", the page's code, its
 * customer's keypad and the finger on "Pay", then the payment in "Wallet" under the customer's
 * message; on a phone, the payment alone.
 */
export function PaymentPageScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const desktop = layout === "desktop";
  const centre = [styles.image, styles.centre, !desktop && styles.phone];
  const list = [styles.image, !desktop && styles.phone];
  const amount = t("featurePreviews.scenes.amount");
  const name = t("featurePreviews.scenes.pageName");
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={list}>
        {desktop ? <MiniTitle>{t("navigation.destinations.integrations")}</MiniTitle> : null}
        <MiniList>
          <MiniRow icon="store" title={t("featurePreviews.scenes.pageShop")} chevron={false} />
          <View style={styles.create}>
            <Icon name="plus" size={7} color={colors.text.accent} />
            <Text numberOfLines={1} style={styles.createLabel}>
              {t(desktop ? "paymentPages.create" : "featurePreviews.scenes.pageCreate")}
            </Text>
            <Tap clock={clock} index={0} style={styles.createTap} />
          </View>
        </MiniList>
      </SceneImage>
      <SceneImage clock={clock} index={1} style={centre}>
        <Text numberOfLines={1} style={styles.name}>
          {name}
        </Text>
        <View style={styles.code}>
          <Icon name="qrcode" size={desktop ? 46 : 36} color={palette.ink} />
        </View>
        <Text numberOfLines={1} style={styles.kind}>
          {t(desktop ? "featurePreviews.scenes.pageKind" : "featurePreviews.scenes.pageKindShort")}
        </Text>
      </SceneImage>
      <SceneImage clock={clock} index={2} style={centre}>
        <Screen framed={desktop}>
          <Text numberOfLines={1} style={styles.typed}>
            {amount}
          </Text>
          <View style={styles.keys}>
            {KEYS.map((row) => (
              <View key={row[0]} style={styles.keyRow}>
                {row.map((key) => (
                  <Text key={key} style={styles.key}>
                    {key}
                  </Text>
                ))}
              </View>
            ))}
          </View>
          <View style={styles.pay}>
            <MiniPill label={t("featurePreviews.scenes.pay")} wide />
            <Tap clock={clock} index={2} style={styles.payTap} />
          </View>
        </Screen>
      </SceneImage>
      <SceneImage clock={clock} index={3} style={desktop ? list : centre}>
        {desktop ? (
          <>
            <MiniTitle>{t("navigation.destinations.wallet")}</MiniTitle>
            <MiniList>
              <MiniRow
                icon="qrcode"
                title={t("paymentLink.page.message.placeholder")}
                caption={name}
                chevron={false}
                value={`+${amount}`}
              />
              <MiniRow
                icon="calculator"
                title={t("activity.sources.pos")}
                caption={t("featurePreviews.scenes.contactName")}
                chevron={false}
                value={`+${t("featurePreviews.scenes.savingsSats")}`}
                last
              />
            </MiniList>
          </>
        ) : (
          <Paid label={name} />
        )}
      </SceneImage>
    </SceneFrame>
  );
}

/** The customer's phone: `framed` on a computer's card, the whole of a phone's. */
function Screen({ framed, children }: { framed: boolean; children: ReactNode }) {
  const styles = useStyles();
  return <View style={[styles.screen, framed && styles.screenFramed]}>{children}</View>;
}

const useStyles = makeStyles(({ colors }) => ({
  image: { justifyContent: "center", paddingHorizontal: 18 },
  centre: { alignItems: "center" },
  phone: { paddingHorizontal: 6 },
  create: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    height: 26,
    paddingHorizontal: 7
  },
  createLabel: { ...sans(600), fontSize: 7.5, color: colors.text.accent, flexShrink: 1 },
  createTap: { left: 24, top: 2 },
  name: { ...sans(700), fontSize: 10, color: colors.text.primary },
  // Dark on white in both themes, as every code to scan.
  code: {
    padding: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: palette.white
  },
  kind: { ...sans(500), fontSize: 6.5, lineHeight: 9, color: colors.text.secondary },
  screen: { width: 72, alignItems: "center", gap: 5 },
  screenFramed: {
    width: 84,
    padding: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface
  },
  typed: { ...sans(700), fontSize: 13, lineHeight: 16, color: colors.text.primary },
  keys: { alignSelf: "stretch", gap: 2 },
  keyRow: { flexDirection: "row" },
  key: {
    ...sans(600),
    flex: 1,
    fontSize: 7,
    lineHeight: 10,
    textAlign: "center",
    color: colors.text.secondary
  },
  pay: { alignSelf: "stretch" },
  payTap: { left: "50%", marginLeft: -11, top: -3 }
}));
