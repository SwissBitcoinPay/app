import { useRouter } from "expo-router";
import type { TFunction } from "i18next";
import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { StatusPill } from "@/components/ui/StatusPill";
import { Switch } from "@/components/ui/Switch";
import { Text } from "@/components/ui/Text";
import { useRefreshInSight } from "@/features/navigation/useRefreshInSight";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { SettingsCard, SettingsGroup, SettingsRow, TextAction } from "@/features/settings/parts";
import { SettingAnchor } from "@/features/settings/search/focus";
import { usePosProfile } from "@/features/terminal/pos";
import { logFailure } from "@/lib/log/log";
import { PAPER_DOTS } from "@/lib/receipt/layout";
import { testReceipt } from "@/lib/receipt/model";
import { printerFailureOf, receiptPrinter, type PrinterFailure } from "@/lib/receipt/native";
import { cardInset, makeStyles, radius, sans, space, type, useTheme } from "@/theme";

import { useReceiptPrinter } from "./print";
import { printerInUse, printsDirectly, savePrinterSetting, usePrinterSetting } from "./printer";
import { DEFAULT_PAPER, type ReceiptPrinter } from "./printer-format";
import { PrinterFailureCallout } from "./PrinterFailureCallout";
import { PaperWidth, PrinterFormDialog, type PrinterFormKind } from "./PrinterForms";
import { takerOf } from "./receipts";

/*
 * "Printing" of "Settings": what prints this device's receipts (printer.ts), its test, and the
 * other ways to print. This device's choice: an employee makes it on its own.
 */

const PRINTER_ICONS: Record<ReceiptPrinter["kind"], IconName> = {
  builtIn: "print",
  bluetooth: "bluetooth-b",
  network: "circle-nodes",
  system: "mobile-screen-button",
  none: "print"
};

const PRINTER_LABELS = {
  builtIn: "receipts.settings.builtIn",
  bluetooth: "receipts.settings.bluetooth",
  network: "receipts.settings.network",
  system: "receipts.settings.system",
  none: "receipts.settings.none"
} as const satisfies Record<ReceiptPrinter["kind"], string>;

/** A printer's name: a paired one's own. */
function printerName(t: TFunction, printer: ReceiptPrinter): string {
  return printer.kind === "bluetooth" ? printer.name : t(PRINTER_LABELS[printer.kind]);
}

/** What the row of "Printing" says on a phone's "Settings": what prints; nothing until read. */
export function usePrintingSummary(): string | undefined {
  const { t } = useTranslation();
  const setting = usePrinterSetting();
  return setting === null ? undefined : printerName(t, printerInUse(setting));
}

/** What the printer last answered; null: not asked. */
type Answer =
  { status: "checking" } | { status: "ready" } | { status: "failed"; failure: PrinterFailure };

/** The printer a choice names, whatever its paper: what it answered stands while it is the same. */
function identityOf(printer: ReceiptPrinter): string {
  switch (printer.kind) {
    case "bluetooth":
      return printer.address;
    case "network":
      return `${printer.host}:${printer.port}`;
    default:
      return printer.kind;
  }
}

/**
 * What the printer in use answers: a terminal's own is asked as the screen shows, and each time the
 * app comes back to the front; any other answers a test only (`setAnswer`).
 */
function useAnswer(printer: ReceiptPrinter) {
  const identity = identityOf(printer);
  const [known, setKnown] = useState<{ identity: string; answer: Answer } | null>(null);
  const [dots, setDots] = useState<number | null>(null);
  const setAnswer = useCallback((answer: Answer) => setKnown({ identity, answer }), [identity]);
  const builtIn = printer.kind === "builtIn";
  const check = useCallback(() => {
    const native = builtIn ? receiptPrinter() : null;
    if (!native) return;
    setAnswer({ status: "checking" });
    native.builtInDots().then(
      (width) => {
        setDots(width);
        setAnswer({ status: "ready" });
      },
      (error: unknown) => {
        const failure = printerFailureOf(error);
        logFailure("Reading the printer's state failed", { name: "ReceiptPrinter", code: failure });
        setAnswer({ status: "failed", failure });
      }
    );
  }, [builtIn, setAnswer]);
  useRefreshInSight(check);
  return { answer: known?.identity === identity ? known.answer : null, dots, setAnswer };
}

/** "Printing": the printer in use, then the other ways to print. */
export function PrintingRubric() {
  const setting = usePrinterSetting();
  // Not read yet: never shown as "No printer".
  return setting === null ? null : <Printing auto={setting.auto} printer={printerInUse(setting)} />;
}

function Printing({ printer, auto }: { printer: ReceiptPrinter; auto: boolean }) {
  const styles = useStyles();
  const { t } = useTranslation();
  const router = useRouter();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const { profile } = usePosProfile();
  const { print } = useReceiptPrinter();
  const { answer, dots, setAnswer } = useAnswer(printer);
  const [testing, setTesting] = useState(false);
  const [form, setForm] = useState<PrinterFormKind | null>(null);
  const native = receiptPrinter();

  const save = (next: { printer?: ReceiptPrinter; auto?: boolean }) => {
    savePrinterSetting({ printer, auto, ...next }).catch((error: unknown) => {
      logFailure("Saving the receipt printer failed", error);
      notify({
        tone: "error",
        title: t("settings.saveFailedTitle"),
        body: t("receipts.settings.saveFailed"),
        key: "settings-printer"
      });
    });
  };
  const open = (kind: PrinterFormKind) => {
    if (desktop) setForm(kind);
    else router.push(`/settings/printing/${kind}`);
  };
  const test = async () => {
    if (testing) return;
    setTesting(true);
    const result = await print(testReceipt(profile.businessName, takerOf(profile), new Date()));
    setTesting(false);
    if (result.status === "failed") {
      setAnswer({ status: "failed", failure: result.failure });
    } else if (result.status === "printed") {
      setAnswer({ status: "ready" });
      notify({ tone: "success", title: t("receipts.settings.tested"), key: "settings-printer" });
    }
  };

  const caption = (() => {
    switch (printer.kind) {
      case "builtIn": {
        if (answer?.status === "checking" && dots === null) return t("receipts.settings.checking");
        const maker = native?.builtIn() === "sunmi" ? "Sunmi" : "Bitcoinize";
        return dots === null
          ? maker
          : t("receipts.settings.builtInCaption", {
              maker,
              width: dots === PAPER_DOTS[58] ? 58 : 80
            });
      }
      case "bluetooth":
        return t("receipts.settings.bluetoothCaption", { width: printer.paper });
      case "network":
        return t("receipts.settings.networkCaption", { width: printer.paper });
      case "system":
        return t("receipts.settings.systemInUse");
      case "none":
        return t("receipts.settings.noneCaption");
    }
  })();

  // A phone has its own sign for its dialog; a computer, the printer's.
  const iconOf = (kind: ReceiptPrinter["kind"]) =>
    kind === "system" && desktop ? "print" : PRINTER_ICONS[kind];
  const others: {
    kind: ReceiptPrinter["kind"];
    label: string;
    caption?: string;
    icon: IconName;
    onPress: () => void;
  }[] = [];
  const other = (
    kind: Exclude<ReceiptPrinter["kind"], "none">,
    text: string | undefined,
    onPress: () => void
  ) => {
    if (printer.kind === kind) return;
    others.push({
      kind,
      label: t(PRINTER_LABELS[kind]),
      caption: text,
      icon: iconOf(kind),
      onPress
    });
  };
  if (native?.builtIn()) {
    other("builtIn", undefined, () => save({ printer: { kind: "builtIn" } }));
  }
  if (native) {
    other("bluetooth", t("receipts.settings.bluetoothHint"), () => open("bluetooth"));
    other("network", t("receipts.settings.networkHint"), () => open("network"));
  }
  other("system", t("receipts.settings.systemHint"), () =>
    save({ printer: { kind: "system", paper: DEFAULT_PAPER } })
  );
  if (printer.kind !== "none") {
    others.push({
      kind: "none",
      label: t("receipts.settings.disable"),
      icon: "ban",
      onPress: () => save({ printer: { kind: "none" } })
    });
  }

  return (
    <>
      <SettingAnchor anchor="printer" style={styles.current}>
        <SettingsCard testID="printer-card">
          <PrinterHeader
            icon={iconOf(printer.kind)}
            name={printerName(t, printer)}
            caption={caption}
            alone={printer.kind === "none"}
          >
            {answer?.status === "checking" ? (
              <Spinner size={16} testID="printer-checking" />
            ) : answer?.status === "ready" ? (
              <StatusPill
                state="settled"
                sign="check"
                size="sm"
                label={t("receipts.settings.ready")}
              />
            ) : answer?.status === "failed" ? (
              <StatusPill state="canceled" size="sm" label={t("receipts.settings.error")} />
            ) : null}
          </PrinterHeader>
          {printer.kind === "bluetooth" ? (
            <SettingsRow
              icon="bluetooth-b"
              label={t("receipts.settings.changeDevice")}
              onPress={() => open("bluetooth")}
              separated
              testID="printer-device"
            />
          ) : printer.kind === "network" ? (
            <SettingsRow
              icon="circle-nodes"
              label={t("receipts.settings.address")}
              value={printer.host}
              onPress={() => open("network")}
              separated
              testID="printer-address"
            />
          ) : null}
          {"paper" in printer ? (
            <SettingsRow
              icon="receipt"
              label={t("receipts.settings.paper")}
              trailing={
                <PaperWidth
                  paper={printer.paper}
                  onChange={(paper) => save({ printer: { ...printer, paper } })}
                />
              }
              separated
            />
          ) : null}
          {printsDirectly(printer) ? (
            <SettingsRow
              icon="wand-magic-sparkles"
              label={t("receipts.settings.auto")}
              caption={t("receipts.settings.autoCaption")}
              trailing={
                <Switch
                  value={auto}
                  onValueChange={(value) => save({ auto: value })}
                  label={t("receipts.settings.auto")}
                  testID="printer-auto"
                />
              }
              wrap
              separated
            />
          ) : null}
          {printer.kind !== "none" ? (
            <SettingsRow
              icon="print"
              label={t("receipts.settings.test")}
              trailing={
                testing ? (
                  <Spinner size={16} testID="printer-testing" />
                ) : (
                  <TextAction
                    label={t("receipts.settings.testAction")}
                    onPress={() => void test()}
                    testID="printer-test"
                  />
                )
              }
            />
          ) : null}
        </SettingsCard>
        {answer?.status === "failed" ? (
          <PrinterFailureCallout
            failure={answer.failure}
            printer={printer}
            action={
              <Button
                variant="secondary"
                size="sm"
                icon="arrow-rotate-right"
                fullWidth={false}
                loading={testing}
                onPress={() => void test()}
                testID="printer-retry"
              >
                {t("receipts.retry")}
              </Button>
            }
          />
        ) : null}
      </SettingAnchor>
      <SettingsGroup
        label={t(
          printer.kind === "none" ? "receipts.settings.choose" : "receipts.settings.another"
        )}
      >
        {others.map(({ kind, ...row }, index) => (
          <SettingsRow
            key={kind}
            {...row}
            separated={index < others.length - 1}
            testID={`printer-use-${kind}`}
          />
        ))}
      </SettingsGroup>
      {desktop && native ? <PrinterFormDialog kind={form} onClose={() => setForm(null)} /> : null}
    </>
  );
}

/** The printer in use, at the top of its card: its badge, its name, what it is, its state. */
function PrinterHeader({
  icon,
  name,
  caption,
  alone,
  children
}: {
  icon: IconName;
  name: string;
  caption: string;
  /** No row under it. */
  alone: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.header, !alone && styles.headerOver]}>
      <View style={styles.badge}>
        <Icon name={icon} size={18} color={colors.text.primary} />
      </View>
      <View style={styles.texts}>
        <Text style={styles.name} testID="printer-name">
          {name}
        </Text>
        <Text style={styles.caption} testID="printer-caption">
          {caption}
        </Text>
      </View>
      {children}
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  current: { gap: space[5] },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 80,
    padding: cardInset
  },
  headerOver: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  badge: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.app
  },
  texts: { flex: 1, minWidth: 0, gap: 2 },
  name: { ...sans(700), fontSize: 16, color: colors.text.primary },
  caption: { ...sans(500), fontSize: type.caption, color: colors.text.secondary }
}));
