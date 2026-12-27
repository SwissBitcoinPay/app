import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { Fact } from "@/features/card/CardWalletFlow";
import { useNotifications, usePanelShown } from "@/features/notifications/NotificationsProvider";
import { mtPelerinFeeRangeText } from "@/features/onboarding/SplitFees";
import { changeSaleMode } from "@/features/settings/account-settings";
import { SettingsRow, useSettingsFailure } from "@/features/settings/parts";
import { useAccountSettings } from "@/features/settings/useAccountSettings";
import { usePosProfile } from "@/features/terminal/pos";
import { formatPercent } from "@/lib/locale/format";
import type { MerchantSettings } from "@/lib/settings/merchant";
import { ownerProfile } from "@/lib/terminal/model";
import { makeStyles, sans, type } from "@/theme";

import {
  closeAutoSaleQuestion,
  isAutoSaleAsked,
  subscribeAutoSale,
  turnOnAutoSale
} from "./auto-sale";
import { decimalText, satsText } from "./parts";

/**
 * The split's sale made by itself (auto-sale.ts), over the owner's screens: the message of each
 * sale, and once per unlock, while the merchant has not chosen, the question (AutoSaleSheet). It
 * waits while another panel shows (`calm` false, or a Sheet or dialog of a screen).
 */
export function AutoSaleHost({ calm }: { calm: boolean }) {
  const { t } = useTranslation();
  const { notify } = useNotifications();
  const { languageTag } = usePosProfile();
  const settings = useAccountSettings();
  const panelShown = usePanelShown();
  const [asked, setAsked] = useState(isAutoSaleAsked);
  const [shown, setShown] = useState(false);
  const waits = asked && settings?.saleMode === "unset";
  if (waits && !shown && calm && !panelShown) setShown(true);
  if (shown && !waits) setShown(false);

  const told = useEffectEvent((event: Parameters<Parameters<typeof subscribeAutoSale>[0]>[0]) => {
    if (event.kind === "ask") setAsked(true);
    if (event.kind !== "sold") return;
    notify({
      tone: "success",
      title: t("sell.auto.soldTitle", {
        sats: satsText(event.sats, languageTag),
        amount: decimalText(event.amount, event.currency, languageTag, "down") ?? "—"
      }),
      body: t("sell.auto.soldBody"),
      key: "auto-sale"
    });
  });
  useEffect(() => subscribeAutoSale((event) => told(event)), []);

  return (
    <AutoSaleSheet
      visible={shown}
      onClose={() => {
        closeAutoSaleQuestion();
        setAsked(false);
      }}
    />
  );
}

/**
 * "Automatic sale": what it does, and the choice: turned on (the passkey asked, the first sale at
 * once), or each sale still accepted in "Wallet". Closed without a choice, nothing changes.
 */
export function AutoSaleSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { profile, languageTag } = usePosProfile();
  const settings = useAccountSettings();
  const fail = useSettingsFailure();
  const [saving, setSaving] = useState<"auto" | "manual" | null>(null);
  const owner = ownerProfile(profile);

  const choose = async (mode: "auto" | "manual") => {
    if (owner === null) return;
    setSaving(mode);
    try {
      if (mode === "auto") {
        // The passkey's prompt dismissed: the question stays.
        if (!(await turnOnAutoSale(owner))) return;
      } else {
        await changeSaleMode("manual");
      }
      onClose();
    } catch (error) {
      fail(error);
    } finally {
      setSaving(null);
    }
  };

  return (
    <Sheet
      title={t("sell.auto.title")}
      closeLabel={t("sell.close")}
      visible={visible && settings !== null}
      onClose={onClose}
      dismissible={saving === null}
      testID="auto-sale"
    >
      <Text style={styles.lead}>
        {t("sell.auto.lead", {
          fiat: formatPercent(100 - (settings?.bitcoinPercent ?? 100), languageTag),
          currency: settings?.payoutCurrency ?? ""
        })}
      </Text>
      <View style={[styles.facts, desktop && styles.factsDesktop]}>
        <Fact icon="bolt" desktop={desktop}>
          {t("sell.auto.first")}
        </Fact>
        <Fact icon="landmark" desktop={desktop}>
          {t("sell.auto.bank")}
        </Fact>
        <Fact icon="coins" desktop={desktop}>
          {t("sell.auto.fees", { range: mtPelerinFeeRangeText(t, languageTag) })}
        </Fact>
        <Fact icon="gear" desktop={desktop}>
          {t("sell.auto.change")}
        </Fact>
      </View>
      <View style={styles.actions}>
        <Button
          wrap
          loading={saving === "auto"}
          disabled={saving !== null}
          onPress={() => void choose("auto")}
          testID="auto-sale-on"
        >
          {t("sell.auto.turnOn")}
        </Button>
        <Button
          variant="secondary"
          size="md"
          wrap
          loading={saving === "manual"}
          disabled={saving !== null}
          onPress={() => void choose("manual")}
          testID="auto-sale-manual"
        >
          {t("sell.auto.keepConfirming")}
        </Button>
      </View>
      <Text style={styles.note}>{t("sell.auto.note")}</Text>
    </Sheet>
  );
}

/** "Settings", "Payouts": the automatic sale, turned on by its panel, turned off once confirmed. */
export function AutoSaleRow({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const fail = useSettingsFailure();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const on = settings.saleMode === "auto";
  // Which of the two opened: the other one never takes its place as the choice is saved.
  const [turningOff, setTurningOff] = useState(false);
  const turnOff = async () => {
    setSaving(true);
    try {
      await changeSaleMode("manual");
      setOpen(false);
    } catch (error) {
      fail(error);
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <SettingsRow
        icon="bolt"
        label={t("sell.auto.title")}
        value={t(on ? "sell.auto.on" : "sell.auto.off")}
        onPress={() => {
          setTurningOff(on);
          setOpen(true);
        }}
        testID="auto-sale-row"
      />
      <AutoSaleSheet visible={open && !turningOff} onClose={() => setOpen(false)} />
      <ConfirmDialog
        visible={open && turningOff}
        title={t("sell.auto.offTitle")}
        body={t("sell.auto.offBody")}
        confirmLabel={t("sell.auto.turnOff")}
        cancelLabel={t("common.cancel")}
        working={saving}
        onConfirm={() => void turnOff()}
        onCancel={() => setOpen(false)}
        testID="auto-sale-off"
        confirmTestID="auto-sale-off-confirm"
      />
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  lead: { ...sans(500), fontSize: type.label, lineHeight: 21, color: colors.text.secondary },
  facts: {
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.background.app
  },
  factsDesktop: { gap: 12, paddingVertical: 14 },
  actions: { gap: 10 },
  note: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: 18,
    textAlign: "center",
    color: colors.text.secondary
  }
}));
