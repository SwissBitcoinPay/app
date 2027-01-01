import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, radius, sans, useTheme } from "@/theme";

import type { Layout } from "../registry";
import { Sale } from "./BankCardScene";
import { Site } from "./CardLinkScene";
import {
  MiniField,
  MiniTitle,
  SceneFrame,
  SceneImage,
  Tap,
  useSceneClock,
  type SceneProps
} from "./Scene";

/*
 * The contact for the customers: its two fields of "Settings", empty then typed, the payer's page
 * that shows it under the code, then the same once the request expired, the finger on the email
 * address.
 */
export function CustomerContactScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const page = <Site icon="link" name={t("featurePreviews.scenes.sattle")} />;
  const phone = layout === "mobile" && styles.phoneImage;
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={phone}>
        <Fields layout={layout} />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={phone}>
        <Fields layout={layout} typed />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={[phone, styles.page]}>
        {page}
        <Sale button={<Contact layout={layout} />} />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={[phone, styles.page]}>
        {page}
        <View style={styles.disc}>
          <Icon name="hourglass-end" size={15} color={colors.state.expired.fg} />
        </View>
        <Text numberOfLines={1} style={styles.pill}>
          {t("paymentLink.expired.pill")}
        </Text>
        <Contact layout={layout} clock={clock} />
      </SceneImage>
    </SceneFrame>
  );
}

/** The setting's two fields, empty or `typed`. */
function Fields({ layout, typed = false }: { layout: Layout; typed?: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const compact = layout === "mobile";
  const fields = [
    { label: t("settings.contact.email"), sample: t("settings.contact.emailPlaceholder") },
    { label: t("settings.contact.website"), sample: t("settings.domain.placeholder") }
  ];
  return (
    <>
      <MiniTitle compact={compact}>{t("settings.contact.title")}</MiniTitle>
      {fields.map(({ label, sample }, index) => (
        <View key={label} style={styles.field}>
          <Text numberOfLines={1} style={[styles.label, compact && styles.labelCompact]}>
            {label}
          </Text>
          <MiniField
            icon={null}
            text={typed ? sample : ""}
            placeholder={sample}
            // The caret is in the first field, then in the last one typed.
            focused={index === (typed ? 1 : 0)}
            compact={compact}
            style={compact ? undefined : styles.fieldDesktop}
          />
        </View>
      ))}
    </>
  );
}

/** The contact on the payer's page; with `clock`, the finger on the email address. */
function Contact({
  layout,
  clock
}: {
  layout: Layout;
  clock?: Parameters<typeof Tap>[0]["clock"];
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const links: { icon: IconName; text: string }[] = [
    { icon: "envelope", text: t("settings.contact.emailPlaceholder") },
    { icon: "globe", text: t("settings.domain.placeholder") }
  ];
  return (
    <View style={layout === "mobile" ? styles.linksPhone : styles.links}>
      {links.map(({ icon, text }) => (
        <View key={icon} style={styles.link}>
          <Icon name={icon} size={6.5} color={colors.text.secondary} />
          <Text
            numberOfLines={1}
            style={[styles.linkText, layout === "mobile" && styles.linkTextPhone]}
          >
            {text}
          </Text>
          {clock && icon === "envelope" ? (
            <Tap clock={clock} index={3} size={20} style={styles.tap} />
          ) : null}
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  phoneImage: { paddingVertical: 8, paddingHorizontal: 6, gap: 5 },
  page: { alignItems: "center", justifyContent: "center" },
  field: { gap: 3 },
  fieldDesktop: { width: 150 },
  label: { ...sans(500), fontSize: 7, color: colors.text.secondary },
  labelCompact: { fontSize: 6 },
  disc: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.state.expired.bg
  },
  pill: {
    ...sans(600),
    fontSize: 7.5,
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: radius.pill,
    overflow: "hidden",
    color: colors.state.expired.fg,
    backgroundColor: colors.state.expired.bg
  },
  links: { flexDirection: "row", gap: 9 },
  linksPhone: { alignItems: "center", gap: 3 },
  link: { flexDirection: "row", alignItems: "center", gap: 3 },
  linkText: { ...sans(600), fontSize: 7, lineHeight: 9, color: colors.text.accent },
  linkTextPhone: { fontSize: 6.5 },
  tap: { right: 4, top: -5 }
}));
