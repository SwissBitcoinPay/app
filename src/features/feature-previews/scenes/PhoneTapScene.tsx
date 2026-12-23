import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans, useTheme } from "@/theme";

import { Held, Paid, Sale } from "./BankCardScene";
import { MiniPill, SceneFrame, SceneImage, useSceneClock, type SceneProps } from "./Scene";

/*
 * Contactless Lightning: a sale's amount, its code and the button, the finger on it, the payer's
 * phone held to the till's, then the sale paid.
 */
export function PhoneTapScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  const { colors } = useTheme();
  const { t } = useTranslation();
  const button = <MiniPill icon="bolt" label={t("pos.phoneTap.buttonShort")} />;
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.image}>
        <Sale button={button} />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={styles.image}>
        <Sale button={button} clock={clock} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.image}>
        <Held>
          <View style={styles.phones}>
            <Icon
              name="mobile-screen-button"
              size={26}
              color={palette.orange}
              style={styles.leftPhone}
            />
            <Icon
              name="mobile-screen-button"
              size={26}
              color={colors.text.primary}
              style={styles.rightPhone}
            />
          </View>
        </Held>
        <Text style={styles.caption}>{t("pos.phoneTap.approach")}</Text>
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.image}>
        <Paid label={t("pos.paid.pill")} />
      </SceneImage>
    </SceneFrame>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  image: { alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  phones: { flexDirection: "row", gap: 3 },
  leftPhone: { transform: [{ rotate: "8deg" }] },
  rightPhone: { transform: [{ rotate: "-8deg" }] },
  caption: {
    ...sans(600),
    fontSize: 7.5,
    lineHeight: 10,
    color: colors.text.secondary,
    textAlign: "center"
  }
}));
