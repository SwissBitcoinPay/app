import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, radius, sans, useTheme } from "@/theme";

import { Paid, Sale } from "./BankCardScene";
import { MiniPill, SceneFrame, SceneImage, useSceneClock, type SceneProps } from "./Scene";

/*
 * Bank cards on the payment links: a link's page with its bank card button, the finger on it,
 * Stripe's payment page, then "Paid by card".
 */
export function CardLinkScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  const { t } = useTranslation();
  const button = <MiniPill icon="credit-card" label={t("paymentLink.payByCard")} compact />;
  const page = <Site icon="link" name={t("featurePreviews.scenes.sattle")} />;
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.image}>
        {page}
        <Sale button={button} />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={styles.image}>
        {page}
        <Sale button={button} clock={clock} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.image}>
        <Site icon="lock" name={t("featurePreviews.scenes.stripe")} />
        <Text numberOfLines={1} style={styles.amount}>
          {t("featurePreviews.scenes.amount")}
        </Text>
        <Field icon>{t("featurePreviews.scenes.cardNumber")}</Field>
        <View style={styles.fields}>
          <Field>{t("featurePreviews.scenes.cardExpiry")}</Field>
          <Field>{t("featurePreviews.scenes.cardCode")}</Field>
        </View>
        <MiniPill label={t("featurePreviews.scenes.pay")} compact wide />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.image}>
        <Paid label={t("bankCard.pos.paidPill")} />
      </SceneImage>
    </SceneFrame>
  );
}

/** Whose page a drawn browser shows. */
export function Site({ icon, name }: { icon: IconName; name: string }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <View style={styles.site}>
      <Icon name={icon} size={6} color={colors.text.secondary} />
      <Text style={styles.siteName}>{name}</Text>
    </View>
  );
}

/** A drawn field of the card's; `icon`: its number's. */
function Field({ icon = false, children }: { icon?: boolean; children: ReactNode }) {
  const styles = useStyles();
  return (
    <View style={[styles.field, !icon && styles.half]}>
      {icon ? <Icon name="credit-card" size={7} color={palette.orange} /> : null}
      <Text style={styles.fieldText}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  image: { alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  site: { flexDirection: "row", alignItems: "center", gap: 3 },
  siteName: { ...sans(500), fontSize: 6.5, lineHeight: 9, color: colors.text.secondary },
  amount: { ...sans(700), fontSize: 10, color: colors.text.primary },
  fields: { alignSelf: "stretch", flexDirection: "row", gap: 4 },
  field: {
    alignSelf: "stretch",
    height: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 5,
    borderRadius: radius.sm / 2,
    borderWidth: 1,
    borderColor: colors.border.faint
  },
  half: { flex: 1 },
  fieldText: { ...sans(600), fontSize: 6.5, color: colors.text.primary }
}));
