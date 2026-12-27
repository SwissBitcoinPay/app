import { Redirect, useFocusEffect, useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Platform, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { openExternal } from "@/components/ui/external-link";
import { ExternalLink } from "@/components/ui/ExternalLink";
import { Fold } from "@/components/ui/Fold";
import { Lead } from "@/components/ui/Heading";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { StatusPill } from "@/components/ui/StatusPill";
import { Switch } from "@/components/ui/Switch";
import { Text } from "@/components/ui/Text";
import { INTERAC_COUNTRIES, STRIPE_API_KEYS_URL } from "@/config/tap-to-pay";
import { useUnlocked } from "@/features/navigation/lock";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import {
  changeBankCardLinks,
  changeBankCardTeam,
  disconnectBankCard
} from "@/features/settings/account-settings";
import {
  SettingsCard,
  SettingsGroup,
  SettingsPage,
  SettingsRow,
  useLanguageTag,
  useSettingsFailure,
  useSettingsSaved
} from "@/features/settings/parts";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import { usePosProfile } from "@/features/terminal/pos";
import { canProgramCards, hasNfc, openNfcSettings } from "@/lib/card/nfc-session";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { isTestKey, maskStripeKey } from "@/lib/tap-to-pay/key";
import type { BankCardSetting } from "@/lib/tap-to-pay/link";
import {
  askLocation,
  locationAccess,
  openLocationSettings,
  type LocationAccess
} from "@/lib/tap-to-pay/location";
import {
  prepareReader,
  tapToPayUnavailable,
  type BankCardFailure,
  type ReaderState,
  type TapToPayUnavailable
} from "@/lib/tap-to-pay/terminal";
import { hasTapToPayEducation, showTapToPayEducation } from "@/lib/tap-to-pay/education";
import { expectSystemUi, openSystemSettings } from "@/lib/system-ui";
import { StripeApiError, checkPaymentLinksAccess } from "@/lib/tap-to-pay/stripe-api";
import { isCardHolderProfile, isMemberProfile } from "@/lib/terminal/model";
import { makeStyles, proseLineHeight, sans, space, type, useTheme } from "@/theme";

import { failureMessage, withConfigurationProgress } from "./BankCardParts";
import { NumberedStep } from "./BankCardSteps";
import { setLinkDraft, takeKeyReplaced } from "./link-draft";
import { useDeviceRefusal, useReaderState } from "./reader-state";
import { testBankCardSalesRecorded } from "./sale-record";
import { logStripeFailure, stripeErrorMessage } from "./stripe-failure";
import { useBackToSale } from "./useBankCardSetup";

/*
 * "Settings › Payments › Bank card", the owner's: whether this phone takes bank cards, and the
 * Stripe link of the account. Each check is a row ("This phone": compatible, contactless on; "Stripe
 * account": the key, the location, the phone's position), ticked once proven, with its fix in place
 * otherwise; the pill above sums them up. Linked, the switches of the payment links and of the
 * employees' phones, "Replace the key" and "Disconnect Stripe". The link is the account's
 * (linkBankCard): every device of the owner follows it, and the employees' while the switch is on. A
 * device that cannot take bank cards (the web app, Android before 13, a build without Stripe's SDK)
 * says why, with no action; an iPad, or an iPhone build without Apple's entitlement, has no such row
 * nor page.
 */

/** Whether this device opens the settings of bank cards: not an iPad, not an iPhone build without. */
export function bankCardSettingsShown(reason: TapToPayUnavailable | null): boolean {
  return reason !== "ipad" && reason !== "iosNotEnabled";
}

/**
 * The row of "Payments" that opens "Bank card": its state in its caption, "Ready" only once this
 * device's reader is, "Unavailable on this phone" once Stripe refused it. The web app's says where
 * it is offered, without opening anything; none on an iPad nor an iPhone build without.
 */
export function BankCardSettingsRow({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const router = useRouter();
  const reader = useReaderState();
  const refusal = useDeviceRefusal();
  const unavailable = tapToPayUnavailable();
  if (!bankCardSettingsShown(unavailable)) return null;
  const link = settings.bankCard;
  const caption =
    unavailable === "web"
      ? t("bankCard.settings.rowWeb")
      : unavailable !== null
        ? t("bankCard.settings.rowUnavailable")
        : link === null
          ? t("bankCard.settings.rowNotLinked")
          : refusal !== null
            ? t("bankCard.settings.rowDeviceRefused")
            : t(
                isTestKey(link.key)
                  ? "bankCard.settings.rowTest"
                  : reader.status === "ready"
                    ? "bankCard.settings.rowReady"
                    : "bankCard.settings.rowLinked",
                { location: link.locationName }
              );
  return (
    <SettingsRow
      icon="credit-card"
      label={t("bankCard.settings.row")}
      caption={caption}
      onPress={unavailable === "web" ? undefined : () => router.push("/settings/bank-card")}
      wrap
      testID="bank-card-row"
    />
  );
}

export function BankCardScreen() {
  const { profile } = usePosProfile();
  const settings = useAccountSettings();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  const unavailable = tapToPayUnavailable();
  if (
    isMemberProfile(profile) ||
    isCardHolderProfile(profile) ||
    !unlocked ||
    !settings ||
    settings.signUp !== "done" ||
    !bankCardSettingsShown(unavailable)
  ) {
    return <Redirect href="/settings" />;
  }
  return <BankCardOverview settings={settings} unavailable={unavailable} />;
}

/** The phone's own checks: contactless on (Android), the position allowed (Android). */
type DeviceChecks = {
  /** Null: not told yet, or no such setting (iPhone). */
  nfc: "on" | "off" | null;
  /** Null: not told yet, or asked by Stripe's SDK itself (iPhone). */
  position: LocationAccess | null;
};

/** Read when the page shows and each time the app comes back (from the system's settings). */
function useDeviceChecks(): DeviceChecks & { refresh: () => void } {
  const [checks, setChecks] = useState<DeviceChecks>({ nfc: null, position: null });
  const refresh = useCallback(() => {
    if (Platform.OS !== "android") return;
    void Promise.all([
      hasNfc().then(async (present) => (present && (await canProgramCards()) ? "on" : "off")),
      locationAccess()
    ]).then(([nfc, position]) => setChecks({ nfc, position }));
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") refresh();
    });
    return () => subscription.remove();
  }, [refresh]);
  return { ...checks, refresh };
}

/** "Android 15", "iOS 18.2": the system this phone runs. */
function systemOf(): { system: string; version: string } {
  if (Platform.OS === "android") {
    const release = (Platform.constants as { Release?: unknown }).Release;
    return { system: "Android", version: typeof release === "string" ? release : "" };
  }
  return { system: "iOS", version: String(Platform.Version) };
}

type Summary =
  | { kind: "unavailable" }
  /** Stripe refuses this phone for good (isDeviceRefusal): never one more point to fix. */
  | { kind: "refused" }
  | { kind: "notReady"; done: number; total: number }
  | { kind: "toFix"; count: number }
  | { kind: "checking" }
  | { kind: "test" }
  | { kind: "ready" };

function summaryOf(
  link: BankCardSetting | null,
  unavailable: TapToPayUnavailable | null,
  checks: DeviceChecks,
  reader: ReaderState,
  refusal: BankCardFailure | null
): Summary {
  if (unavailable !== null) return { kind: "unavailable" };
  const android = Platform.OS === "android";
  if (!link) {
    // Compatible, contactless (Android), the key, the location, the position (Android).
    const total = android ? 5 : 3;
    const done = 1 + (checks.nfc === "on" ? 1 : 0);
    return { kind: "notReady", done, total };
  }
  if (refusal !== null) return { kind: "refused" };
  const toFix =
    (checks.nfc === "off" ? 1 : 0) +
    (checks.position !== null && checks.position !== "granted" ? 1 : 0) +
    (readerIssue(reader, checks) !== null ? 1 : 0);
  if (toFix > 0) return { kind: "toFix", count: toFix };
  // Ready only once the reader connected: idle (not prepared yet) proves nothing.
  if (reader.status !== "ready") return { kind: "checking" };
  return isTestKey(link.key) ? { kind: "test" } : { kind: "ready" };
}

/**
 * What the reader's row tells of its failure: the phone's location off ("locationOff": Stripe's
 * LOCATION_SERVICES_DISABLED while the position is allowed on Android, where only the location
 * switched off in the system remains; on iPhone, where Stripe's SDK asks for the position itself,
 * either), another failure ("failed", with its retry), or nothing (null) when a row of the phone
 * already tells it (contactless off, the position refused) or its check is not read yet.
 */
function readerIssue(reader: ReaderState, checks: DeviceChecks): "locationOff" | "failed" | null {
  if (reader.status !== "failed") return null;
  const android = Platform.OS === "android";
  switch (reader.reason) {
    case "location":
      return !android || checks.position === "granted" ? "locationOff" : null;
    case "nfcOff":
      return !android || checks.nfc === "on" ? "failed" : null;
    default:
      return "failed";
  }
}

function SummaryPill({ summary }: { summary: Summary }) {
  const { t } = useTranslation();
  switch (summary.kind) {
    case "unavailable":
      return (
        <StatusPill state="expired" sign="pulse" label={t("bankCard.settings.pill.unavailable")} />
      );
    case "refused":
      return (
        <StatusPill state="expired" sign="ban" label={t("bankCard.settings.pill.deviceRefused")} />
      );
    case "notReady":
      return (
        <StatusPill
          state="open"
          sign="pulse"
          label={t("bankCard.settings.pill.notReady", {
            done: summary.done,
            total: summary.total
          })}
        />
      );
    case "toFix":
      return (
        <StatusPill
          state="underpaid"
          sign="pulse"
          label={t("bankCard.settings.pill.toFix", { count: summary.count })}
        />
      );
    case "checking":
      return (
        <StatusPill state="open" sign="spinner" label={t("bankCard.settings.pill.checking")} />
      );
    case "test":
      return <StatusPill state="underpaid" sign="pulse" label={t("bankCard.settings.pill.test")} />;
    case "ready":
      return <StatusPill state="settled" sign="pulse" label={t("bankCard.settings.pill.ready")} />;
  }
}

/** A check proven (a green tick), or still to come (a dashed ring). */
function CheckMark({ done, testID }: { done: boolean; testID?: string }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return done ? (
    <View testID={testID && `${testID}-done`}>
      <Icon name="circle-check" size={20} color={colors.success.solid} />
    </View>
  ) : (
    <View style={styles.pending} testID={testID && `${testID}-pending`} />
  );
}

function BankCardOverview({
  settings,
  unavailable
}: {
  settings: MerchantSettings;
  unavailable: TapToPayUnavailable | null;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const router = useRouter();
  const saved = useSettingsSaved();
  const fail = useSettingsFailure();
  const checks = useDeviceChecks();
  const reader = useReaderState();
  const refusal = useDeviceRefusal();
  // A refusal known as the page opens shows at once; one told meanwhile folds in.
  const [refusedAtOpen] = useState(refusal !== null);
  const languageTag = useLanguageTag();
  const back = useBackToSale();
  const link = settings.bankCard;
  const [team, setTeam] = useState<boolean | null>(null);
  const [disconnecting, setDisconnecting] = useState<"asking" | "working" | null>(null);
  const [replaced, setReplaced] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (takeKeyReplaced()) setReplaced(true);
    }, [])
  );
  const android = Platform.OS === "android";
  const summary = summaryOf(link, unavailable, checks, reader, refusal);
  const { system, version } = systemOf();

  const openKeyStep = (replace: boolean) => {
    setLinkDraft(null);
    router.push(replace ? "/settings/bank-card/key?replace=1" : "/settings/bank-card/key");
  };
  const openLocationStep = () => {
    if (!link) return;
    setLinkDraft({ key: link.key, locations: null, replacing: false });
    router.push("/settings/bank-card/location");
  };
  const allowPosition = async () => {
    const access = await askLocation();
    checks.refresh();
    if (access === "granted") void prepareReader();
    // Refused for good: only the system's settings of the app give it back.
    else if (access === "blocked") void openSystemSettings();
  };
  const toggleTeam = (value: boolean) => {
    setTeam(value);
    changeBankCardTeam(value)
      .catch((error: unknown) => fail(error, "settings-bank-card"))
      .finally(() => setTeam(null));
  };
  const disconnect = () => {
    setDisconnecting("working");
    disconnectBankCard().then(
      () => {
        setDisconnecting(null);
        saved("settings-bank-card", t("bankCard.settings.disconnected"));
      },
      (error: unknown) => {
        setDisconnecting(null);
        fail(error, "settings-bank-card");
      }
    );
  };

  if (unavailable !== null) {
    return (
      <SettingsPage title={t("bankCard.settings.title")} onBack={back} testID="bank-card-page">
        <Header summary={summary} lead={unavailableLead(unavailable, t)} />
        {unavailable === "web" ? null : (
          <SettingsGroup label={t("bankCard.settings.phone")}>
            <SettingsRow
              icon="mobile-screen-button"
              label={t(
                unavailable === "androidVersion"
                  ? "bankCard.settings.phone"
                  : "bankCard.settings.unavailable.version"
              )}
              caption={
                unavailable === "androidVersion"
                  ? t("bankCard.settings.compatibleCaption", { system, version })
                  : t("bankCard.settings.rowUnavailable")
              }
              captionWarning
              separated={android}
              wrap
              testID="bank-card-version"
            />
            {android ? <NfcRow nfc={checks.nfc} /> : null}
          </SettingsGroup>
        )}
        <Text style={styles.note} testID="bank-card-unavailable-hint">
          {unavailableHint(unavailable, t)}
        </Text>
      </SettingsPage>
    );
  }

  const owner = true;
  const issue = readerIssue(reader, checks);
  // The reader is prepared again at each return to the foreground (TapToPayHost): back from the
  // system's settings, a failure fixed there leaves this row. A refusal for good has no retry: a
  // phone Stripe takes again becomes ready by itself.
  const readerRow =
    link && refusal !== null ? (
      <SettingsRow
        icon="credit-card"
        label={t("bankCard.settings.reader")}
        caption={t("bankCard.settings.readerRefused")}
        captionWarning
        wrap
        testID="bank-card-reader"
      />
    ) : link && reader.status === "preparing" ? (
      <SettingsRow
        icon="credit-card"
        label={t("bankCard.settings.reader")}
        caption={withConfigurationProgress(
          t("bankCard.settings.readerPreparing"),
          reader.progress,
          languageTag
        )}
        trailing={<Spinner size={18} />}
        wrap
        testID="bank-card-reader"
      />
    ) : link && issue === "locationOff" ? (
      <SettingsRow
        icon="credit-card"
        label={t("bankCard.settings.reader")}
        caption={t(
          android ? "bankCard.settings.readerLocationOff" : "bankCard.settings.readerLocationOffIos"
        )}
        captionWarning
        value={t(
          android
            ? "bankCard.settings.readerLocationAction"
            : "bankCard.settings.readerSettingsAction"
        )}
        onPress={() => void openLocationSettings()}
        wrap
        testID="bank-card-reader"
      />
    ) : link && issue === "failed" && reader.status === "failed" ? (
      <SettingsRow
        icon="credit-card"
        label={t("bankCard.settings.reader")}
        caption={failureMessage(reader.reason, owner, t)}
        captionWarning
        value={t("bankCard.settings.readerRetry")}
        onPress={() => void prepareReader()}
        wrap
        testID="bank-card-reader"
      />
    ) : null;

  return (
    <SettingsPage title={t("bankCard.settings.title")} onBack={back} testID="bank-card-page">
      <Header summary={summary} lead={t("bankCard.settings.lead")} />
      {link && refusal !== null ? (
        <Fold open enter={!refusedAtOpen}>
          <Callout tone="error" rich alert testID="bank-card-refused">
            {`${failureMessage(refusal, owner, t)}\n${t("bankCard.settings.deviceRefusedHint")}`}
          </Callout>
        </Fold>
      ) : null}
      {link && isTestKey(link.key) && !testBankCardSalesRecorded() ? (
        <Callout tone="warning" testID="bank-card-test">
          {t("bankCard.settings.testCallout")}
        </Callout>
      ) : null}
      {replaced ? (
        <Callout
          tone="success"
          title={t("bankCard.settings.keyStep.replaced")}
          action={
            <ExternalLink
              label={t("bankCard.settings.keyStep.oldKeys")}
              url={STRIPE_API_KEYS_URL}
              testID="bank-card-old-keys"
            />
          }
          testID="bank-card-replaced"
        >
          {t("bankCard.settings.keyStep.replacedBody")}
        </Callout>
      ) : null}

      <SettingsGroup label={t("bankCard.settings.phone")}>
        <SettingsRow
          icon="mobile-screen-button"
          label={t("bankCard.settings.systemVersion", { system })}
          caption={t(
            link
              ? "bankCard.settings.compatibleCaption"
              : "bankCard.settings.compatibleCaptionNotLinked",
            { system, version }
          )}
          trailing={refusal === null ? <CheckMark done testID="bank-card-compatible" /> : undefined}
          separated={android || readerRow !== null}
          wrap
          testID="bank-card-compatible"
        />
        {android ? <NfcRow nfc={checks.nfc} separated={readerRow !== null} /> : null}
        {readerRow}
      </SettingsGroup>

      <SettingsGroup label={t("bankCard.settings.account")}>
        <SettingsRow
          icon="key"
          label={t("bankCard.settings.key")}
          caption={link ? maskStripeKey(link.key) : t("bankCard.settings.keyCaption")}
          value={link ? undefined : t("bankCard.settings.keyAction")}
          trailing={link ? <CheckMark done testID="bank-card-key" /> : undefined}
          onPress={link ? undefined : () => openKeyStep(false)}
          separated
          wrap
          testID="bank-card-key"
        />
        <SettingsRow
          icon="store"
          label={t("bankCard.settings.location")}
          caption={link ? link.locationName : t("bankCard.settings.locationLocked")}
          trailing={
            link ? <CheckMark done testID="bank-card-location" /> : <CheckMark done={false} />
          }
          locked={!link}
          onPress={link ? openLocationStep : undefined}
          separated={android}
          wrap
          testID="bank-card-location"
        />
        {android ? (
          <PositionRow
            linked={link !== null}
            position={checks.position}
            onAllow={() => void allowPosition()}
          />
        ) : null}
      </SettingsGroup>

      {link ? (
        <>
          {INTERAC_COUNTRIES.includes(link.country) ? (
            <Text style={styles.note} testID="bank-card-canada">
              {t("bankCard.settings.canada")}
            </Text>
          ) : null}
          {Platform.OS === "ios" && hasTapToPayEducation() ? (
            <SettingsCard>
              <SettingsRow
                icon="circle-info"
                label={t("bankCard.settings.education")}
                caption={t("bankCard.settings.educationCaption")}
                onPress={() => void showTapToPayEducation()}
                wrap
                testID="bank-card-education"
              />
            </SettingsCard>
          ) : null}
          <PaymentLinksGroup link={link} on={settings.bankCardLinks} />
          <SettingsGroup label={t("bankCard.settings.team")}>
            <SettingsRow
              icon="users"
              label={t("bankCard.settings.teamSwitch")}
              caption={t("bankCard.settings.teamCaption")}
              trailing={
                <Switch
                  value={team ?? link.team}
                  onValueChange={toggleTeam}
                  label={t("bankCard.settings.teamSwitch")}
                  loading={team !== null}
                  testID="bank-card-team-switch"
                />
              }
              wrap
              testID="bank-card-team"
            />
          </SettingsGroup>
          <SettingsCard>
            <SettingsRow
              icon="arrows-rotate"
              label={t("bankCard.settings.replaceKey")}
              onPress={() => openKeyStep(true)}
              separated
              testID="bank-card-replace"
            />
            <SettingsRow
              icon="link-slash"
              label={t("bankCard.settings.disconnect")}
              onPress={() => setDisconnecting("asking")}
              danger
              testID="bank-card-disconnect"
            />
          </SettingsCard>
          <ConfirmDialog
            visible={disconnecting !== null}
            title={t("bankCard.settings.disconnectTitle")}
            body={t("bankCard.settings.disconnectBody")}
            confirmLabel={t("bankCard.settings.disconnect")}
            cancelLabel={t("common.cancel")}
            onConfirm={disconnect}
            working={disconnecting === "working"}
            onCancel={() => setDisconnecting(null)}
            testID="bank-card-disconnect-dialog"
            confirmTestID="bank-card-disconnect-confirm"
          />
        </>
      ) : (
        <Button variant="primary" onPress={() => openKeyStep(false)} testID="bank-card-link">
          {t("bankCard.settings.link")}
        </Button>
      )}
    </SettingsPage>
  );
}

/**
 * "Bank card on payment links": turned on once Stripe says the key may make Payment Links, else
 * the steps that add the permission to that same key, and "Check", which turns it on. A key of
 * Stripe's test mode adds no card to a link of the production app: said in its caption.
 */
function PaymentLinksGroup({ link, on }: { link: BankCardSetting; on: boolean }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const { notify } = useNotifications();
  const fail = useSettingsFailure();
  // What the switch goes to, while Stripe is asked and the setting saved.
  const [next, setNext] = useState<boolean | null>(null);
  const [permissionMissing, setPermissionMissing] = useState(false);
  const change = async (value: boolean) => {
    setNext(value);
    try {
      if (value) await checkPaymentLinksAccess({ key: link.key });
      setPermissionMissing(false);
      await changeBankCardLinks(value);
    } catch (error) {
      if (!(error instanceof StripeApiError)) {
        fail(error, "settings-bank-card");
      } else if (error.code === "permission") {
        setPermissionMissing(true);
      } else {
        logStripeFailure("Checking the payment links' permission failed", error);
        const offline = error.code === "network";
        notify({
          tone: "error",
          title: t(
            offline ? "bankCard.settings.linksOfflineTitle" : "bankCard.settings.linksFailedTitle"
          ),
          body: offline ? t("bankCard.settings.linksOffline") : stripeErrorMessage(error, t),
          key: "settings-bank-card"
        });
      }
    } finally {
      setNext(null);
    }
  };
  const openKeys = () => {
    // The browser over the app, which the merchant comes back from with the permission added.
    expectSystemUi();
    openExternal(STRIPE_API_KEYS_URL);
  };
  return (
    <View style={styles.links}>
      <SettingsGroup label={t("bankCard.settings.links")}>
        <SettingsRow
          icon="link"
          label={t("bankCard.settings.linksSwitch")}
          caption={t(
            isTestKey(link.key) && !testBankCardSalesRecorded()
              ? "bankCard.settings.linksCaptionTest"
              : "bankCard.settings.linksCaption"
          )}
          trailing={
            <Switch
              value={next ?? on}
              onValueChange={(value) => void change(value)}
              label={t("bankCard.settings.linksSwitch")}
              loading={next !== null}
              testID="bank-card-links-switch"
            />
          }
          wrap
          testID="bank-card-links"
        />
      </SettingsGroup>
      {permissionMissing ? (
        <>
          <Callout
            tone="warning"
            title={t("bankCard.settings.linksPermission.title")}
            testID="bank-card-links-permission"
          >
            {t("bankCard.settings.linksPermission.body")}
          </Callout>
          <SettingsCard>
            <View style={styles.linksSteps}>
              <NumberedStep number={1} title={t("bankCard.settings.linksPermission.open")}>
                <Button
                  variant="secondary"
                  size="sm"
                  fullWidth={false}
                  accessory={(color) => (
                    <Icon name="arrow-up-right-from-square" size={13} color={color} />
                  )}
                  onPress={openKeys}
                  testID="bank-card-links-keys"
                >
                  {t("bankCard.settings.keyStep.open")}
                </Button>
              </NumberedStep>
              <NumberedStep
                number={2}
                title={t("bankCard.settings.linksPermission.edit")}
                caption={t("bankCard.settings.linksPermission.editCaption")}
              />
              <NumberedStep
                number={3}
                title={t("bankCard.settings.linksPermission.grant")}
                caption={t("bankCard.settings.linksPermission.grantCaption")}
              />
              <Button
                variant="secondary"
                size="md"
                loading={next !== null}
                onPress={() => void change(true)}
                testID="bank-card-links-check"
              >
                {t("bankCard.settings.linksPermission.check")}
              </Button>
            </View>
          </SettingsCard>
        </>
      ) : null}
    </View>
  );
}

function Header({ summary, lead }: { summary: Summary; lead: string }) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <View style={styles.header} testID={`bank-card-summary-${summary.kind}`}>
      <View style={styles.pill}>
        <SummaryPill summary={summary} />
      </View>
      <Text accessibilityRole="header" style={styles.heading}>
        {t("bankCard.settings.heading")}
      </Text>
      <Lead>{lead}</Lead>
    </View>
  );
}

function NfcRow({ nfc, separated = false }: { nfc: "on" | "off" | null; separated?: boolean }) {
  const { t } = useTranslation();
  return nfc === "off" ? (
    <SettingsRow
      icon="credit-card"
      label={t("bankCard.settings.nfc")}
      caption={t("bankCard.settings.nfcOff")}
      captionWarning
      value={t("bankCard.settings.nfcAction")}
      onPress={() => void openNfcSettings()}
      separated={separated}
      wrap
      testID="bank-card-nfc"
    />
  ) : (
    <SettingsRow
      icon="credit-card"
      label={t("bankCard.settings.nfc")}
      caption={nfc === "on" ? t("bankCard.settings.nfcOn") : undefined}
      trailing={<CheckMark done={nfc === "on"} testID="bank-card-nfc" />}
      separated={separated}
      wrap
      testID="bank-card-nfc"
    />
  );
}

function PositionRow({
  linked,
  position,
  onAllow
}: {
  linked: boolean;
  position: LocationAccess | null;
  onAllow: () => void;
}) {
  const { t } = useTranslation();
  if (!linked) {
    return (
      <SettingsRow
        icon="map"
        label={t("bankCard.settings.position")}
        caption={t("bankCard.settings.positionCaption")}
        trailing={<CheckMark done={false} />}
        locked
        wrap
        testID="bank-card-position"
      />
    );
  }
  if (position === "granted" || position === null) {
    return (
      <SettingsRow
        icon="map"
        label={t("bankCard.settings.position")}
        caption={
          position === "granted"
            ? t("bankCard.settings.positionGranted")
            : t("bankCard.settings.positionCaption")
        }
        trailing={<CheckMark done={position === "granted"} testID="bank-card-position" />}
        wrap
        testID="bank-card-position"
      />
    );
  }
  return (
    <SettingsRow
      icon="map"
      label={t("bankCard.settings.position")}
      caption={t("bankCard.settings.positionDenied")}
      captionWarning
      value={t("bankCard.settings.positionAction")}
      onPress={onAllow}
      wrap
      testID="bank-card-position"
    />
  );
}

function unavailableLead(reason: TapToPayUnavailable, t: TFunction): string {
  switch (reason) {
    case "web":
      return t("bankCard.settings.unavailable.web");
    case "androidVersion":
      return t("bankCard.settings.unavailable.androidVersion");
    default:
      return t("bankCard.settings.unavailable.notInBuild");
  }
}

function unavailableHint(reason: TapToPayUnavailable, t: TFunction): string {
  switch (reason) {
    case "web":
      return t("bankCard.settings.unavailable.webHint");
    case "androidVersion":
      return t("bankCard.settings.unavailable.androidVersionHint");
    default:
      return t("bankCard.settings.unavailable.notInBuildHint");
  }
}

const useStyles = makeStyles(({ colors }) => ({
  header: { gap: space[4] },
  pill: { flexDirection: "row" },
  heading: {
    ...sans(700),
    fontSize: type.title,
    color: colors.text.primary
  },
  links: { gap: space[5] },
  linksSteps: { gap: space[6], padding: space[6] },
  pending: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.text.tertiary
  },
  note: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.caption,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  }
}));
