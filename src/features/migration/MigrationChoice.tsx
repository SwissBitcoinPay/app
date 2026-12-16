import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { Lead, ScreenTitle } from "@/components/ui/Heading";
import { Icon } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { WaitingIndicator } from "@/components/ui/WaitingIndicator";
import { AccountFailureMessage } from "@/features/account/AccountFailureMessage";
import { usePasskeyAccount } from "@/features/account/usePasskeyAccount";
import { BoltCardAppSheet } from "@/features/card/BoltCardAppSheet";
import { useBoltCardImage } from "@/features/card/boltcard-image";
import { accountHome, accountRoutes } from "@/features/onboarding/steps";
import { useBoltCardEntry } from "@/features/welcome/useBoltCardEntry";
import { askLegacyWallet } from "@/lib/legacy-v2/store";
import { makeStyles, sans, useTheme } from "@/theme";

import { MigrationBadge } from "./MigrationBadge";
import { MigrationFrame } from "./MigrationFrame";
import { migrationProgressKey } from "./progress";

/** The choices that open the owner's migration (src/app/migration/index.tsx). */
type AccountChoice = "merchant" | "both";

/**
 * "What do you want to migrate?": the welcome screen's "Migrate from Swiss Bitcoin Pay" asks it
 * first, for a v2 user whose device holds nothing of the v2 app (a till's device after its "Other
 * options" included: src/app/migration/employee.tsx). One tap a choice, each leading to its own
 * way, as it exists:
 * - "A merchant account": the owner's migration (src/app/migration/index.tsx, `manual`);
 * - "A card": what the welcome screen's "Manage my BoltCard" does (useBoltCardEntry.ts): a card
 *   holder's account, on to the card's pairing, or the app on the phone where no card can be
 *   programmed;
 * - "Both": the owner's migration, saying its owner holds cards too (`cards`): "Add a card" opens
 *   once the account is set up, and "Cards" is in the phone's dock.
 * On the web, both migrations first ask the v2 web app for the wallet it created in this browser
 * (store.web.ts), the choice waiting meanwhile, its spinner in place of its chevron: the page may
 * leave for it, then comes back to the migration with the choice (src/app/index.tsx). Nothing to
 * press while a choice is followed, a passkey asked included; its failure shows above the choices.
 * "Back" leads to the welcome screen: at the bottom of a phone, under the choices on a desktop.
 */
export function MigrationChoice() {
  const { t } = useTranslation();
  const styles = useStyles();
  const { colors } = useTheme();
  const router = useRouter();
  const desktop = useIsDesktop();
  const boltCard = useBoltCardImage();

  // As the welcome screen's "Manage my BoltCard": a new card holder's account, on to its card.
  const account = usePasskeyAccount(
    (settings) => {
      if (settings.signUp === "done") router.replace(accountHome(settings));
      else for (const route of accountRoutes(settings)) router.push(route);
    },
    () => router.push("/no-account")
  );
  const boltCardEntry = useBoltCardEntry(account.create);

  // The migration asked of the v2 web app, until the page leaves (then for good) or it answers
  // that it starts here.
  const [asking, setAsking] = useState<AccountChoice | null>(null);
  // A choice under way: a second tap, before the screen shows it, follows nothing more.
  const following = useRef(false);
  const busy = asking !== null || account.progress !== null;

  const migrate = (choice: AccountChoice) => {
    if (following.current || busy) return;
    following.current = true;
    setAsking(choice);
    const cards = choice === "both";
    // Never rejects.
    void askLegacyWallet({ cards }).then((leaving) => {
      if (leaving) return;
      following.current = false;
      setAsking(null);
      router.push({
        pathname: "/migration",
        params: { manual: "1", ...(cards ? { cards: "1" } : {}) }
      });
    });
  };
  const manageCard = () => {
    if (following.current || busy) return;
    following.current = true;
    // Never rejects; the passkey's own flow (usePasskeyAccount) then says it is busy.
    void boltCardEntry.start().then(() => {
      following.current = false;
    });
  };
  const back = () => (router.canGoBack() ? router.back() : router.replace("/"));

  const status = account.progress ? (
    <WaitingIndicator label={t(migrationProgressKey(account.progress))} />
  ) : account.failure ? (
    <AccountFailureMessage
      failure={account.failure}
      passkeyName={account.passkeyName}
      testID="migration-choice-failure"
    />
  ) : null;

  const store = (size: number) => <Icon name="store" size={size} color={colors.text.primary} />;
  const card = (size: number) => (
    <Image
      source={boltCard}
      accessibilityIgnoresInvertColors
      style={{ width: size, height: size }}
    />
  );

  return (
    <MigrationFrame testID="migration-choice">
      <MigrationBadge />
      <ScreenTitle>{t("migration.choice.title")}</ScreenTitle>
      <Lead>{t("migration.choice.lead")}</Lead>
      {status}
      <View style={styles.choices}>
        <ChoiceCard
          leading={store(19)}
          title={t("migration.choice.merchant.title")}
          description={t("migration.choice.merchant.description")}
          onPress={() => migrate("merchant")}
          disabled={busy}
          waiting={asking === "merchant"}
          testID="migration-choice-merchant"
        />
        <ChoiceCard
          leading={card(24)}
          title={t("migration.choice.card.title")}
          description={t("migration.choice.card.description")}
          onPress={manageCard}
          disabled={busy}
          testID="migration-choice-card"
        />
        <ChoiceCard
          leading={
            <View style={styles.both}>
              {store(15)}
              <Text style={styles.plus}>+</Text>
              {card(19)}
            </View>
          }
          title={t("migration.choice.both.title")}
          description={t("migration.choice.both.description")}
          onPress={() => migrate("both")}
          disabled={busy}
          waiting={asking === "both"}
          testID="migration-choice-both"
        />
      </View>
      {/* On a phone, "Back" within the thumb's reach, at the bottom. */}
      {desktop ? null : <View style={styles.push} />}
      <Button
        variant="secondary"
        size="sm"
        icon="arrow-left"
        onPress={back}
        disabled={busy}
        testID="migration-choice-back"
      >
        {t("common.back")}
      </Button>
      {/* A panel over the screen. */}
      <BoltCardAppSheet {...boltCardEntry.sheet} />
    </MigrationFrame>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  choices: { gap: 12 },
  push: { flexGrow: 1 },
  both: { flexDirection: "row", alignItems: "center", gap: 2 },
  plus: { ...sans(700), fontSize: 11, color: colors.text.tertiary }
}));
