import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { BannerFrame } from "@/components/layout/BannerFrame";
import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { gutter, makeStyles, sans, type, useTheme } from "@/theme";

import { useValidatingLinks } from "./card-returns";

/**
 * The banner over the screens of the owner's device in till mode while a payment link it made waits
 * for the account to validate its card payment (card-returns.ts), but on the screen of that very
 * sale: opening the account settles it. It stays until then.
 */
export function CardValidationFrame({
  locked,
  unlocking,
  onUnlock,
  children
}: {
  locked: boolean;
  /** The passkey is being asked, or its SDK still loads. */
  unlocking: boolean;
  onUnlock: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const desktop = useIsDesktop();
  const links = useValidatingLinks();
  const shown = locked && [...links.values()].some((told) => !told);
  const banner = (top: number) => (
    <View
      style={[styles.banner, desktop && styles.desktop, { paddingTop: top + 12 }]}
      accessibilityRole="alert"
      testID="card-validation-banner"
    >
      <View style={[styles.row, desktop && styles.fill]}>
        <Icon name="credit-card" size={19} color={colors.state.unconfirmed.fg} />
        <Text style={styles.text}>{t("bankCard.links.toValidate")}</Text>
      </View>
      <Button
        variant="secondary"
        size="sm"
        icon="lock-open"
        fullWidth={!desktop}
        loading={unlocking}
        onPress={onUnlock}
        testID="card-validation-unlock"
      >
        {t("bankCard.links.unlockToValidate")}
      </Button>
    </View>
  );
  return <BannerFrame banner={shown ? banner : null}>{children}</BannerFrame>;
}

const useStyles = makeStyles(({ colors }) => ({
  banner: {
    paddingHorizontal: gutter,
    paddingBottom: 14,
    gap: 12,
    backgroundColor: colors.state.unconfirmed.bg
  },
  desktop: { flexDirection: "row", alignItems: "center", paddingHorizontal: 38, paddingBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  fill: { flex: 1 },
  text: {
    ...sans(600),
    flex: 1,
    fontSize: type.sats,
    lineHeight: type.sats * 1.4,
    color: colors.state.unconfirmed.fg
  }
}));
