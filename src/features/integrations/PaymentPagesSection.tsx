import * as Clipboard from "expo-clipboard";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Icon } from "@/components/ui/Icon";
import { QrPlate } from "@/components/ui/QrPlate";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { TableCard, TableRow } from "@/components/ui/TableCard";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { MAX_PAYMENT_PAGES, MEMBER_NAME_MAX_LENGTH } from "@/config/team";
import { priceCurrency } from "@/features/catalog/catalog";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import {
  createPaymentPage,
  paymentPageUrl,
  removePaymentPage
} from "@/features/team/payment-pages";
import { fiatPlaceholder, parseFiatMinor } from "@/features/wallet/send/amount";
import { currencySymbol, withCurrency } from "@/lib/locale/currency";
import { formatDate } from "@/lib/locale/date";
import { getDeviceLocale } from "@/lib/locale/device";
import { logFailure } from "@/lib/log/log";
import { canShareUrl, shareUrl } from "@/lib/payment-link/device";
import type { PaymentPage } from "@/lib/team/roster";
import { formatFiat } from "@/lib/terminal/amount";
import {
  cardInset,
  control,
  makeStyles,
  proseLineHeight,
  radius,
  sans,
  space,
  tracked,
  type,
  useTheme
} from "@/theme";

import { AddressGauge } from "./AddressGauge";
import { codeOf, type Failure } from "./failures";
import { PAYMENT_PAGES, useAddressGauges, type AddressGaugeState } from "./useAddressGauges";

/** Desktop table, aligned on the integrations' (IntegrationsScreen): the chevron where they act. */
const COLUMNS = { amount: 120, addresses: 392, date: 160, open: 24 } as const;

/** What the panel shows: the form of a new page, or a page. Kept while it leaves. */
type Panel = { shown: PaymentPage | null; open: boolean };

/**
 * "Payment pages", the first section of "Integrations" (src/features/team/payment-pages.ts): the
 * account's pages, each opening its panel (its QR code and its link, copied or shared, its on-chain
 * addresses, its removal), and the creation of one. Only where this build has a web app for their
 * links (getPaymentLinkOrigin).
 */
export function PaymentPagesSection({
  pages,
  listed,
  onChanged
}: {
  /** In the order they were created. */
  pages: readonly PaymentPage[];
  /** Whether the roster was read: the gauges are unread otherwise. */
  listed: boolean;
  /** A page was created or removed: the list is read again. */
  onChanged: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const [panel, setPanel] = useState<Panel>({ shown: null, open: false });
  /** The page to remove, its dialog drawn once the panel that asked for it is out of sight. */
  const [removal, setRemoval] = useState<{ page: PaymentPage; working: boolean } | null>(null);
  const [panelGone, setPanelGone] = useState(true);
  const gauges = useAddressGauges(
    pages.map(({ id }) => id),
    listed,
    PAYMENT_PAGES
  );
  const full = pages.length >= MAX_PAYMENT_PAGES;

  const show = (shown: PaymentPage | null) => {
    setPanelGone(false);
    setPanel({ shown, open: true });
  };
  const close = () => setPanel((current) => ({ ...current, open: false }));

  const price = (page: PaymentPage) =>
    page.amount === null
      ? t("paymentPages.freeAmount")
      : withCurrency(formatFiat(page.amount, page.digits, languageTag), page.currency, languageTag);
  const date = (page: PaymentPage) =>
    formatDate(new Date(page.createdAt * 1000), languageTag, {
      day: "numeric",
      month: "short",
      year: "numeric"
    });
  const detail = (page: PaymentPage) =>
    t("paymentPages.detail", { price: price(page), date: date(page) });

  const remove = (page: PaymentPage) => {
    const key = `payment-page-remove-${page.id}`;
    setRemoval({ page, working: true });
    removePaymentPage(page)
      .then(
        () => notify({ tone: "success", title: t("paymentPages.removal.done"), key }),
        (error: unknown) =>
          notify({
            tone: "error",
            title: t("paymentPages.removal.failedTitle"),
            body: t(
              codeOf(error, "unreachable") === "removalUnsaved"
                ? "paymentPages.removal.unsaved"
                : "paymentPages.removal.failed"
            ),
            key
          })
      )
      .then(() => {
        setRemoval(null);
        onChanged();
      });
  };

  const fullNote = (
    <View style={styles.full} testID="payment-pages-full">
      <Icon name="circle-info" size={14} color={colors.text.secondary} style={styles.fullIcon} />
      <Text style={styles.fullText}>{t("paymentPages.full", { max: MAX_PAYMENT_PAGES })}</Text>
    </View>
  );
  const createButton = (
    <Button
      variant={desktop ? "secondary" : "text"}
      size={desktop ? "sm" : "md"}
      icon="plus"
      fullWidth={false}
      onPress={() => show(null)}
      style={desktop ? undefined : styles.create}
      testID="create-payment-page"
    >
      {t("paymentPages.create")}
    </Button>
  );
  const used =
    pages.length > 0 ? (
      <Text style={styles.used} testID="payment-pages-used">
        {t("paymentPages.used", { used: pages.length, max: MAX_PAYMENT_PAGES })}
      </Text>
    ) : null;
  const gaugeOf = (page: PaymentPage, gauge: AddressGaugeState, where: "row" | "panel") => (
    <AddressGauge
      gauge={gauge}
      desktop={desktop && where === "row"}
      flush={where === "panel"}
      lightningOnly={t(
        desktop && where === "row"
          ? "paymentPages.lightningOnlyShort"
          : "paymentPages.lightningOnly"
      )}
      testID={where === "row" ? `addresses-${page.id}` : "payment-page-addresses"}
    />
  );

  return (
    <>
      {desktop ? (
        <View style={styles.section} testID="payment-pages">
          <View style={styles.desktopHead}>
            <Text accessibilityRole="header" style={styles.desktopTitle}>
              {t("paymentPages.title")}
            </Text>
            {used}
            <View style={styles.spring} />
            {full ? null : createButton}
          </View>
          {pages.length === 0 ? (
            <View style={[styles.card, styles.empty]}>
              <Text style={styles.lead}>{t("paymentPages.lead")}</Text>
            </View>
          ) : (
            <TableCard
              head={
                <View style={styles.head}>
                  <Text style={[styles.column, styles.nameCell]}>
                    {t("integrations.columns.name")}
                  </Text>
                  <Text style={[styles.column, { width: COLUMNS.amount }]}>
                    {t("paymentPages.amount")}
                  </Text>
                  {gauges ? (
                    <Text style={[styles.column, styles.addressesCell]}>
                      {t("integrations.addresses.available")}
                    </Text>
                  ) : null}
                  <Text style={[styles.column, { width: COLUMNS.date }]}>
                    {t("integrations.columns.date")}
                  </Text>
                  <View style={{ width: COLUMNS.open }} />
                </View>
              }
            >
              {pages.map((page) => {
                const gauge = gauges?.get(page.id);
                return (
                  <TableRow
                    key={page.id}
                    height={64}
                    onPress={() => show(page)}
                    testID={`payment-page-${page.id}`}
                  >
                    <View style={[styles.nameCell, styles.desktopName]}>
                      <PageAvatar size={36} />
                      <Text numberOfLines={1} style={styles.desktopNameText}>
                        {page.name}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[styles.desktopPrice, { width: COLUMNS.amount }]}
                    >
                      {price(page)}
                    </Text>
                    {gauges ? (
                      <View style={styles.addressesCell}>
                        {gauge ? gaugeOf(page, gauge, "row") : null}
                      </View>
                    ) : null}
                    <Text numberOfLines={1} style={[styles.desktopDate, { width: COLUMNS.date }]}>
                      {date(page)}
                    </Text>
                    <View style={[styles.chevron, { width: COLUMNS.open }]}>
                      <Icon name="chevron-right" size={14} color={colors.text.secondary} />
                    </View>
                  </TableRow>
                );
              })}
            </TableCard>
          )}
          {full ? fullNote : null}
        </View>
      ) : (
        <View style={styles.section} testID="payment-pages">
          <View style={styles.label}>
            <Text accessibilityRole="header" style={styles.labelText}>
              {t("paymentPages.title")}
            </Text>
            {used}
          </View>
          <View style={styles.card}>
            {pages.length === 0 ? (
              <Text style={[styles.lead, styles.leadPhone]}>{t("paymentPages.lead")}</Text>
            ) : null}
            {pages.map((page) => {
              const gauge = gauges?.get(page.id);
              return (
                <Pressable
                  key={page.id}
                  accessibilityRole="button"
                  onPress={() => show(page)}
                  style={({ pressed }) => [styles.rowSeparated, pressed && styles.pressed]}
                  testID={`payment-page-${page.id}`}
                >
                  <View style={styles.row}>
                    <PageAvatar size={40} />
                    <View style={styles.rowTexts}>
                      <Text numberOfLines={1} style={styles.name}>
                        {page.name}
                      </Text>
                      <Text numberOfLines={1} style={styles.detail}>
                        {detail(page)}
                      </Text>
                    </View>
                    <View style={styles.rowChevron}>
                      <Icon name="chevron-right" size={14} color={colors.text.secondary} />
                    </View>
                  </View>
                  {gauge ? gaugeOf(page, gauge, "row") : null}
                </Pressable>
              );
            })}
            {full ? fullNote : createButton}
          </View>
        </View>
      )}
      <Sheet
        title={panel.shown ? panel.shown.name : t("paymentPages.form.title")}
        subtitle={panel.shown ? detail(panel.shown) : undefined}
        closeLabel={t("navigation.close")}
        visible={panel.open}
        onClose={close}
        onHidden={() => setPanelGone(true)}
        page={panel.shown?.id ?? "new"}
        testID="payment-page-sheet"
      >
        {panel.shown ? (
          <PagePanel
            page={panel.shown}
            gauge={
              gauges
                ? gaugeOf(panel.shown, gauges.get(panel.shown.id) ?? { status: "reading" }, "panel")
                : null
            }
            onRemove={() => {
              if (panel.shown) setRemoval({ page: panel.shown, working: false });
              close();
            }}
          />
        ) : (
          <NewPageForm
            languageTag={languageTag}
            onCreated={(page) => {
              // Closed meanwhile, its panel is not opened: the list shows it.
              setPanel((current) => (current.open ? { shown: page, open: true } : current));
              onChanged();
            }}
          />
        )}
      </Sheet>
      <ConfirmDialog
        visible={removal !== null && panelGone}
        title={t("paymentPages.removal.title", { name: removal?.page.name ?? "" })}
        body={t("paymentPages.removal.body")}
        confirmLabel={t("paymentPages.removal.confirm")}
        cancelLabel={t("common.back")}
        onConfirm={() => {
          if (removal && !removal.working) remove(removal.page);
        }}
        working={removal?.working ?? false}
        onCancel={() => setRemoval(null)}
        testID="remove-payment-page"
        confirmTestID="confirm-remove-payment-page"
      />
    </>
  );
}

function PageAvatar({ size }: { size: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Icon name="qrcode" size={size * 0.4} color={colors.text.primary} />
    </View>
  );
}

/** A new page: its name, then the amount its payers type, or its price. */
function NewPageForm({
  languageTag,
  onCreated
}: {
  languageTag: string;
  onCreated: (page: PaymentPage) => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  // The currency as the form opened: the one its price is typed and saved in.
  const [{ currency, digits }] = useState(priceCurrency);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"free" | "fixed">("free");
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const minor = kind === "fixed" ? parseFiatMinor(price, digits) : null;
  const ready = name.trim() !== "" && (kind === "free" || (minor !== null && minor > 0));

  const create = () => {
    if (!ready || busy) return;
    setBusy(true);
    setFailure(null);
    createPaymentPage(name, { currency, digits, amount: minor }).then(onCreated, (error) => {
      setBusy(false);
      setFailure(codeOf(error, "unreachable"));
    });
  };

  return (
    <>
      <View style={styles.field}>
        <TextField
          label={t("paymentPages.form.name")}
          value={name}
          onChangeText={(value) => setName(value.slice(0, MEMBER_NAME_MAX_LENGTH))}
          disabled={busy}
          testID="payment-page-name"
        />
        <Text style={styles.hint}>{t("paymentPages.form.nameHint")}</Text>
      </View>
      <View style={styles.field}>
        <Text style={styles.fieldLabel}>{t("paymentPages.amount")}</Text>
        <SegmentedControl
          options={[
            { value: "free", label: t("paymentPages.freeAmount") },
            { value: "fixed", label: t("paymentPages.fixedPrice") }
          ]}
          value={kind}
          onChange={setKind}
          label={t("paymentPages.amount")}
          stretch
          disabled={busy}
          testID="payment-page-kind"
        />
        {kind === "free" ? (
          <Text style={styles.hint}>{t("paymentPages.form.freeHint")}</Text>
        ) : null}
      </View>
      {kind === "fixed" ? (
        <View style={styles.field}>
          <TextField
            label={t("paymentPages.form.price")}
            value={price}
            onChangeText={setPrice}
            placeholder={fiatPlaceholder(digits, languageTag)}
            monospace
            keyboardType="decimal-pad"
            inputMode="decimal"
            trailing={<Text style={styles.unit}>{currencySymbol(currency, languageTag)}</Text>}
            error={price.trim() !== "" && minor === null ? t("articles.form.priceInvalid") : null}
            disabled={busy}
            testID="payment-page-price"
          />
          <Text style={styles.hint}>{t("paymentPages.form.priceHint")}</Text>
        </View>
      ) : null}
      {failure ? (
        <ErrorMessage testID="payment-page-failure">
          {failure === "tooMany"
            ? t("paymentPages.full", { max: MAX_PAYMENT_PAGES })
            : failure === "noAccount"
              ? t("integrations.errors.noAccount")
              : t("paymentPages.form.failed")}
        </ErrorMessage>
      ) : null}
      <Button onPress={create} disabled={!ready} loading={busy} testID="payment-page-submit">
        {t("paymentPages.form.submit")}
      </Button>
    </>
  );
}

/** How much of a link's fragment shows, on each side of "…". */
const SHORT_LINK = { start: 6, end: 3 } as const;

/** A page's link without its scheme: its host and path whole, the ends of its long fragment. */
function shortPageLink(url: string): string {
  const shown = url.replace(/^https:\/\//, "");
  const start = shown.indexOf("#") + 1;
  return `${shown.slice(0, start + SHORT_LINK.start)}…${shown.slice(-SHORT_LINK.end)}`;
}

/** A page: its QR code, its link, its on-chain addresses (`gauge`), and its removal. */
function PagePanel({
  page,
  gauge,
  onRemove
}: {
  page: PaymentPage;
  gauge: ReactNode;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { notify } = useNotifications();
  // Made once: the account may close while the panel leaves.
  const [url] = useState(() => paymentPageUrl(page) ?? "");

  const copied = () =>
    notify({ tone: "success", title: t("paymentPages.panel.copied"), key: "payment-page-link" });
  const copyFailed = () =>
    notify({ tone: "error", title: t("paymentPages.panel.copyFailed"), key: "payment-page-link" });
  const copy = () => {
    Clipboard.setStringAsync(url).then((done) => (done ? copied() : copyFailed()), copyFailed);
  };
  // Within the tap: browsers only open their share sheet right after a gesture.
  const share = () =>
    void shareUrl(url).then(
      (outcome) => {
        if (outcome === "copied") copied();
      },
      (error: unknown) => logFailure("Sharing a payment page's link failed", error)
    );

  return (
    <>
      <View style={styles.qr}>
        {/* The plate keeps to its own width (QrPlate): centred through this one. */}
        <View>
          <QrPlate
            value={url}
            size={200}
            elevation="flat"
            accessibilityLabel={t("paymentPages.panel.code", { name: page.name })}
          />
        </View>
        <Text
          numberOfLines={1}
          accessibilityLabel={url}
          style={styles.link}
          testID="payment-page-link"
        >
          {shortPageLink(url)}
        </Text>
        <Text style={styles.note}>{t("paymentPages.panel.note")}</Text>
      </View>
      <View style={styles.linkButtons}>
        <Button
          variant="secondary"
          size="lg"
          icon="copy"
          onPress={copy}
          style={styles.linkButton}
          testID="payment-page-copy"
        >
          {t("paymentPages.panel.copy")}
        </Button>
        {canShareUrl(url) ? (
          <Button
            variant="secondary"
            size="lg"
            icon="share-nodes"
            onPress={share}
            style={styles.linkButton}
            testID="payment-page-share"
          >
            {t("paymentPages.panel.share")}
          </Button>
        ) : null}
      </View>
      <View style={styles.separator} />
      {gauge}
      <Button
        variant="destructive"
        size="sm"
        icon="trash-can"
        onPress={onRemove}
        testID="payment-page-remove"
      >
        {t("paymentPages.panel.remove")}
      </Button>
    </>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  section: { gap: space[4] },
  label: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space[5],
    paddingHorizontal: space[2]
  },
  labelText: { ...sans(600), fontSize: type.caption, color: colors.text.secondary },
  used: {
    ...sans(600),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  // As the integrations' (IntegrationsScreen).
  card: {
    backgroundColor: colors.background.surface,
    borderRadius: radius.lg,
    boxShadow: shadow.card,
    paddingLeft: cardInset,
    paddingRight: space[2]
  },
  empty: { paddingVertical: space[6] },
  lead: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },
  leadPhone: { paddingTop: space[6], paddingRight: space[5] },
  row: { flexDirection: "row", alignItems: "center", gap: space[5], height: 62 },
  rowSeparated: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  rowTexts: { flex: 1, minWidth: 0, gap: space[1] },
  rowChevron: { width: control.min, alignItems: "center" },
  pressed: { opacity: 0.6 },
  name: { ...sans(600), fontSize: type.body, color: colors.text.primary },
  detail: { ...sans(500), fontSize: type.caption, color: colors.text.secondary },
  avatar: {
    flexShrink: 0,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle
  },
  // Its label starts where the card's rows do.
  create: { paddingHorizontal: 0 },
  full: {
    flexDirection: "row",
    gap: space[4],
    paddingVertical: space[6],
    paddingRight: space[5]
  },
  fullIcon: { marginTop: 3 },
  fullText: {
    ...sans(500),
    flex: 1,
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },

  // Desktop.
  desktopHead: { flexDirection: "row", alignItems: "center", gap: space[5] },
  desktopTitle: {
    ...sans(700),
    fontSize: type.title,
    letterSpacing: tracked.title,
    color: colors.text.primary
  },
  spring: { flex: 1 },
  head: { flex: 1, flexDirection: "row", alignItems: "center", gap: space[6], height: control.min },
  column: { ...sans(600), fontSize: type.caption, color: colors.text.secondary },
  nameCell: { flex: 2, minWidth: 0 },
  // As the integrations' table.
  addressesCell: { flex: 3, minWidth: 0, maxWidth: COLUMNS.addresses },
  desktopName: { flexDirection: "row", alignItems: "center", gap: space[5] },
  desktopNameText: {
    ...sans(600),
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    color: colors.text.primary
  },
  desktopPrice: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary
  },
  desktopDate: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.secondary
  },
  chevron: { alignItems: "flex-end" },

  // The panel.
  field: { gap: space[3] },
  fieldLabel: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  hint: {
    ...sans(500),
    fontSize: type.caption,
    lineHeight: type.caption * 1.5,
    color: colors.text.secondary
  },
  unit: { ...sans(600), fontSize: type.body, color: colors.text.secondary },
  qr: { alignItems: "center", gap: space[4] },
  link: { ...sans(600), fontSize: type.label, color: colors.text.primary },
  note: {
    ...sans(500),
    maxWidth: 300,
    fontSize: type.caption,
    lineHeight: type.caption * 1.5,
    textAlign: "center",
    color: colors.text.secondary
  },
  linkButtons: { flexDirection: "row", gap: space[5] },
  linkButton: { flex: 1, width: undefined },
  separator: { height: 1, backgroundColor: colors.border.subtle }
}));
