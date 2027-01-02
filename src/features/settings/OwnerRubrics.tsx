import { useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { CurrencyPicker } from "@/components/CurrencyPicker";
import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { StatusPill } from "@/components/ui/StatusPill";
import { Switch } from "@/components/ui/Switch";
import { Text } from "@/components/ui/Text";
import { standardVatRate } from "@/config/invoices";
import {
  REFERENCE_CURRENCIES,
  isPayoutCurrency,
  isReferenceCurrency
} from "@/config/payout-currencies";
import { InstallSetting } from "@/features/install/InstallSetting";
import {
  canRenameUnknownPasskey,
  renameUnknownAccountPasskey
} from "@/features/account/passkey-name";
import { useAppLockSwitch } from "@/features/app-lock/useAppLockSwitch";
import type { ThemePreference } from "@/features/appearance/theme-format";
import { feeFreeUntilText, feeRateText, feeStarted } from "@/features/fees/terms";
import { vatText } from "@/features/invoices/form";
import { vatLabel } from "@/features/invoices/format";
import { rememberImage, useImageUri } from "@/features/media/images";
import { pickSquareImage } from "@/features/media/pick-image";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { membershipsOnDevice, saveDeviceMemberships } from "@/features/profiles/memberships";
import { mtPelerinFeeRangeText } from "@/features/onboarding/SplitFees";
import { ReadOnlyRelays, useTestOnce } from "@/features/relays/RelaysEditor";
import { RelaysDialog } from "@/features/relays/RelaysPanel";
import { accountMtpAccess } from "@/features/sell/account-flow";
import { AutoSaleRow } from "@/features/sell/AutoSale";
import { BankCardSettingsRow, bankCardSettingsShown } from "@/features/tap-to-pay/BankCardScreen";
import { usePosProfile } from "@/features/terminal/pos";
import { useLightningMax } from "@/features/terminal/useLightningMax";
import { useWalletFormat } from "@/features/wallet/format";
import { formatIban } from "@/lib/iban";
import { isPlainHttp } from "@/lib/onchain/node";
import { parseVatRate } from "@/lib/invoice/amounts";
import { formatPercent } from "@/lib/locale/format";
import { logFailure } from "@/lib/log/log";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { tapToPayUnavailable } from "@/lib/tap-to-pay/terminal";
import { formatBtc } from "@/lib/terminal/amount";
import { isCardHolderProfile } from "@/lib/terminal/model";
import { currencyColors } from "@/theme/currency-colors";
import { makeStyles, palette, radius, sans, space, type } from "@/theme";

import {
  changeBusinessName,
  changeDisplayCurrency,
  changeLogo,
  changeOnchainPayments,
  changeOnchainTolerance,
  changeProductLookup,
  changeVatRate,
  SettingsError
} from "./account-settings";
import { useAccountRelaysSave, useIntegrationsRelaysNotice } from "./AccountRelaysScreen";
import { BitcoinNodeDialog } from "./BitcoinNodeScreen";
import { DomainBlock } from "./DomainSettings";
import { BusinessAddressSetting, BusinessNumbersSetting } from "./BusinessDetailsSettings";
import { saveAmountUnit, useAmountUnitChoice } from "./amount-unit";
import type { AmountUnit } from "./amount-unit-format";
import { DeleteAccount } from "./DeleteAccount";
import { FullLogoSetting } from "./FullLogoSetting";
import { LegacyFreezeSetting } from "@/features/migration/LegacyFreezeSetting";
import { LegacyHistorySetting } from "@/features/migration/LegacyHistorySetting";
import { NameField, SettingBlock, TextSetting } from "./fields";
import { PasskeyCheckSetting } from "./PasskeyCheckSetting";
import { SupportContactSetting } from "./SupportContactSetting";
import { ThemeSetting, themeSummary } from "./ThemeSetting";
import {
  AvatarBusy,
  SettingsCard,
  SettingsRow,
  useLanguageTag,
  useSettingsErrorMessage,
  useSettingsFailure,
  useSettingsSaved
} from "./parts";
import { payoutAccounts } from "./payout-accounts";
import { useOpenPayoutBank } from "./payout-draft";
import { SettingAnchor, useOpenOnRequest } from "./search/focus";
import { signOut } from "./sign-out";
import { parseToleranceText, toleranceLabel, toleranceText } from "./tolerance";

/*
 * The rubrics of the owner's "Settings": each one a tab on a computer, a page on a phone, the same
 * settings in both. Saved live: each change goes to the account at once
 * (account-settings.ts), then to this device's point of sale and to the employees' devices; a
 * notification says it is saved, or why not (the field back to the value before). Each field's
 * notifications replace each other only (their `key`).
 *
 * A merchant's business is in three rubrics: "Identity" (its name, its avatar and its logo),
 * "Address" and "Billing" (the reference currency, the default VAT, the company numbers); then
 * "Promotion", where it asks sattle.me to announce it (src/features/promotion/), which saves
 * nothing.
 *
 * A card holder's account has no business: neither its name, avatar and
 * logo, nor what takes payments and pays out, nor a recovery phrase (its words are the main
 * wallet's, which such an account never has: main-wallet.ts), nor the app's lock. It keeps the
 * display currency (its cards' amounts), the relays, "Help", the session and the deletion, and
 * gets "Create my merchant profile" (MerchantProfileBlock).
 */

export type OwnerRubric =
  | "identity"
  | "address"
  | "billing"
  | "promotion"
  | "display"
  | "charging"
  | "printing"
  | "payouts"
  | "network"
  | "security"
  | "help"
  | "account";

/** "CH93 … 5295 7": the IBAN's first group and its last two. */
export function shortIban(iban: string): string {
  const groups = formatIban(iban).split(" ");
  return groups.length <= 3 ? groups.join(" ") : `${groups[0]} … ${groups.slice(-2).join(" ")}`;
}

function currencyNameOf(t: TFunction, code: string): string {
  return isReferenceCurrency(code) ? t(`currencyNames.${code}`) : code;
}

/** What a rubric's row says of it on a phone ("Settings"): what it holds now. */
export function rubricSummary(
  t: TFunction,
  rubric: OwnerRubric,
  settings: MerchantSettings,
  languageTag: string,
  device: {
    cardHolder: boolean;
    theme: ThemePreference | null;
    amountUnit: AmountUnit | null;
    /** What prints its receipts (usePrintingSummary). */
    printing: string | undefined;
  }
): string | undefined {
  const percent = (value: number) => formatPercent(value, languageTag);
  switch (rubric) {
    case "identity":
      return settings.businessName;
    case "address": {
      // Its street and its town, as typed; nothing before a field of it is.
      const address = settings.businessAddress;
      const lines = address ? [address.street, address.city].filter((line) => line !== "") : [];
      return lines.length > 0 ? lines.join(", ") : undefined;
    }
    case "billing":
      // The default VAT: the account's, else its country's standard rate.
      return t("settings.rubrics.billingSummary", {
        currency: settings.displayCurrency,
        rate: vatLabel(settings.vatRate ?? standardVatRate(settings.detectedCountry), languageTag)
      });
    case "promotion":
      return t("settings.rubrics.promotionSummary");
    case "display": {
      // A card holder's: its display currency; a merchant's (whose currency is in "Billing"): its
      // device's "Theme", then what its lists write first ("Currency shown first").
      if (device.cardHolder) {
        return `${settings.displayCurrency} — ${currencyNameOf(t, settings.displayCurrency)}`;
      }
      const unit =
        device.amountUnit === null
          ? undefined
          : t("settings.amountUnit.summary", {
              unit:
                device.amountUnit === "fiat"
                  ? settings.displayCurrency
                  : t("settings.amountUnit.sats")
            });
      const parts = [themeSummary(t, device.theme), unit].filter(
        (part): part is string => part !== undefined
      );
      return parts.length > 0 ? parts.join(" · ") : undefined;
    }
    case "charging":
      return settings.onchainPayments
        ? t("settings.rubrics.chargingBoth")
        : t("settings.onchainSavedOff");
    case "printing":
      return device.printing;
    case "payouts":
      return settings.bitcoinPercent < 100
        ? t("settings.splitShort", {
            percent: percent(100 - settings.bitcoinPercent),
            currency: settings.payoutCurrency
          })
        : t("settings.allBitcoin");
    case "network":
      return t("settings.relaysCount", { count: settings.relays.length });
    case "security":
      return t("settings.recovery.title");
    case "help":
      return t("settings.support.contact");
    case "account":
      // What it holds: the deletion of the account, the screen's one way to it.
      return t("settings.delete.section");
  }
}

/** The display currency: its field, its list, the loader while a choice is saved. */
function CurrencySetting({
  settings,
  cardHolder
}: {
  settings: MerchantSettings;
  cardHolder: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const [picking, setPicking] = useState(false);
  // The currency being saved: its field waits.
  const [saving, setSaving] = useState(false);
  const pick = (code: string) => {
    // The same currency: nothing to save.
    if (code === settings.displayCurrency) return;
    setSaving(true);
    changeDisplayCurrency(code)
      .then(
        (changed) =>
          saved(
            "settings-currency",
            t("settings.currencySavedTitle"),
            `${changed.displayCurrency} — ${currencyNameOf(t, changed.displayCurrency)}`
          ),
        (error: unknown) => fail(error, "settings-currency")
      )
      .finally(() => setSaving(false));
  };
  return (
    <SettingBlock
      title={t("settings.displayCurrency")}
      description={t(
        cardHolder
          ? "settings.displayCurrencyCardDescription"
          : "settings.displayCurrencyDescription"
      )}
      anchor="currency"
    >
      <Select
        value={`${settings.displayCurrency} — ${currencyNameOf(t, settings.displayCurrency)}`}
        onPress={() => setPicking(true)}
        busy={saving}
        style={styles.select}
        testID="display-currency"
      />
      <CurrencyPicker
        title={t("settings.displayCurrency")}
        visible={picking}
        value={settings.displayCurrency}
        currencies={REFERENCE_CURRENCIES}
        onSelect={pick}
        onClose={() => setPicking(false)}
      />
    </SettingBlock>
  );
}

/**
 * "Currency shown first": this device's
 * choice of what the lists of movements write first (amount-unit.ts), the display currency or the
 * sats, under the display currency it names. Saved at once, on this device only; not read yet, or
 * being saved, the control waits.
 */
function AmountUnitSetting({ currency }: { currency: string }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const saved = useSettingsSaved();
  const { notify } = useNotifications();
  const stored = useAmountUnitChoice();
  const [saving, setSaving] = useState<AmountUnit | null>(null);
  const shown = saving ?? stored;
  const label = (unit: AmountUnit) => (unit === "fiat" ? currency : t("settings.amountUnit.sats"));
  const pick = (unit: AmountUnit) => {
    if (unit === stored || saving !== null) return;
    setSaving(unit);
    saveAmountUnit(unit)
      .then(
        () => saved("settings-amount-unit", t("settings.amountUnit.savedTitle"), label(unit)),
        (error: unknown) => {
          logFailure("Saving the amounts' unit failed", error);
          notify({
            tone: "error",
            title: t("settings.saveFailedTitle"),
            body: t("settings.amountUnit.saveFailed"),
            key: "settings-amount-unit"
          });
        }
      )
      .finally(() => setSaving(null));
  };
  return (
    <SettingBlock
      title={t("settings.amountUnit.title")}
      description={t("settings.amountUnit.description")}
      anchor="amount-unit"
      testID="amount-unit-block"
    >
      <SegmentedControl<AmountUnit>
        label={t("settings.amountUnit.title")}
        options={[
          { value: "fiat", label: label("fiat") },
          { value: "sats", label: label("sats") }
        ]}
        value={shown}
        onChange={pick}
        disabled={shown === null || saving !== null}
        style={styles.unitControl}
        testID="amount-unit"
      />
    </SettingBlock>
  );
}

/**
 * "Identity": the business's avatar (a round image, in the app only) and its name, then its full
 * logo and its contact, which its customers see (FullLogoSetting, SupportContactSetting), then its
 * verified domain (DomainSettings.tsx).
 */
export function IdentityRubric({ settings }: { settings: MerchantSettings }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const { notify } = useNotifications();
  const avatar = useImageUri(settings.logo);
  // An avatar being sent, until a relay took its reference too: the loader,
  // and no other change meanwhile. Only then: an avatar picked while the account syncs is saved
  // once it did (changeLogo).
  const [avatarBusy, setAvatarBusy] = useState(false);
  // The business's new name, while the dialog offers to rename the passkey after it too (an account
  // that does not know its passkey's user handle: passkey-name.ts).
  const [passkeyRename, setPasskeyRename] = useState<string | null>(null);
  // A rename's prompt under way: a second one never starts before it answered.
  const renaming = useRef(false);

  const pickAvatar = async () => {
    if (avatarBusy) return;
    try {
      const bytes = await pickSquareImage();
      if (!bytes) return;
      setAvatarBusy(true);
      // The avatar is the settings' `logo` (its name is persisted).
      const changed = await changeLogo(bytes);
      if (changed.logo) rememberImage(changed.logo, bytes);
      saved("settings-avatar", t("settings.avatarSavedTitle"));
    } catch (error) {
      fail(error, "settings-avatar");
    } finally {
      setAvatarBusy(false);
    }
  };
  const saveName = async (value: string) => {
    const changed = await changeBusinessName(value);
    saved("settings-name", t("settings.nameSavedTitle"), changed.businessName, { verbatim: true });
    if (canRenameUnknownPasskey()) setPasskeyRename(changed.businessName);
  };
  /**
   * The passkey asked once, then renamed: only what the platform tells is said. The dialog closes
   * first, as before any passkey prompt of the app: the system's prompt never shows over a panel.
   */
  const renamePasskey = async () => {
    if (renaming.current) return;
    renaming.current = true;
    setPasskeyRename(null);
    let outcome: Awaited<ReturnType<typeof renameUnknownAccountPasskey>>;
    try {
      outcome = await renameUnknownAccountPasskey();
    } finally {
      renaming.current = false;
    }
    switch (outcome) {
      case "sent":
        notify({
          tone: "success",
          title: t("settings.passkeyRenameSentTitle"),
          body: t("settings.passkeyRenameSentBody"),
          key: "settings-passkey-name"
        });
        break;
      case "unsupported":
        notify({
          tone: "info",
          title: t("settings.passkeyRenameUnsupportedTitle"),
          key: "settings-passkey-name"
        });
        break;
      case "failed":
        notify({
          tone: "error",
          title: t("settings.passkeyRenameFailedTitle"),
          body: t("settings.passkeyRenameFailedBody"),
          key: "settings-passkey-name"
        });
        break;
      // Dismissed, or the account closed meanwhile: nothing to tell.
      case "cancelled":
      case "unknownPasskey":
        break;
    }
  };

  return (
    <>
      <SettingBlock description={t("settings.businessDescription")} anchor="business">
        <View style={styles.avatarRow}>
          <View>
            <Avatar
              name={settings.businessName}
              image={avatar}
              size={72}
              badge
              onPress={() => void pickAvatar()}
              disabled={avatarBusy}
              accessibilityLabel={t("settings.changeAvatar")}
              testID="business-avatar"
            />
            {avatarBusy ? <AvatarBusy size={72} /> : null}
          </View>
          <Button
            variant="secondary"
            size="md"
            icon="image"
            fullWidth={false}
            onPress={() => void pickAvatar()}
            disabled={avatarBusy}
            testID="change-avatar"
          >
            {t("settings.avatarChange")}
          </Button>
        </View>
        <View style={styles.nameField}>
          <NameField
            name={settings.businessName}
            label={t("settings.businessName")}
            onSave={saveName}
            onFail={(error) => fail(error, "settings-name")}
          />
        </View>
      </SettingBlock>
      <FullLogoSetting settings={settings} />
      <SupportContactSetting settings={settings} />
      <DomainBlock settings={settings} />
      <ConfirmDialog
        visible={passkeyRename !== null}
        title={t("settings.passkeyRenameTitle")}
        body={t("settings.passkeyRenameBody", { name: passkeyRename ?? "" })}
        confirmLabel={t("settings.passkeyRenameConfirm")}
        confirmIcon="key"
        tone="primary"
        cancelLabel={t("settings.passkeyRenameLater")}
        onConfirm={() => void renamePasskey()}
        onCancel={() => setPasskeyRename(null)}
        testID="passkey-rename-dialog"
        confirmTestID="passkey-rename-confirm"
      />
    </>
  );
}

/** "Address": the business's postal address, under its name on its invoices. */
export function AddressRubric({ settings }: { settings: MerchantSettings }) {
  return <BusinessAddressSetting settings={settings} />;
}

/**
 * "Billing": the reference currency (the point of sale's amounts), the default VAT of the
 * invoices' lines, the company numbers the invoices carry.
 */
export function BillingRubric({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const languageTag = useLanguageTag();
  const saved = useSettingsSaved();
  const failureMessage = useSettingsErrorMessage();
  const { notify } = useNotifications();
  // "Default VAT": the account's rate, else the standard rate of its country (null).
  const standardRate = standardVatRate(settings.detectedCountry);
  const vatValue = (rate: number | null) =>
    rate !== null
      ? vatLabel(rate, languageTag)
      : t("settings.vatStandard", { rate: vatLabel(standardRate, languageTag) });
  /** Saves the rate typed: "" for the country's standard rate. */
  const saveVat = async (text: string) => {
    const rate = text === "" ? null : parseVatRate(text);
    if (text !== "" && rate === null) throw new SettingsError("invalid", "Not a VAT rate");
    // Unchanged: nothing to save.
    if (rate === settings.vatRate) return;
    const changed = await changeVatRate(rate);
    saved("settings-vat", t("settings.vatSavedTitle"), vatValue(changed.vatRate));
  };
  const vatFailure = (error: unknown) =>
    error instanceof SettingsError && error.code === "invalid"
      ? t("settings.vatInvalid")
      : failureMessage(error);

  return (
    <>
      <CurrencySetting settings={settings} cardHolder={false} />
      <SettingBlock
        title={t("settings.vatRate")}
        description={t("settings.vatRateDescription")}
        anchor="vat"
      >
        <TextSetting
          text={settings.vatRate === null ? "" : vatText(settings.vatRate, languageTag)}
          label={t("settings.vatRateField")}
          placeholder={vatText(standardRate, languageTag)}
          hint={t("settings.vatRateHint", { rate: vatLabel(standardRate, languageTag) })}
          maxLength={7}
          onSave={saveVat}
          onFail={(error) =>
            notify({
              tone: "error",
              title: t("settings.saveFailedTitle"),
              body: vatFailure(error),
              key: "settings-vat"
            })
          }
          testID="vat-rate"
        />
      </SettingBlock>
      <BusinessNumbersSetting settings={settings} />
    </>
  );
}

/**
 * "Display": a card holder's, the display currency (its cards' amounts), what its lists write
 * first, then its device's "Theme"; a merchant's, the "Theme", then what its lists write first
 * (its currency is in "Billing").
 */
export function DisplayRubric({
  settings,
  cardHolder
}: {
  settings: MerchantSettings;
  cardHolder: boolean;
}) {
  // "Install the app" after this device's theme (the web only: src/features/install/).
  return cardHolder ? (
    <>
      <CurrencySetting settings={settings} cardHolder />
      <AmountUnitSetting currency={settings.displayCurrency} />
      <ThemeSetting />
      <InstallSetting />
    </>
  ) : (
    <>
      <ThemeSetting />
      <AmountUnitSetting currency={settings.displayCurrency} />
      <InstallSetting />
    </>
  );
}

/**
 * "Create my merchant profile", a card holder's: the screen's one filled button. It opens the
 * split (as a new merchant's sign-up: PayoutScreens.tsx), then,
 * with a fiat share, Mt Pelerin's login and the bank details; "Start accepting payments" there
 * creates the profile (useCreateMerchantProfile).
 */
export function MerchantProfileBlock() {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const desktop = useIsDesktop();
  return (
    <SettingBlock
      title={t("settings.merchant.section")}
      description={t("settings.merchant.description")}
      anchor="merchant-profile"
    >
      <View style={styles.buttonRow}>
        <Button
          icon="store"
          size="md"
          fullWidth={!desktop}
          onPress={() => router.push("/settings/merchant")}
          testID="merchant-create"
        >
          {t("settings.merchant.create")}
        </Button>
      </View>
    </SettingBlock>
  );
}

/** "Payments": Lightning, on-chain payments, the tolerance of on-chain underpayments. */
export function ChargingRubric({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const languageTag = useLanguageTag();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  const failureMessage = useSettingsErrorMessage();
  const { notify } = useNotifications();
  // The value being saved, shown meanwhile: the switch waits.
  const [onchain, setOnchain] = useState<boolean | null>(null);
  const toggleOnchain = (value: boolean) => {
    // Shown at once; back to the saved value when it could not be saved.
    setOnchain(value);
    changeOnchainPayments(value)
      .then(
        (changed) =>
          saved(
            "settings-onchain",
            t("settings.onchainSavedTitle"),
            changed.onchainPayments ? t("settings.onchainSavedOn") : t("settings.onchainSavedOff")
          ),
        (error: unknown) => fail(error, "settings-onchain")
      )
      .finally(() => setOnchain(null));
  };
  const onchainSaving = onchain !== null;
  // "Bank card", through Stripe: none on an iPad nor an iPhone build without (BankCardScreen.tsx).
  const bankCardRow = bankCardSettingsShown(tapToPayUnavailable());
  // Lightning's ceiling: the most the Lightning address accepts per
  // invoice, read from it (useLightningMax), with its value at the hour's point of the display
  // currency, for scale (rounded down: a ceiling), none without a point for the present. Above it,
  // a sale shows its on-chain address alone, or is refused while on-chain payments are off
  // (useSale.ts).
  const { profile } = usePosProfile();
  const lightningMax = useLightningMax(
    isCardHolderProfile(profile) ? null : profile.lightningAddress
  );
  const { fiat: fiatValue } = useWalletFormat();
  const beyond = t(
    (onchain ?? settings.onchainPayments)
      ? "settings.rubrics.lightningBeyond.onchain"
      : "settings.rubrics.lightningBeyond.refused"
  );
  const lightningCaption = (() => {
    if (lightningMax === undefined || lightningMax === null || lightningMax <= 0n) {
      return t("settings.rubrics.lightningCaptionUnknown", { beyond });
    }
    const btc = `${formatBtc(lightningMax, languageTag)} BTC`;
    const fiat = fiatValue(lightningMax, "", "down");
    return t("settings.rubrics.lightningCaption", {
      limit: fiat === null ? btc : t("settings.rubrics.lightningLimitFiat", { btc, fiat }),
      beyond
    });
  })();
  // "Underpayment tolerance": "None" at 0.
  const toleranceValue = (tolerance: number) =>
    toleranceLabel(tolerance, languageTag) ?? t("settings.toleranceNone");
  /** Saves the tolerance typed, in percent by tenths: "" for none. */
  const saveTolerance = async (text: string) => {
    const tolerance = parseToleranceText(text);
    if (tolerance === null) throw new SettingsError("invalid", "Not a tolerance");
    // Unchanged: nothing to save.
    if (tolerance === settings.onchainTolerance) return;
    const changed = await changeOnchainTolerance(tolerance);
    saved(
      "settings-tolerance",
      t("settings.toleranceSavedTitle"),
      changed.onchainTolerance === 0
        ? t("settings.toleranceSavedNone")
        : t("settings.toleranceSaved", { rate: toleranceValue(changed.onchainTolerance) })
    );
  };
  const toleranceFailure = (error: unknown) =>
    error instanceof SettingsError && error.code === "invalid"
      ? t("settings.toleranceInvalid")
      : failureMessage(error);

  return (
    <>
      <SettingBlock
        title={t("settings.rubrics.methods")}
        description={t("settings.rubrics.chargingDescription")}
        anchor="methods"
      >
        <SettingsCard>
          <SettingsRow
            icon="bolt"
            label={t("settings.rubrics.lightning")}
            caption={lightningCaption}
            separated
            wrap
            testID="lightning-row"
          />
          <SettingsRow
            icon="bitcoin"
            label={t("settings.onchain")}
            caption={t("settings.onchainDescription")}
            trailing={
              <Switch
                value={onchain ?? settings.onchainPayments}
                onValueChange={toggleOnchain}
                label={t("settings.onchain")}
                loading={onchainSaving}
                testID="onchain-switch"
              />
            }
            separated={bankCardRow}
            wrap
            testID="onchain-row"
          />
          {bankCardRow ? <BankCardSettingsRow settings={settings} /> : null}
        </SettingsCard>
      </SettingBlock>
      <SettingBlock
        title={t("settings.tolerance")}
        description={t("settings.toleranceDescription")}
        anchor="tolerance"
      >
        <TextSetting
          text={toleranceText(settings.onchainTolerance, languageTag)}
          label={t("settings.toleranceField")}
          placeholder="0"
          hint={t("settings.toleranceHint")}
          maxLength={5}
          onSave={saveTolerance}
          onFail={(error) =>
            notify({
              tone: "error",
              title: t("settings.saveFailedTitle"),
              body: toleranceFailure(error),
              key: "settings-tolerance"
            })
          }
          testID="tolerance"
        />
      </SettingBlock>
    </>
  );
}

/**
 * The IBAN of the split's bank account (`payoutAccountId`), as Mt Pelerin has it now: the settings
 * keep only its id. Null while it is not read, without a session,
 * when Mt Pelerin does not answer or no longer has it: the row then says where it is, never a
 * former IBAN.
 */
function usePayoutAccountIban(accountId: string | null): string | null {
  const [read, setRead] = useState<{ id: string; iban: string | null } | null>(null);
  useEffect(() => {
    const access = accountId === null ? null : accountMtpAccess();
    if (accountId === null || access === null) return;
    let live = true;
    payoutAccounts(access)
      .read()
      .then(
        (next) => {
          const found = next.connected
            ? next.accounts.find((account) => account.id === accountId)
            : undefined;
          if (live) setRead({ id: accountId, iban: found?.iban ?? null });
        },
        (error: unknown) => {
          logFailure("Reading the Mt Pelerin bank accounts failed", error, false);
        }
      );
    return () => {
      live = false;
    };
  }, [accountId]);
  return read !== null && read.id === accountId ? read.iban : null;
}

/**
 * "Payouts": the split of each sale between bitcoin and the payout currency, drawn, then the
 * split and the bank account, each opening its own steps (/settings/split, /settings/bank). The
 * bank account's IBAN is read from Mt Pelerin (usePayoutAccountIban), "At Mt Pelerin" until
 * then.
 */
export function PayoutsRubric({ settings }: { settings: MerchantSettings }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const languageTag = useLanguageTag();
  const openPayoutBank = useOpenPayoutBank();
  const percent = (value: number) => formatPercent(value, languageTag);
  const hasFiat = settings.bitcoinPercent < 100;
  const fiatPercent = 100 - settings.bitcoinPercent;
  const iban = usePayoutAccountIban(hasFiat ? settings.payoutAccountId : null);
  const fiatFill = isPayoutCurrency(settings.payoutCurrency)
    ? currencyColors[settings.payoutCurrency].fill
    : palette.ink;
  const openSplit = () => router.push("/settings/split");
  return (
    <SettingBlock
      anchor="payouts"
      description={`${t(
        feeStarted("account") ? "settings.splitDescription" : "settings.splitDescriptionFree",
        {
          bitcoin: feeRateText("account", languageTag),
          free: percent(0),
          date: feeFreeUntilText("account", languageTag)
        }
      )} ${t(
        settings.saleMode === "auto"
          ? "settings.splitConvertedAuto"
          : "settings.splitConvertedManual",
        { fiat: mtPelerinFeeRangeText(t, languageTag) }
      )}`}
    >
      <View
        style={styles.bar}
        accessible
        accessibilityLabel={
          hasFiat
            ? t("settings.rubrics.splitLabel", {
                bitcoin: percent(settings.bitcoinPercent),
                fiat: percent(fiatPercent),
                currency: settings.payoutCurrency
              })
            : t("settings.allBitcoin")
        }
        testID="split-summary"
      >
        {settings.bitcoinPercent > 0 ? (
          <View style={[styles.block, { flex: settings.bitcoinPercent }]}>
            <Text numberOfLines={1} style={styles.blockText}>
              {percent(settings.bitcoinPercent)} {t("split.bitcoin").toLocaleLowerCase()}
            </Text>
          </View>
        ) : null}
        {hasFiat ? (
          <View
            style={[
              styles.block,
              styles.fiatBlock,
              { flex: fiatPercent, backgroundColor: fiatFill }
            ]}
          >
            <Text numberOfLines={1} style={styles.blockText}>
              {percent(fiatPercent)} {settings.payoutCurrency}
            </Text>
          </View>
        ) : null}
      </View>
      <SettingsCard>
        <SettingsRow
          icon="circle-half-stroke"
          label={t("settings.split")}
          value={
            hasFiat
              ? t("settings.splitShort", {
                  percent: percent(fiatPercent),
                  currency: settings.payoutCurrency
                })
              : t("settings.allBitcoin")
          }
          onPress={openSplit}
          separated
          testID="split-row"
        />
        <SettingsRow
          icon="landmark"
          label={t("settings.bankAccount")}
          value={
            iban !== null
              ? shortIban(iban)
              : hasFiat && settings.payoutAccountId !== null
                ? t("settings.bankAtMtPelerin")
                : t("settings.noBankAccount")
          }
          onPress={() => openPayoutBank(settings)}
          separated={hasFiat}
          testID="bank-row"
        />
        {hasFiat ? <AutoSaleRow settings={settings} /> : null}
      </SettingsCard>
    </SettingBlock>
  );
}

/**
 * "Network": the relays with their lights, the Bitcoin node, the product lookup. A phone edits the
 * relays and the node on pages of their own, a computer in dialogs.
 */
export function NetworkRubric({
  settings,
  cardHolder
}: {
  settings: MerchantSettings;
  cardHolder: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const desktop = useIsDesktop();
  const [editing, setEditing] = useState(false);
  const [editingNode, setEditingNode] = useState(false);
  // A computer's search: "Add a relay", "My node"… open their dialog.
  useOpenOnRequest("relays", () => setEditing(true));
  useOpenOnRequest("node", () => setEditingNode(true));
  // The lights of the saved relays: tested once when shown.
  useTestOnce(settings.relays);
  const saveRelays = useAccountRelaysSave();
  const notice = useIntegrationsRelaysNotice(editing);
  const node = settings.bitcoinNode;
  return (
    <>
      <SettingBlock
        title={t("settings.relays")}
        description={t("settings.relaysDescription")}
        anchor="relays"
      >
        <ReadOnlyRelays
          relays={settings.relays}
          rowHeight={28}
          style={styles.relays}
          testID="relays-summary"
        />
        <View style={styles.buttonRow}>
          <Button
            variant="secondary"
            size="md"
            icon="pen"
            fullWidth={false}
            // A phone edits them on a screen of their own, a computer in a dialog.
            onPress={() => (desktop ? setEditing(true) : router.push("/settings/relays"))}
            testID="edit-relays"
          >
            {t("settings.rubrics.editRelays")}
          </Button>
        </View>
        <RelaysDialog
          visible={editing}
          onClose={() => setEditing(false)}
          saved={settings.relays}
          onSave={saveRelays}
          notice={notice}
        />
      </SettingBlock>
      {/* A merchant's: a card holder's account has no point of
          sale whose payments a node follows, nor a catalogue. */}
      {cardHolder ? null : (
        <SettingBlock
          title={t("settings.node.title")}
          description={t("settings.node.description")}
          anchor="node"
        >
          <SettingsCard>
            <SettingsRow
              icon={node ? "server" : "globe"}
              label={node ? t("settings.node.ownTitle") : t("settings.node.mempoolTitle")}
              caption={node ? hostOf(node.url) : t("settings.node.mempoolCaption")}
              trailing={
                node && isPlainHttp(node.url) ? (
                  <StatusPill state="underpaid" label="HTTP" size="sm" sign="warning" />
                ) : undefined
              }
              // A phone opens its page, a computer a dialog, as the relays.
              onPress={() => (desktop ? setEditingNode(true) : router.push("/settings/node"))}
              testID="node-row"
            />
          </SettingsCard>
          <BitcoinNodeDialog
            visible={editingNode}
            onClose={() => setEditingNode(false)}
            saved={node}
          />
        </SettingBlock>
      )}
      {cardHolder ? null : <ProductLookupSetting settings={settings} />}
    </>
  );
}

/** The node's address without its scheme, as the row shows it: "192.168.1.20:3006". */
function hostOf(url: string): string {
  return url.replace(/^https?:\/\//, "");
}

/**
 * "Look up scanned products": whether a product scanned
 * into the catalogue is looked up on Open Food Facts. Saved live, as "On-chain payments".
 */
function ProductLookupSetting({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const fail = useSettingsFailure();
  const saved = useSettingsSaved();
  // The value being saved, shown meanwhile: the switch waits.
  const [lookup, setLookup] = useState<boolean | null>(null);
  const toggle = (value: boolean) => {
    setLookup(value);
    changeProductLookup(value)
      .then(
        (changed) =>
          saved(
            "settings-product-lookup",
            t("settings.productLookup.savedTitle"),
            t(
              changed.productLookup
                ? "settings.productLookup.savedOn"
                : "settings.productLookup.savedOff"
            )
          ),
        (error: unknown) => fail(error, "settings-product-lookup")
      )
      .finally(() => setLookup(null));
  };
  return (
    <SettingBlock title={t("settings.productLookup.section")} anchor="product-lookup">
      <SettingsCard>
        <SettingsRow
          icon="barcode"
          label={t("settings.productLookup.title")}
          caption={t("settings.productLookup.caption")}
          trailing={
            <Switch
              value={lookup ?? settings.productLookup}
              onValueChange={toggle}
              label={t("settings.productLookup.title")}
              loading={lookup !== null}
              testID="product-lookup-switch"
            />
          }
          wrap
          testID="product-lookup-row"
        />
      </SettingsCard>
    </SettingBlock>
  );
}

/**
 * "Security": the wallet's recovery phrase and its yearly check ("Check my 12 words"), then the
 * app's own lock (the apps only; never a card holder's).
 */
export function SecurityRubric({ cardHolder = false }: { cardHolder?: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const desktop = useIsDesktop();
  // "Ask for biometrics to unlock the app", this device's choice (app-lock/).
  const appLock = useAppLockSwitch(usePosProfile().profile, true);
  return (
    <>
      <PasskeyCheckSetting />
      <SettingBlock
        title={t("settings.recovery.title")}
        description={t("settings.recovery.description")}
        anchor="recovery"
      >
        <View style={desktop ? styles.securityButtonsDesktop : styles.securityButtons}>
          <Button
            variant="secondary"
            size="md"
            icon="key"
            fullWidth={!desktop}
            onPress={() => router.push("/settings/recovery")}
            testID="recovery-open"
          >
            {t("settings.recovery.open")}
          </Button>
          <Button
            variant="secondary"
            size="md"
            icon="circle-check"
            fullWidth={!desktop}
            onPress={() => router.push("/settings/recovery-check")}
            testID="recovery-check-open"
          >
            {t("recoveryCheck.banner.action")}
          </Button>
        </View>
      </SettingBlock>
      {appLock.visible && !cardHolder ? (
        <SettingBlock
          title={t("settings.unlock.section")}
          description={t("settings.unlock.description")}
          anchor="app-lock"
        >
          <SettingsCard>
            <SettingsRow
              icon="fingerprint"
              label={t("settings.unlock.title")}
              caption={appLock.caption}
              trailing={appLock.control}
              wrap
              testID="unlock-asks-row"
            />
          </SettingsCard>
        </SettingBlock>
      ) : null}
    </>
  );
}

/**
 * "Log out", confirmed. A computer: at the right of "Settings"' title, where the till's
 * "Unlock" is; a phone: at the bottom of "Settings", under the rubrics.
 */
export function LogoutButton({ cardHolder }: { cardHolder: boolean }) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const [confirming, setConfirming] = useState(false);
  // "Ask for biometrics…" is one of the device's choices "Log out" loses (the apps).
  const appLock = useAppLockSwitch(usePosProfile().profile, true);
  // The device's employee's profiles, which "Log out" removes too: kept with the account first
  // (src/features/profiles/memberships.ts), the dialog says which could not be.
  const [checking, setChecking] = useState(false);
  const [members, setMembers] = useState<{ all: string[]; notKept: string[] }>({
    all: [],
    notKept: []
  });
  const ask = () => {
    setChecking(true);
    // Backed up again even when kept already: an earlier backup may have reached no majority.
    void Promise.all([membershipsOnDevice(), saveDeviceMemberships({ publish: true })])
      .then(([onDevice, { notKept }]) => {
        setMembers({ all: onDevice.map((membership) => membership.businessName), notKept });
      })
      .catch((error: unknown) => {
        logFailure("Reading the employee's profiles failed", error);
      })
      .finally(() => {
        setChecking(false);
        setConfirming(true);
      });
  };
  // Those the account keeps: found again in "Settings" after the next login.
  const kept = members.all.filter((name) => !members.notKept.includes(name));
  const listOf = (names: readonly string[]) => names.join(", ");
  const logout = () => {
    setConfirming(false);
    signOut().catch((error: unknown) => {
      logFailure("Signing out failed", error);
      notify({
        tone: "error",
        title: t("settings.failedTitle"),
        body: t("settings.errors.logoutFailed"),
        key: "settings"
      });
    });
  };
  return (
    <>
      {/* A computer's: at the title's right, out of the column that scrolls. */}
      <SettingAnchor anchor="logout" scroll={!desktop}>
        <Button
          variant="destructiveSolid"
          size="md"
          icon="arrow-right-from-bracket"
          fullWidth={!desktop}
          loading={checking}
          onPress={ask}
          testID="logout"
        >
          {t("settings.logout")}
        </Button>
      </SettingAnchor>
      <ConfirmDialog
        visible={confirming}
        title={t("settings.logoutTitle")}
        body={[
          t(
            cardHolder
              ? "settings.logoutBodyCard"
              : appLock.visible
                ? "settings.logoutBody"
                : "settings.logoutBodyWeb"
          ),
          ...(kept.length > 0
            ? [t("profiles.signOut.kept", { count: kept.length, businesses: listOf(kept) })]
            : [])
        ].join("\n\n")}
        warning={
          members.notKept.length > 0
            ? t("profiles.signOut.incomplete", {
                count: members.notKept.length,
                businesses: listOf(members.notKept)
              })
            : null
        }
        confirmLabel={t("settings.logoutConfirm")}
        cancelLabel={t("settings.back")}
        onConfirm={logout}
        onCancel={() => setConfirming(false)}
        testID="logout-dialog"
        confirmTestID="logout-confirm"
      />
    </>
  );
}

/**
 * "Account": "Delete account" (DeleteAccount.tsx), after a v2 account's settings. A computer's
 * tab; a phone's page, opened from its row of "Settings": an action this heavy is never a tap
 * away from the first screen. "Log out" is apart (LogoutButton).
 */
export function AccountActions({ cardHolder }: { cardHolder: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  return (
    <>
      {/* "Old Swiss Bitcoin Pay account": a v2 account still to freeze (LegacyFreezeSetting.tsx);
          "Swiss Bitcoin Pay history": a merchant's v2 history to copy
          (LegacyHistorySetting.tsx). */}
      {cardHolder ? null : (
        <>
          <LegacyFreezeSetting />
          <LegacyHistorySetting />
        </>
      )}
      {/* The deletion of the account, last. */}
      <SettingBlock
        title={t("settings.delete.section")}
        description={t(
          cardHolder ? "settings.delete.card.description" : "settings.delete.description"
        )}
        anchor="delete-account"
      >
        <View style={styles.buttonRow}>
          <DeleteAccount
            fullWidth={!desktop}
            cardHolder={cardHolder}
            style={desktop ? styles.desktopDelete : undefined}
          />
        </View>
      </SettingBlock>
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  avatarRow: { flexDirection: "row", alignItems: "center", gap: space[7] },
  nameField: { maxWidth: 420 },
  select: { maxWidth: 420 },
  // As wide as its two segments, at the left as the field above it.
  unitControl: { alignSelf: "flex-start" },
  buttonRow: { flexDirection: "row" },
  securityButtons: { gap: 10 },
  securityButtonsDesktop: { flexDirection: "row", gap: 10 },
  bar: {
    flexDirection: "row",
    height: 56,
    borderRadius: radius.md,
    overflow: "hidden"
  },
  block: {
    justifyContent: "center",
    paddingHorizontal: space[6],
    backgroundColor: palette.orange
  },
  fiatBlock: { alignItems: "flex-end" },
  blockText: { ...sans(700), fontSize: type.body, color: colors.text.onAccent },
  relays: { paddingVertical: 10, paddingHorizontal: 18 },
  desktopDelete: { minWidth: 260 }
}));
