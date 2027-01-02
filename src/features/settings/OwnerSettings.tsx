import { useRouter, type Href } from "expo-router";
import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View, type ScrollViewInstance, type ViewInstance } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Tabs } from "@/components/ui/Tabs";
import { useThemePreferenceChoice } from "@/features/appearance/theme-preference";
import { DockScrollView } from "@/features/navigation/dock-area";
import { useHeaderNavigation } from "@/features/navigation/header-navigation";
import { SavedMembershipsBlock } from "@/features/profiles/SavedMemberships";
import { ShownProfileCard } from "@/features/profiles/ShownProfileCard";
import { PromotionRubric } from "@/features/promotion/PromotionSettings";
import { SupportPanel } from "@/features/support/SupportSettings";
import { PosFrame } from "@/features/terminal/PosFrame";
import { PrintingRubric, usePrintingSummary } from "@/features/receipt/PrintingSettings";
import { usePosProfile } from "@/features/terminal/pos";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { gutter, space } from "@/theme";

import { useAmountUnitChoice } from "./amount-unit";
import {
  AccountActions,
  AddressRubric,
  BillingRubric,
  ChargingRubric,
  DisplayRubric,
  IdentityRubric,
  LogoutButton,
  MerchantProfileBlock,
  NetworkRubric,
  PayoutsRubric,
  SecurityRubric,
  rubricSummary,
  type OwnerRubric
} from "./OwnerRubrics";
import {
  DesktopPage,
  MobileFooter,
  PHONE_COLUMN,
  SettingsEntries,
  TabPanel,
  useLanguageTag
} from "./parts";
import { RUBRIC_ICONS, RUBRIC_LABELS, SECTION_LABELS, type RubricSection } from "./rubrics";
import { SettingFocusProvider, useTabLink } from "./search/focus";
import { ownerAudience } from "./search/settings-index";
import {
  PhoneSettingsSearch,
  useDesktopResult,
  useDesktopSettingsSearch,
  useFocusRequest,
  usePhoneResult,
  useSettingsSearch
} from "./search/SettingsSearch";

/** Where a rubric's row leads on a phone: its page. */
const RUBRIC_PAGES: Record<OwnerRubric, Href> = {
  identity: "/settings/identity",
  address: "/settings/address",
  billing: "/settings/billing",
  promotion: "/settings/promotion",
  display: "/settings/display",
  charging: "/settings/charging",
  printing: "/settings/printing",
  payouts: "/settings/payouts",
  network: "/settings/network",
  security: "/settings/security",
  help: "/settings/help",
  account: "/settings/account"
};

/**
 * The rubrics of a merchant's account, and the app's only (`appOnly`): a card holder's (no
 * business: OwnerRubrics.tsx, its "Security" its recovery phrase and its check only), or a
 * merchant's from one of its cards' profiles (its business's in its own profile). "Promotion" is a
 * merchant's, unlocked only (LockedSettings.tsx).
 */
export function ownerRubrics(appOnly: boolean): OwnerRubric[] {
  return appOnly
    ? ["display", "network", "security", "help", "account"]
    : [
        "identity",
        "address",
        "billing",
        "promotion",
        "display",
        "charging",
        "printing",
        "payouts",
        "network",
        "security",
        "help",
        "account"
      ];
}

/** A theme of a phone's "Settings": its rubrics, in the order of their rows. */
export type OwnerSection = { key: RubricSection; rubrics: readonly OwnerRubric[] };

/**
 * The rubrics of a phone's "Settings", grouped by theme: the business, what it takes and pays
 * out, then the app's ("Account", which holds the deletion of the account, before "Help", last).
 * The app's only (`appOnly`: a card holder's, a card's profile's), without a business nor
 * payments. Every rubric of `ownerRubrics`, once.
 */
export function ownerSections(appOnly: boolean): readonly OwnerSection[] {
  const app: OwnerRubric[] = ["display", "network", "security", "account", "help"];
  return appOnly
    ? [{ key: "app", rubrics: app }]
    : [
        { key: "business", rubrics: ["identity", "address", "billing", "promotion"] },
        { key: "payments", rubrics: ["charging", "printing", "payouts"] },
        { key: "app", rubrics: app }
      ];
}

/**
 * "Settings" of the owner. A computer: tabs, each a rubric's settings in a column. A phone: the
 * profile shown first (ShownProfileCard, which opens the profiles' list), then the
 * rubrics as rows grouped by theme (ownerSections), each opening its page ("Account" too, the
 * deletion of the account in it), then "Log out" at the bottom. A computer has "Log out" at the
 * title's right. The rubrics themselves are OwnerRubrics.tsx. `card`: a merchant's from one of
 * its cards' profiles, the app's rubrics only, as the merchant's. `tab`: the computer's tab shown
 * (null: the first), kept by SettingsScreen.
 */
export function OwnerSettings({
  settings,
  cardHolder = false,
  card = false,
  tab,
  onTab
}: {
  settings: MerchantSettings;
  cardHolder?: boolean;
  card?: boolean;
  tab: OwnerRubric | null;
  onTab: (tab: OwnerRubric) => void;
}) {
  const desktop = useIsDesktop();
  return desktop ? (
    <OwnerDesktop
      settings={settings}
      cardHolder={cardHolder}
      card={card}
      chosen={tab}
      onTab={onTab}
    />
  ) : (
    <OwnerHub settings={settings} cardHolder={cardHolder} card={card} />
  );
}

function OwnerDesktop({
  settings,
  cardHolder,
  card,
  chosen,
  onTab
}: {
  settings: MerchantSettings;
  cardHolder: boolean;
  card: boolean;
  chosen: OwnerRubric | null;
  onTab: (tab: OwnerRubric) => void;
}) {
  const { t } = useTranslation();
  const { profile } = usePosProfile();
  const rubrics = ownerRubrics(cardHolder || card);
  // A card holder who became a merchant, a card's profile left for the business's or the other
  // way round: its first tab, not one it no longer has.
  const tab = chosen !== null && rubrics.includes(chosen) ? chosen : rubrics[0];
  const search = useSettingsSearch(ownerAudience(cardHolder, card), settings, profile);
  const [focus, request] = useFocusRequest();
  const select = useDesktopResult(
    settings,
    (rubric) => {
      if (rubric !== "profile") onTab(rubric);
    },
    request
  );
  // "Try it" of a feature preview, or any link to a phone's page of a setting.
  useTabLink(rubrics, (rubric, anchor) => {
    search.setQuery("");
    onTab(rubric);
    request(anchor && { kind: "anchor", anchor });
  });
  const { field, menu } = useDesktopSettingsSearch({ search, onSelect: select });
  return (
    <DesktopPage
      title={t("settings.title")}
      search={field}
      // Where the till's "Unlock" is, whatever the tab.
      aside={<LogoutButton cardHolder={cardHolder} />}
      overlay={menu}
      focus={focus}
      tabs={
        <Tabs
          items={rubrics.map((rubric) => ({
            value: rubric,
            label: t(RUBRIC_LABELS[rubric]),
            icon: RUBRIC_ICONS[rubric],
            testID: `settings-tab-${rubric}`
          }))}
          value={tab}
          onChange={(rubric) => {
            // A tab chosen ends the search, and what a result lit.
            search.setQuery("");
            request(null);
            onTab(rubric);
          }}
          label={t("settings.title")}
          testID="settings-tabs"
        />
      }
      testID="settings"
    >
      <TabPanel label={t(RUBRIC_LABELS[tab])} testID={`settings-panel-${tab}`}>
        <RubricContent rubric={tab} settings={settings} cardHolder={cardHolder} />
      </TabPanel>
    </DesktopPage>
  );
}

/** A rubric's settings: a computer's tab, a phone's page (RubricScreen.tsx). */
export function RubricContent({
  rubric,
  settings,
  cardHolder
}: {
  rubric: OwnerRubric;
  settings: MerchantSettings;
  cardHolder: boolean;
}) {
  const desktop = useIsDesktop();
  switch (rubric) {
    case "identity":
      return <IdentityRubric settings={settings} />;
    case "address":
      return <AddressRubric settings={settings} />;
    case "billing":
      return <BillingRubric settings={settings} />;
    case "promotion":
      return <PromotionRubric settings={settings} />;
    case "display":
      return (
        <>
          {/* A card holder's: on a phone, "Create my merchant profile" tops the cards instead. */}
          {desktop && cardHolder ? <MerchantProfileBlock /> : null}
          <DisplayRubric settings={settings} cardHolder={cardHolder} />
        </>
      );
    case "charging":
      return <ChargingRubric settings={settings} />;
    case "printing":
      return <PrintingRubric />;
    case "payouts":
      return <PayoutsRubric settings={settings} />;
    case "network":
      return <NetworkRubric settings={settings} cardHolder={cardHolder} />;
    case "security":
      return <SecurityRubric cardHolder={cardHolder} />;
    case "help":
      return <SupportPanel />;
    case "account":
      return (
        <>
          {/* The employee's profiles kept with the account (a phone shows them on "Settings"). */}
          {desktop ? <SavedMembershipsBlock settings={settings} /> : null}
          <AccountActions cardHolder={cardHolder} />
        </>
      );
  }
}

function OwnerHub({
  settings,
  cardHolder,
  card
}: {
  settings: MerchantSettings;
  cardHolder: boolean;
  card: boolean;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const { profile } = usePosProfile();
  const search = useSettingsSearch(ownerAudience(cardHolder, card), settings, profile);
  const [focus, request] = useFocusRequest();
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<ViewInstance>(null);
  // "Create my merchant profile", "Log out": on this screen, the search emptied.
  const select = usePhoneResult(settings, (anchor) => {
    search.setQuery("");
    request({ kind: "anchor", anchor });
  });
  const languageTag = useLanguageTag();
  // A card's phone, without a dock: back to "Cards" from the header.
  const headerNavigation = useHeaderNavigation();
  const theme = useThemePreferenceChoice();
  const amountUnit = useAmountUnitChoice();
  const printing = usePrintingSummary();
  const groups = ownerSections(cardHolder || card).map(({ key, rubrics }) => ({
    key,
    label: t(SECTION_LABELS[key]),
    entries: rubrics.map((rubric) => ({
      key: rubric,
      title: t(RUBRIC_LABELS[rubric]),
      summary: rubricSummary(t, rubric, settings, languageTag, {
        cardHolder,
        theme,
        amountUnit,
        printing
      }),
      icon: RUBRIC_ICONS[rubric],
      onPress: () => router.push(RUBRIC_PAGES[rubric]),
      testID: `settings-card-${rubric}`
    }))
  }));
  return (
    // The gutter inside the scroll view: a block's glow spreads beyond its edges uncut.
    <PosFrame title={t("settings.title")} leading={headerNavigation?.cards} flush="mobile">
      <SettingFocusProvider focus={focus} scroll={scroll} content={content}>
        <DockScrollView
          ref={scroll}
          style={styles.scroll}
          contentContainerStyle={styles.body}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          testID="settings"
        >
          <View ref={content} collapsable={false} style={styles.column}>
            {search.searching ? null : <ShownProfileCard />}
            <PhoneSettingsSearch search={search} onSelect={select} onSearch={() => request(null)}>
              {cardHolder ? <MerchantProfileBlock /> : null}
              <SettingsEntries
                groups={groups.filter((group) => group.key !== "app")}
                titled={groups.length > 1}
              />
              {/* The employee's profiles kept with the account, before the app's rubrics. */}
              <SavedMembershipsBlock settings={settings} />
              <SettingsEntries
                groups={groups.filter((group) => group.key === "app")}
                titled={groups.length > 1}
              />
              <View style={styles.push} />
              <MobileFooter>
                <LogoutButton cardHolder={cardHolder} />
              </MobileFooter>
            </PhoneSettingsSearch>
          </View>
        </DockScrollView>
      </SettingFocusProvider>
    </PosFrame>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  body: { flexGrow: 1, paddingTop: space[3], paddingBottom: space[6], paddingHorizontal: gutter },
  column: { ...PHONE_COLUMN, flexGrow: 1, gap: 26 },
  push: { flexGrow: 1 }
});
