import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { openExternal } from "@/components/ui/external-link";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { MTPELERIN_SUPPORT_EMAIL } from "@/config/mtpelerin";
import { cardMtpAccess } from "@/features/sell/account-flow";
import { usePosProfile } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import type { BuyMeans } from "@/lib/mtpelerin/buy-link";
import { makeStyles, radius, sans, useTheme } from "@/theme";

import { cardBuyLink, type CardWalletLease } from "./card-wallet";
import { topUpPhone } from "./card-topups";

/*
 * What a card's top-up from the bank shows both as it is made (CardWalletFlow.tsx) and once it is
 * tracked (CardTopUps.tsx).
 */

/**
 * Mt Pelerin's support's address, within a text, in the accent's ink: opens the e-mail app,
 * selectable to be copied.
 */
export function SupportEmail() {
  const styles = useStyles();
  return (
    <Text
      selectable
      accessibilityRole="link"
      style={styles.email}
      onPress={() => openExternal(`mailto:${MTPELERIN_SUPPORT_EMAIL}`)}
      testID="mtpelerin-support-email"
    >
      {MTPELERIN_SUPPORT_EMAIL}
    </Text>
  );
}

/**
 * The link to Mt Pelerin's page that tops the card up by `means` (cardBuyLink), in the app's
 * language, theme and currency, with the number of the account's Mt Pelerin profile when it is
 * logged in (topUpPhone), made again for each `attempt`: null while being made, its `url` null
 * when it could not be (said to the journal), `phone` whether the number is in it.
 */
export function useBuyLink(
  lease: CardWalletLease | null,
  means: BuyMeans,
  attempt: number
): { url: string | null; phone: boolean } | null {
  const { scheme } = useTheme();
  const { i18n } = useTranslation();
  const { profile } = usePosProfile();
  const language = i18n.language;
  const dark = scheme === "dark";
  const { currency } = profile;
  const [made, setMade] = useState<{
    of: string;
    url: string | null;
    phone: boolean;
  } | null>(null);
  const of = `${means}/${attempt}`;
  useEffect(() => {
    if (lease === null) return;
    let current = true;
    const access = cardMtpAccess();
    (async () => {
      const phone = access ? await topUpPhone(access) : null;
      const url = await cardBuyLink(lease, { means, currency, language, dark, phone });
      return { url, phone: phone !== null };
    })().then(
      (link) => {
        if (current) setMade({ of, ...link });
      },
      (error: unknown) => {
        logFailure("A card's top-up link could not be made", error);
        if (current) setMade({ of, url: null, phone: false });
      }
    );
    return () => {
      current = false;
    };
  }, [lease, means, currency, language, dark, of]);
  // This attempt's only.
  return made?.of === of ? { url: made.url, phone: made.phone } : null;
}

/**
 * A line of what a top-up implies (on-chain, from the bank), after its sign (`desktop`: on a
 * desktop); a link may be within it (SupportEmail).
 */
export function Fact({
  icon,
  desktop,
  children
}: {
  icon: IconName;
  desktop: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.fact, desktop && styles.factDesktop]}>
      <View style={[styles.factIcon, desktop && styles.factIconDesktop]}>
        <Icon name={icon} size={11} color={colors.text.accent} />
      </View>
      <Text style={[styles.factText, desktop && styles.factTextDesktop]}>{children}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  email: { ...sans(600), color: colors.text.accent },
  fact: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  factDesktop: { gap: 12 },
  factIconDesktop: { width: 26, height: 26 },
  factTextDesktop: { paddingTop: 0, color: colors.text.note },
  factIcon: {
    width: 24,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.background.accentSubtle,
    alignItems: "center",
    justifyContent: "center"
  },
  factText: {
    ...sans(500),
    flex: 1,
    paddingTop: 2,
    fontSize: 13,
    lineHeight: 19,
    color: colors.text.primary
  }
}));
