import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Platform, View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans, useTheme } from "@/theme";

import { MiniPill, SceneFrame, SceneImage, Tap, useSceneClock, type SceneProps } from "./Scene";

/*
 * Bank card payments: a sale's amount, its code and the bank card's button (the iPhone's "Tap to
 * Pay", Android's "Visa / Mastercard"), the finger on the button, a card held to the phone, then
 * "Paid by card". The phones only have it: a computer's card draws the same.
 */
export function BankCardScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  // Android's label, longer than "Tap to Pay", fits a phone's frame only with a compact button.
  const compact = layout === "mobile" && Platform.OS !== "ios";
  const saleStyle = [styles.image, compact && styles.compactImage];
  const { t } = useTranslation();
  const button = (
    <MiniPill
      icon="credit-card"
      label={t(Platform.OS === "ios" ? "bankCard.pos.tapToPay" : "bankCard.pos.button")}
      compact={compact}
    />
  );
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={saleStyle}>
        <Sale button={button} />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={saleStyle}>
        <Sale button={button} clock={clock} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.image}>
        <Held>
          <Icon name="credit-card" size={34} color={palette.orange} />
        </Held>
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.image}>
        <Paid label={t("bankCard.pos.paidPill")} />
      </SceneImage>
    </SceneFrame>
  );
}

/**
 * The sale: its amount, its code (`code`: another drawing of it) and its `button`; with `clock`, the
 * finger on the button.
 */
export function Sale({
  button,
  code,
  clock
}: {
  button: ReactNode;
  code?: ReactNode;
  clock?: Parameters<typeof Tap>[0]["clock"];
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <>
      <Text numberOfLines={1} style={styles.amount}>
        {t("featurePreviews.scenes.amount")}
      </Text>
      {code ?? (
        <View style={styles.code}>
          <Icon name="qrcode" size={30} color={colors.text.primary} />
        </View>
      )}
      <View>
        {button}
        {clock ? <Tap clock={clock} index={1} size={18} style={styles.tap} /> : null}
      </View>
    </>
  );
}

/** What is held to the phone. */
export function Held({ children }: { children: ReactNode }) {
  const styles = useStyles();
  return <View style={styles.held}>{children}</View>;
}

/** The sale paid: `label` under its amount. */
export function Paid({ label }: { label: string }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <Icon name="circle-check" size={26} color={palette.orange} />
      <Text numberOfLines={1} style={styles.amount}>
        {t("featurePreviews.scenes.amount")}
      </Text>
      <Text numberOfLines={1} style={styles.paid}>
        {label}
      </Text>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  image: { alignItems: "center", justifyContent: "center" },
  compactImage: { paddingHorizontal: 6 },
  amount: { ...sans(700), fontSize: 10, color: colors.text.primary },
  code: {
    padding: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface
  },
  tap: { right: -4, top: -2 },
  held: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.accentSubtle
  },
  paid: { ...sans(600), fontSize: 7.5, color: colors.text.secondary }
}));
