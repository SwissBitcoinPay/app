import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { ContactBadge } from "@/components/ui/ContactBadge";
import { Text } from "@/components/ui/Text";
import { makeStyles, sans } from "@/theme";

import {
  MiniField,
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
 * Contacts in "Send": the list under the field, a name typed, the contact found and chosen, then
 * the form with only the amount left. The same on a computer and a phone.
 */
export function ContactsScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const { t } = useTranslation();
  const name = t("featurePreviews.scenes.contactName");
  const typed = name.slice(0, 2);
  const styles = useStyles();
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0}>
        <MiniTitle>{t("wallet.send")}</MiniTitle>
        <MiniField text="" placeholder={t("wallet.sendSheet.recipientPlaceholderContacts")} />
        <Contacts names={[name, t("featurePreviews.scenes.contactSavings")]} />
      </SceneImage>
      <SceneImage clock={clock} index={1}>
        <MiniTitle>{t("wallet.send")}</MiniTitle>
        <MiniField text={typed} focused />
        <Contacts names={[name]} />
      </SceneImage>
      <SceneImage clock={clock} index={2}>
        <MiniTitle>{t("wallet.send")}</MiniTitle>
        <MiniField text={typed} focused />
        <View>
          <Contacts names={[name]} active />
          <Tap clock={clock} index={2} size={18} style={styles.tap} />
        </View>
      </SceneImage>
      <SceneImage clock={clock} index={3}>
        <MiniTitle>{t("wallet.send")}</MiniTitle>
        <Chosen name={name} />
        <MiniPill icon="paper-plane" label={t("wallet.send")} />
      </SceneImage>
    </SceneFrame>
  );
}

const ICONS = ["initial", "piggy-bank"] as const;
const COLORS = ["lagoon", "orange"] as const;

/** The contacts listed: `names`, each with its disc. */
function Contacts({ names, active = false }: { names: readonly string[]; active?: boolean }) {
  const { t } = useTranslation();
  return (
    <MiniList>
      {names.map((name, index) => (
        <MiniRow
          key={name}
          leading={
            <ContactBadge icon={ICONS[index]} color={COLORS[index]} label={name} size={14} />
          }
          title={name}
          caption={t(`featurePreviews.scenes.contactAddresses.${index === 0 ? "first" : "second"}`)}
          active={active}
          chevron={false}
          last={index === names.length - 1}
        />
      ))}
    </MiniList>
  );
}

/** The field once the contact is chosen, and the amount to type. */
function Chosen({ name }: { name: string }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <View style={styles.chosen}>
        <ContactBadge icon={ICONS[0]} color={COLORS[0]} label={name} size={14} />
        <Text numberOfLines={1} style={styles.chosenName}>
          {name}
        </Text>
      </View>
      <View style={styles.amount}>
        <Text numberOfLines={1} style={styles.amountText}>
          {t("featurePreviews.scenes.amount")}
        </Text>
      </View>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  chosen: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    padding: 5,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface
  },
  chosenName: { ...sans(700), fontSize: 9, color: colors.text.primary },
  amount: {
    padding: 6,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.border.faint,
    backgroundColor: colors.background.surface
  },
  amountText: { ...sans(700), fontSize: 11, color: colors.text.primary },
  tap: { right: 12, top: 6 }
}));
