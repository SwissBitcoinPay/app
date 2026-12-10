import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { makeStyles, proseLineHeight, radius, sans, space, type, useTheme } from "@/theme";

/**
 * What a verified domain is, for the payer (the domain's pill, VerifiedDomainBadge): the domain,
 * checked by this very device, in the pill's colours, then what it proves and what it does not
 * (the business's identity).
 */
export function DomainInfoSheet({
  domain,
  visible,
  onClose
}: {
  domain: string;
  visible: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <Sheet
      title={t("paymentLink.domain.verified")}
      closeLabel={t("settings.close")}
      visible={visible}
      onClose={onClose}
      testID="domain-info"
    >
      <View style={styles.card}>
        <Icon name="circle-check" size={22} color={colors.success.solid} />
        <View style={styles.cardText}>
          <Text style={styles.domain} numberOfLines={2}>
            {domain}
          </Text>
          <Text style={styles.checked}>{t("paymentLink.domain.checkedNow")}</Text>
        </View>
      </View>
      <Text style={styles.prose}>{t("paymentLink.domain.explanation", { domain })}</Text>
      <Text style={styles.prose}>{t("paymentLink.domain.caution")}</Text>
      <Button variant="secondary" onPress={onClose} testID="domain-info-close">
        {t("settings.close")}
      </Button>
    </Sheet>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    borderRadius: radius.md,
    paddingVertical: space[5],
    paddingHorizontal: space[6],
    backgroundColor: colors.success.bg
  },
  cardText: { flex: 1, minWidth: 0, gap: 2 },
  domain: { ...sans(700), fontSize: type.body, color: colors.success.fg },
  checked: { ...sans(500), fontSize: type.caption, color: colors.success.fg },
  prose: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  }
}));
