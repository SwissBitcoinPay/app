import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { PROMOTION_EMAIL } from "@/config/promotion";
import { makeStyles, palette, sans, useTheme } from "@/theme";

import {
  MiniCheck,
  MiniLines,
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

/*
 * "Promote my business for free" (Settings › Promotion): the row "Promotion" of "Settings", the
 * finger on it, its two choices and "Prepare my mail", then the mail ready. On a phone, the rubric's
 * tile, its choices, and the mail sent.
 */
export function PromotionScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  return (
    <SceneFrame layout={layout} style={style}>
      {layout === "desktop" ? (
        <>
          <SceneImage clock={clock} index={0}>
            <SettingsList />
          </SceneImage>
          <SceneImage clock={clock} index={1}>
            <SettingsList active clock={clock} />
          </SceneImage>
          <SceneImage clock={clock} index={2}>
            <Choices clock={clock} />
          </SceneImage>
          <SceneImage clock={clock} index={3}>
            <MailReady />
          </SceneImage>
        </>
      ) : (
        <>
          <SceneImage clock={clock} index={0}>
            <PhoneTile />
          </SceneImage>
          <SceneImage clock={clock} index={1}>
            <PhoneTile tapped clock={clock} />
          </SceneImage>
          <SceneImage clock={clock} index={2}>
            <PhoneChoices />
          </SceneImage>
          <SceneImage clock={clock} index={3}>
            <PhoneMail />
          </SceneImage>
        </>
      )}
    </SceneFrame>
  );
}

type Clocked = { clock?: Parameters<typeof Tap>[0]["clock"] };

function SettingsList({ active = false, clock }: { active?: boolean } & Clocked) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <MiniTitle>{t("settings.title")}</MiniTitle>
      <MiniList>
        <MiniRow
          icon="store"
          title={t("settings.groups.identity")}
          caption={t("featurePreviews.scenes.business")}
        />
        <MiniRow
          icon="file-invoice"
          title={t("settings.groups.billing")}
          caption={t("settings.rubrics.billingSummary", {
            currency: "CHF",
            rate: t("featurePreviews.scenes.rate")
          })}
        />
        <MiniRow
          icon="bullhorn"
          title={t("settings.groups.promotion")}
          caption={t("settings.rubrics.promotionSummary")}
          active={active}
          last
        >
          {active && clock ? <Tap clock={clock} index={1} style={styles.rowTap} /> : null}
        </MiniRow>
      </MiniList>
    </>
  );
}

function Choices({ clock }: Clocked) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <MiniTitle>{t("settings.groups.promotion")}</MiniTitle>
      <MiniList>
        <MiniRow
          title={t("settings.promotion.sattle.title")}
          caption={t("settings.promotion.sattle.caption")}
          leading={<MiniCheck />}
          chevron={false}
        />
        <MiniRow
          title={t("settings.promotion.btcMap.title")}
          caption={t("settings.promotion.btcMap.caption")}
          leading={<MiniCheck />}
          chevron={false}
          last
        />
      </MiniList>
      <View>
        <MiniPill icon="envelope" label={t("settings.promotion.prepare")} />
        {clock ? <Tap clock={clock} index={2} size={18} style={styles.pillTap} /> : null}
      </View>
    </>
  );
}

function MailReady() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <>
      <View style={styles.toast}>
        <Icon name="circle-check" size={10} color={colors.success.solid} />
        <View style={styles.toastText}>
          <Text numberOfLines={1} style={styles.toastTitle}>
            {t("settings.promotion.readyTitle")}
          </Text>
          <Text numberOfLines={2} style={styles.toastBody}>
            {t("settings.promotion.readyBody")}
          </Text>
        </View>
      </View>
      <View style={styles.mail}>
        <View style={styles.mailHead}>
          <View style={styles.mailIcon}>
            <Icon name="envelope" size={6} color={colors.text.accent} />
          </View>
          <Text numberOfLines={1} style={styles.mailTo}>
            {PROMOTION_EMAIL}
          </Text>
        </View>
        <MiniLines widths={[90, 75, 60]} />
      </View>
    </>
  );
}

function PhoneTile({ tapped = false, clock }: { tapped?: boolean } & Clocked) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.phoneCentre}>
      <View style={styles.disc}>
        <Icon name="bullhorn" size={18} color={colors.text.accent} />
        {tapped && clock ? <Tap clock={clock} index={1} size={26} style={styles.discTap} /> : null}
      </View>
      <Text numberOfLines={1} style={styles.phoneLabel}>
        {t("settings.groups.promotion")}
      </Text>
    </View>
  );
}

function PhoneChoices() {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.phoneStack}>
      <MiniList>
        <View style={styles.phoneChoice}>
          <MiniCheck />
          <Text numberOfLines={1} style={styles.phoneChoiceLabel}>
            {t("featurePreviews.scenes.sattle")}
          </Text>
        </View>
        <View style={[styles.phoneChoice, styles.phoneChoiceLast]}>
          <MiniCheck />
          <Text numberOfLines={1} style={styles.phoneChoiceLabel}>
            {t("settings.promotion.btcMap.title")}
          </Text>
        </View>
      </MiniList>
      <View style={styles.phonePill}>
        <MiniPill icon="envelope" label={t("featurePreviews.scenes.mail")} />
      </View>
    </View>
  );
}

function PhoneMail() {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.phoneCentre}>
      <View style={styles.phoneMail}>
        <View style={styles.mailIcon}>
          <Icon name="envelope" size={6} color={colors.text.accent} />
        </View>
        <MiniLines widths={[80, 65, 50]} />
        <View style={styles.sent}>
          <Icon name="check" size={8} color={palette.white} />
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  rowTap: { right: 10, top: 3 },
  pillTap: { left: 30, top: -2 },
  toast: {
    flexDirection: "row",
    gap: 6,
    padding: 7,
    borderRadius: 8,
    backgroundColor: colors.success.bg
  },
  toastText: { flex: 1, minWidth: 0 },
  toastTitle: { ...sans(700), fontSize: 8.5, color: colors.success.fg },
  toastBody: { ...sans(500), fontSize: 6.5, lineHeight: 9, color: colors.success.fg },
  mail: {
    marginHorizontal: 18,
    padding: 7,
    borderRadius: 8,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card,
    transform: [{ rotate: "-2deg" }]
  },
  mailHead: { flexDirection: "row", alignItems: "center", gap: 5 },
  mailIcon: {
    width: 13,
    height: 13,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.accentSubtle
  },
  mailTo: { ...sans(700), fontSize: 8, color: colors.text.primary },
  phoneCentre: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8 },
  disc: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.accentSubtle
  },
  discTap: { right: -8, bottom: -8 },
  phoneLabel: { ...sans(700), fontSize: 9, color: colors.text.primary },
  phoneStack: { flex: 1, justifyContent: "center", gap: 8 },
  phoneChoice: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 6,
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: colors.border.faint
  },
  phoneChoiceLast: { borderBottomWidth: 0 },
  phoneChoiceLabel: { ...sans(600), fontSize: 8, color: colors.text.primary, flexShrink: 1 },
  phonePill: { alignItems: "stretch" },
  phoneMail: {
    width: 74,
    padding: 8,
    gap: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface,
    transform: [{ rotate: "-3deg" }]
  },
  sent: {
    position: "absolute",
    right: -6,
    bottom: -8,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.success.solid
  }
}));
