import { useTranslation } from "react-i18next";

import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans } from "@/theme";

import {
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
 * A card's top-up from the bank ("Cards" › "Top up"): the card's balance and "Top up", the means
 * "Bank transfer" and "Bank card" (the finger on the first), the top-up in progress, then the
 * balance grown by the sats delivered. The same drawing on a computer's card and a phone's.
 */
export function CardBankTopUpScene({ playing, layout, style }: SceneProps) {
  const clock = useSceneClock(playing);
  const styles = useStyles();
  return (
    <SceneFrame layout={layout} style={style}>
      <SceneImage clock={clock} index={0} style={styles.image}>
        <Balance />
      </SceneImage>
      <SceneImage clock={clock} index={1} style={styles.image}>
        <Means clock={clock} />
      </SceneImage>
      <SceneImage clock={clock} index={2} style={styles.image}>
        <InProgress />
      </SceneImage>
      <SceneImage clock={clock} index={3} style={styles.image}>
        <Balance delivered />
      </SceneImage>
    </SceneFrame>
  );
}

/** The card's balance and "Top up"; `delivered`: grown by the sats of the top-up. */
function Balance({ delivered = false }: { delivered?: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <Icon name="credit-card" size={22} color={palette.orange} />
      <Text numberOfLines={1} style={styles.balance}>
        {t(delivered ? "featurePreviews.scenes.cardAfter" : "featurePreviews.scenes.cardBefore")}
      </Text>
      {delivered ? (
        <Text numberOfLines={1} style={styles.added}>
          {t("featurePreviews.scenes.topUpSats")}
        </Text>
      ) : (
        <MiniPill icon="plus" label={t("cards.wallet.recharge")} />
      )}
    </>
  );
}

type Clocked = { clock: Parameters<typeof Tap>[0]["clock"] };

/** "Bank transfer" and "Bank card", the finger on the first. */
function Means({ clock }: Clocked) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <MiniList style={styles.list}>
      <MiniRow icon="landmark" title={t("cards.wallet.bankTransfer")} active>
        <Tap clock={clock} index={1} size={18} style={styles.tap} />
      </MiniRow>
      <MiniRow icon="credit-card" title={t("cards.wallet.bankCard")} last />
    </MiniList>
  );
}

/** The top-up in progress: what was paid, its state. */
function InProgress() {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <>
      <MiniTitle>{t("cards.topUps.title")}</MiniTitle>
      <MiniList style={styles.list}>
        <MiniRow
          icon="clock"
          title={t("featurePreviews.scenes.topUpPaid")}
          caption={t("cards.topUps.state.received")}
          chevron={false}
          last
        />
      </MiniList>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  image: { alignItems: "center", justifyContent: "center", gap: 6 },
  balance: { ...sans(700), fontSize: 11, color: colors.text.primary },
  added: { ...sans(600), fontSize: 8, color: colors.text.accent },
  list: { alignSelf: "stretch" },
  tap: { right: 6, top: 2 }
}));
