import { Redirect, useRouter } from "expo-router";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, ScrollView, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Icon } from "@/components/ui/Icon";
import { OptionCard } from "@/components/ui/OptionCard";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { useRefreshInSight } from "@/features/navigation/useRefreshInSight";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { SettingBlock } from "@/features/settings/fields";
import { SettingsCard, SettingsPage, TextAction } from "@/features/settings/parts";
import { tabHref } from "@/features/settings/search/focus";
import { logFailure } from "@/lib/log/log";
import { bluetoothAccess, openBluetoothSettings } from "@/lib/receipt/bluetooth";
import type { Paper } from "@/lib/receipt/layout";
import { printerFailureOf, receiptPrinter, type BondedDevice } from "@/lib/receipt/native";
import { openSystemSettings } from "@/lib/system-ui";
import { makeStyles, proseLineHeight, radius, sans, space, type, useTheme } from "@/theme";

import { savePrinterSetting, usePrinterSetting } from "./printer";
import {
  DEFAULT_PAPER,
  DEFAULT_PRINTER_PORT,
  printerHost,
  printerPort,
  type PrinterSetting,
  type ReceiptPrinter
} from "./printer-format";

/*
 * "Bluetooth printer" and "Network printer" of "Printing" (PrintingSettings.tsx): a phone shows each
 * on a page of its own (/settings/printing/…), a computer's layout (a tablet) in a dialog. Android
 * only, where the app's printing module is.
 */

export type PrinterFormKind = "bluetooth" | "network";

const TITLES = {
  bluetooth: "receipts.settings.bluetooth",
  network: "receipts.settings.network"
} as const satisfies Record<PrinterFormKind, string>;

type FormProps = { framed: "page" | "dialog"; setting: PrinterSetting; onDone: () => void };

const FORMS = { bluetooth: BluetoothForm, network: NetworkForm };

/** A phone's page. */
export function PrinterFormScreen({ kind }: { kind: PrinterFormKind }) {
  const desktop = useIsDesktop();
  const router = useRouter();
  const setting = usePrinterSetting();
  if (desktop) return <Redirect href={tabHref("printing", "printer")} />;
  if (!receiptPrinter()) return <Redirect href="/settings/printing" />;
  if (setting === null) return null;
  const Form = FORMS[kind];
  const done = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/settings/printing");
  };
  return <Form framed="page" setting={setting} onDone={done} />;
}

/** A computer's dialog: its draft starts from the saved printer at each opening. */
export function PrinterFormDialog({
  kind,
  onClose
}: {
  /** null: closed. */
  kind: PrinterFormKind | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const setting = usePrinterSetting();
  // While the dialog closes, the form it showed stays in it.
  const [last, setLast] = useState<PrinterFormKind>("bluetooth");
  if (kind !== null && kind !== last) setLast(kind);
  const Form = FORMS[last];
  return (
    <Sheet
      title={t(TITLES[last])}
      closeLabel={t("settings.close")}
      visible={kind !== null}
      onClose={onClose}
      dialogWidth={560}
      testID="printer-dialog"
    >
      {setting ? <Form framed="dialog" setting={setting} onDone={onClose} /> : null}
    </Sheet>
  );
}

/** A form in its page or its dialog, over "Save": none while there is nothing to (`onSave` null). */
function FormFrame({
  kind,
  framed,
  setting,
  printer,
  onSave,
  onDone,
  children
}: FormProps & {
  kind: PrinterFormKind;
  /** "Save" shows; disabled while null: nothing chosen. */
  printer?: ReceiptPrinter | null;
  /** In place of saving `printer`: what was typed is checked first. */
  onSave?: () => ReceiptPrinter | null;
  children: ReactNode;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { notify } = useNotifications();
  const save = async () => {
    Keyboard.dismiss();
    const chosen = onSave ? onSave() : printer;
    if (!chosen) return;
    try {
      await savePrinterSetting({ ...setting, printer: chosen });
      onDone();
    } catch (error) {
      logFailure("Saving the receipt printer failed", error);
      notify({
        tone: "error",
        title: t("settings.saveFailedTitle"),
        body: t("receipts.settings.saveFailed"),
        key: "settings-printer"
      });
    }
  };
  const shown = onSave !== undefined || printer !== undefined;
  const button = (size: "lg" | "sm") => (
    <Button
      size={size}
      fullWidth={size === "lg"}
      disabled={!onSave && !printer}
      onPress={() => void save()}
      style={size === "sm" ? styles.save : undefined}
      testID="printer-save"
    >
      {t("settings.save")}
    </Button>
  );
  if (framed === "page") {
    return (
      <SettingsPage
        title={t(TITLES[kind])}
        footer={shown ? button("lg") : undefined}
        testID={`settings-page-printer-${kind}`}
      >
        {children}
      </SettingsPage>
    );
  }
  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.dialogBody}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {shown ? (
        <View style={styles.dialogActions}>
          <Button
            variant="secondary"
            size="sm"
            fullWidth={false}
            onPress={onDone}
            style={styles.cancel}
            testID="printer-cancel"
          >
            {t("common.cancel")}
          </Button>
          {button("sm")}
        </View>
      ) : null}
    </>
  );
}

/** What the phone tells of its paired devices. */
type Paired =
  | { status: "reading" }
  /** The user does not let the app see them. */
  | { status: "denied" }
  | { status: "off" }
  | { status: "read"; devices: BondedDevice[] };

/**
 * The paired devices, asked for as the form opens, and read again each time the app is back from
 * Android's settings (without asking: its answer would come back here).
 */
function usePairedDevices(): Paired {
  const [paired, setPaired] = useState<Paired>({ status: "reading" });
  const asked = useRef(false);
  const read = useCallback(() => {
    const ask = !asked.current;
    asked.current = true;
    const list = async (): Promise<Paired> => {
      if ((await bluetoothAccess(ask)) !== "granted") return { status: "denied" };
      const devices = (await receiptPrinter()?.bondedDevices()) ?? [];
      return { status: "read", devices };
    };
    list().then(setPaired, (error: unknown) => {
      const failure = printerFailureOf(error);
      logFailure("Reading the paired devices failed", { name: "ReceiptPrinter", code: failure });
      setPaired({ status: failure === "bluetoothDenied" ? "denied" : "off" });
    });
  }, []);
  useRefreshInSight(read);
  return paired;
}

/** "Bluetooth printer": one of the devices paired with this one, and its paper. */
function BluetoothForm(props: FormProps) {
  const { framed, setting } = props;
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const paired = usePairedDevices();
  const saved = setting.printer?.kind === "bluetooth" ? setting.printer : null;
  const [address, setAddress] = useState(saved?.address ?? null);
  const [paper, setPaper] = useState<Paper>(saved?.paper ?? DEFAULT_PAPER);
  const dialog = framed === "dialog";

  if (paired.status === "denied" || paired.status === "off") {
    const off = paired.status === "off";
    return (
      <FormFrame kind="bluetooth" {...props}>
        <Callout
          tone="warning"
          title={t(`receipts.failures.${off ? "bluetoothOff" : "bluetoothDenied"}.title`)}
          action={
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => void (off ? openBluetoothSettings() : openSystemSettings())}
              testID="printer-settings"
            >
              {t("receipts.openSettings")}
            </Button>
          }
          testID={`printer-bluetooth-${paired.status}`}
        >
          {t(off ? "receipts.settings.bluetoothOff" : "receipts.settings.bluetoothDenied")}
        </Callout>
      </FormFrame>
    );
  }
  if (paired.status === "reading") {
    return (
      <FormFrame kind="bluetooth" {...props}>
        {null}
      </FormFrame>
    );
  }
  if (paired.devices.length === 0) {
    return (
      <FormFrame kind="bluetooth" {...props}>
        <SettingsCard outlined={dialog} testID="printer-no-device">
          <View style={styles.empty}>
            <View style={styles.badge}>
              <Icon name="bluetooth-b" size={18} color={colors.text.primary} />
            </View>
            <Text style={styles.emptyTitle}>{t("receipts.settings.noDevice")}</Text>
            <Text style={styles.emptyText}>{t("receipts.settings.noDeviceHint")}</Text>
            <Button
              variant="secondary"
              size="sm"
              fullWidth={false}
              onPress={() => void openBluetoothSettings()}
              style={styles.emptyAction}
              testID="printer-settings"
            >
              {t("receipts.openSettings")}
            </Button>
          </View>
        </SettingsCard>
      </FormFrame>
    );
  }
  const device = paired.devices.find((one) => one.address === address);
  return (
    <FormFrame
      kind="bluetooth"
      {...props}
      printer={device ? { kind: "bluetooth", ...device, paper } : null}
    >
      <SettingBlock
        title={t("receipts.settings.devices")}
        description={t("receipts.settings.devicesHint")}
      >
        <View style={styles.choices} accessibilityRole="radiogroup">
          {paired.devices.map((one) => (
            <OptionCard
              key={one.address}
              title={one.name}
              description={one.address}
              leading={<Icon name="bluetooth-b" size={18} color={colors.text.primary} />}
              selected={one.address === address}
              outlined={dialog}
              onPress={() => setAddress(one.address)}
              testID={`printer-device-${one.address}`}
            />
          ))}
        </View>
        <TextAction
          label={t("receipts.settings.androidBluetooth")}
          onPress={() => void openBluetoothSettings()}
          testID="printer-settings"
        />
      </SettingBlock>
      <PaperField paper={paper} onChange={setPaper} />
    </FormFrame>
  );
}

/** "Network printer": its address, its port, and its paper. */
function NetworkForm(props: FormProps) {
  const { setting } = props;
  const styles = useStyles();
  const { t } = useTranslation();
  const saved = setting.printer?.kind === "network" ? setting.printer : null;
  const [host, setHost] = useState(saved?.host ?? "");
  const [port, setPort] = useState(String(saved?.port ?? DEFAULT_PRINTER_PORT));
  const [paper, setPaper] = useState<Paper>(saved?.paper ?? DEFAULT_PAPER);
  // Shown once "Save" checked them, until they are typed again.
  const [invalid, setInvalid] = useState({ host: false, port: false });
  const check = (): ReceiptPrinter | null => {
    const checked = { host: printerHost(host), port: printerPort(port) };
    setInvalid({ host: checked.host === null, port: checked.port === null });
    return checked.host === null || checked.port === null
      ? null
      : { kind: "network", host: checked.host, port: checked.port, paper };
  };
  return (
    <FormFrame kind="network" {...props} onSave={check}>
      <SettingBlock
        title={t("receipts.settings.networkTitle")}
        description={t("receipts.settings.networkText")}
      >
        <TextField
          label={t("receipts.settings.host")}
          value={host}
          onChangeText={(text) => {
            setHost(text);
            setInvalid({ ...invalid, host: false });
          }}
          placeholder="192.168.1.50"
          monospace
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          keyboardType="url"
          inputMode="url"
          error={invalid.host ? t("receipts.settings.hostInvalid") : null}
          testID="printer-host"
        />
        <View style={styles.field}>
          <TextField
            label={t("receipts.settings.port")}
            value={port}
            onChangeText={(text) => {
              setPort(text);
              setInvalid({ ...invalid, port: false });
            }}
            placeholder={String(DEFAULT_PRINTER_PORT)}
            monospace
            keyboardType="number-pad"
            inputMode="numeric"
            error={invalid.port ? t("receipts.settings.portInvalid") : null}
            testID="printer-port"
          />
          <Text style={styles.hint}>
            {t("receipts.settings.portHint", { port: String(DEFAULT_PRINTER_PORT) })}
          </Text>
        </View>
      </SettingBlock>
      <PaperField paper={paper} onChange={setPaper} />
    </FormFrame>
  );
}

/** "Paper width" under its label, across the form. */
function PaperField({ paper, onChange }: { paper: Paper; onChange: (paper: Paper) => void }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{t("receipts.settings.paper")}</Text>
      <PaperWidth paper={paper} onChange={onChange} stretch />
    </View>
  );
}

/** "58 mm" or "80 mm": the receipt printers' two papers. */
export function PaperWidth({
  paper,
  onChange,
  stretch = false
}: {
  paper: Paper;
  onChange: (paper: Paper) => void;
  stretch?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <SegmentedControl<"58" | "80">
      label={t("receipts.settings.paper")}
      options={[
        { value: "58", label: t("receipts.settings.millimetres", { width: 58 }) },
        { value: "80", label: t("receipts.settings.millimetres", { width: 80 }) }
      ]}
      value={paper === 58 ? "58" : "80"}
      onChange={(value) => onChange(value === "58" ? 58 : 80)}
      stretch={stretch}
      testID="printer-paper"
    />
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // As the node's dialog (BitcoinNodeScreen.tsx).
  scroll: { flexGrow: 0, flexShrink: 1 },
  dialogBody: { gap: 30 },
  dialogActions: { flexDirection: "row", justifyContent: "flex-end", gap: 10 },
  cancel: { minWidth: 120 },
  save: { minWidth: 160 },
  choices: { gap: space[5] },
  field: { gap: space[3] },
  label: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  hint: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.caption,
    color: colors.text.secondary
  },
  empty: { alignItems: "center", gap: space[3], paddingVertical: 26, paddingHorizontal: space[8] },
  badge: {
    width: 48,
    height: 48,
    marginBottom: space[3],
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.app
  },
  emptyTitle: { ...sans(700), fontSize: 16, textAlign: "center", color: colors.text.primary },
  emptyText: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    textAlign: "center",
    color: colors.text.secondary
  },
  emptyAction: { alignSelf: "center", marginTop: space[5] }
}));
