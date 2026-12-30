import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ContactBadge } from "@/components/ui/ContactBadge";
import { Icon } from "@/components/ui/Icon";
import { makeStyles, useTheme } from "@/theme";

import {
  MiniField,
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
 * The search of "Wallet": the magnifying glass beside the movements' title, a name typed, an older
 * movement joining the first one found, then one chosen. The same on a computer and a phone, whose
 * list is shorter.
 */
export function WalletSearchScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const name = t("featurePreviews.scenes.contactName");
  const savings = t("featurePreviews.scenes.contactSavings");
  const person = <ContactBadge icon="initial" color="lagoon" label={name} size={14} />;
  const sale: Movement = {
    leading: person,
    title: name,
    amount: t("featurePreviews.scenes.amount")
  };
  const found: readonly Movement[] = [
    sale,
    { leading: person, title: name, amount: t("featurePreviews.scenes.contactSats") }
  ];
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0}>
        <View style={styles.head}>
          <View style={styles.title}>
            <MiniTitle>{t("activity.movements")}</MiniTitle>
          </View>
          <Icon name="magnifying-glass" size={9} color={colors.text.secondary} />
          <Tap clock={clock} index={0} size={18} style={styles.tapGlass} />
        </View>
        <Movements
          rows={[
            sale,
            {
              leading: <ContactBadge icon="piggy-bank" color="orange" label={savings} size={14} />,
              title: savings,
              amount: t("featurePreviews.scenes.savingsSats")
            },
            ...(layout === "desktop"
              ? [
                  {
                    leading: (
                      <View style={styles.disc}>
                        <Icon name="calculator" size={6} color={colors.text.primary} />
                      </View>
                    ),
                    title: t("featurePreviews.scenes.business"),
                    amount: t("featurePreviews.scenes.amount")
                  }
                ]
              : [])
          ]}
        />
      </SceneImage>
      <SceneImage clock={clock} index={1}>
        <MiniField text={name.slice(0, 2)} focused />
        <Movements rows={[sale]} />
      </SceneImage>
      <SceneImage clock={clock} index={2}>
        <MiniField text={name} focused />
        <Movements rows={found} />
      </SceneImage>
      <SceneImage clock={clock} index={3}>
        <MiniField text={name} focused />
        <View>
          <Movements rows={found} chosen />
          <Tap clock={clock} index={3} size={18} style={styles.tapRow} />
        </View>
      </SceneImage>
    </SceneFrame>
  );
}

type Movement = { leading: ReactNode; title: string; amount: string };

/** The movements listed, the first one lit once `chosen`. */
function Movements({ rows, chosen = false }: { rows: readonly Movement[]; chosen?: boolean }) {
  return (
    <MiniList>
      {rows.map(({ leading, title, amount }, index) => (
        <MiniRow
          key={index}
          leading={leading}
          title={title}
          caption={amount}
          active={chosen && index === 0}
          chevron={false}
          last={index === rows.length - 1}
        />
      ))}
    </MiniList>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  head: { flexDirection: "row", alignItems: "center", gap: 4 },
  title: { flex: 1, minWidth: 0 },
  disc: {
    width: 14,
    height: 14,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  },
  tapGlass: { right: -4, top: -2 },
  tapRow: { right: 12, top: 6 }
}));
