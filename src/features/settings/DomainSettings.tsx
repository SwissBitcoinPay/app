import * as Clipboard from "expo-clipboard";
import { Redirect, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Keyboard, ScrollView, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { Sheet } from "@/components/ui/Sheet";
import { StatusPill } from "@/components/ui/StatusPill";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { getAccountTeamKeys } from "@/features/account/session";
import { useDeviceDomain, type DeviceDomain } from "@/features/domain-proof/device-domain";
import {
  checkOwnDomain,
  removeDomain,
  setDomain,
  type OwnDomainCheck
} from "@/features/domain-proof/owner";
import { useUnlocked } from "@/features/navigation/lock";
import { usePosProfile } from "@/features/terminal/pos";
import type { DnsCheck } from "@/lib/domain-proof/dns";
import { dnsRecordOf } from "@/lib/domain-proof/keys";
import { logFailure } from "@/lib/log/log";
import type { MerchantSettings, SettingsDomain } from "@/lib/settings/merchant";
import { deriveLinkOwner } from "@/lib/team/keys";
import { isCardHolderProfile, isMemberProfile } from "@/lib/terminal/model";
import {
  makeStyles,
  mono,
  radius,
  sans,
  space,
  stroke,
  type PaymentState,
  type,
  useTheme
} from "@/theme";

import { SettingsError } from "./account-settings";
import { SettingBlock } from "./fields";
import {
  SettingsCard,
  SettingsPage,
  SettingsRow,
  useSettingsFailure,
  useSettingsSaved
} from "./parts";
import { tabHref, useOpenOnRequest } from "./search/focus";
import { useAccountSettings } from "./useAccountSettings";

/*
 * "Verified domain" of "Settings › Identity" (src/features/domain-proof/): the owner types the
 * business's domain, then creates the TXT record this page gives at the domain's host, and
 * "Verify" reads it from the DNS resolvers as the payers' pages do. Its state: pending (no record
 * found yet), verified, not found (a check that found nothing), proof lost (a record found once, no
 * longer: the badge is hidden), or a check that could not tell (the state before stays, an error
 * says why). "Remove the domain" asks first. The owner's only, as the rest of "Identity": a phone
 * shows it on a page of its own (/settings/domain), a computer in a dialog, as "Bitcoin node".
 */

/** The state of the proof shown, by what was last read of it. */
export type DomainStatus = "pending" | "verified" | "notFound" | "lost";

/** The pill of each state: its colours and label. */
const PILLS: Record<DomainStatus, PaymentState> = {
  pending: "open",
  verified: "settled",
  notFound: "underpaid",
  lost: "canceled"
};

/**
 * The state of the proof of `domain`, by what was last read of it (`known`: verified or absent;
 * null when not read, or not told), `explicit` when the owner asked ("Verify"): a record absent is
 * "lost" once found before, "notFound" when the owner asked, else still to create. Not read: as
 * found before, or pending.
 */
export function domainStatus(
  domain: SettingsDomain,
  known: Exclude<DnsCheck, "unknown"> | null,
  explicit: boolean
): DomainStatus {
  if (known === "verified") return "verified";
  if (known === "absent") {
    return domain.provenAt !== null ? "lost" : explicit ? "notFound" : "pending";
  }
  return domain.provenAt !== null ? "verified" : "pending";
}

/** What this device last read of `domain` (device-domain.ts), when it is of that domain. */
function knownOf(
  device: DeviceDomain | null,
  domain: SettingsDomain
): "verified" | "absent" | null {
  if (device?.domain !== domain.name) return null;
  return device.dns === "verified" || device.dns === "absent" ? device.dns : null;
}

/** "Verified domain" in "Identity": a row that opens the page (phone) or the dialog (computer). */
export function DomainBlock({ settings }: { settings: MerchantSettings }) {
  const { t } = useTranslation();
  const router = useRouter();
  const desktop = useIsDesktop();
  const device = useDeviceDomain();
  const [open, setOpen] = useState(false);
  // A computer's search: "Domain name" opens the dialog.
  useOpenOnRequest("domain", () => setOpen(true));
  const domain = settings.domain;
  const status = domain ? domainStatus(domain, knownOf(device, domain), false) : null;
  return (
    <SettingBlock
      title={t("settings.domain.title")}
      description={t("settings.domain.description")}
      anchor="domain"
    >
      <SettingsCard>
        <SettingsRow
          icon="globe"
          label={domain ? domain.name : t("settings.domain.add")}
          caption={
            status === null
              ? t("settings.domain.none")
              : t(
                  status === "lost"
                    ? "settings.domain.captions.lostRow"
                    : `settings.domain.captions.${status}`
                )
          }
          captionWarning={status === "lost"}
          onPress={() => (desktop ? setOpen(true) : router.push("/settings/domain"))}
          testID="domain-row"
        />
      </SettingsCard>
      <DomainDialog visible={open} onClose={() => setOpen(false)} settings={settings} />
    </SettingBlock>
  );
}

/** A phone: the page over the whole window, back to "Identity". */
export function DomainScreen() {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { profile } = usePosProfile();
  const settings = useAccountSettings();
  const unlocked = useUnlocked(isMemberProfile(profile) ? "" : profile.walletId);
  if (desktop) return <Redirect href={tabHref("identity", "domain")} />;
  if (
    isMemberProfile(profile) ||
    isCardHolderProfile(profile) ||
    !unlocked ||
    !settings ||
    settings.signUp !== "done"
  ) {
    return <Redirect href="/settings" />;
  }
  return (
    <SettingsPage title={t("settings.domain.title")} testID="settings-page-domain">
      <DomainContent settings={settings} framed="page" />
    </SettingsPage>
  );
}

/** A computer: the same in a dialog of "Identity" (Sheet mounts it while it shows). */
export function DomainDialog({
  visible,
  onClose,
  settings
}: {
  visible: boolean;
  onClose: () => void;
  settings: MerchantSettings;
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  return (
    <Sheet
      title={t("settings.domain.title")}
      closeLabel={t("settings.close")}
      visible={visible}
      onClose={onClose}
      dialogWidth={560}
      testID="domain-dialog"
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.dialogBody}
        keyboardShouldPersistTaps="handled"
      >
        <DomainContent settings={settings} framed="dialog" />
      </ScrollView>
    </Sheet>
  );
}

/** The last check of this page: of which domain, its result, whether the owner asked for it. */
type Check = { name: string; result: OwnDomainCheck; explicit: boolean };

function DomainContent({
  settings,
  framed
}: {
  settings: MerchantSettings;
  framed: "page" | "dialog";
}) {
  const { t } = useTranslation();
  const styles = useStyles();
  const saved = useSettingsSaved();
  const fail = useSettingsFailure();
  const device = useDeviceDomain();
  const domain = settings.domain;
  const [text, setText] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [checking, setChecking] = useState(false);
  const [removal, setRemoval] = useState<"asking" | "removing" | null>(null);
  // The TXT record the owner creates: from the account's link owner key.
  const owner = useMemo(() => {
    const team = getAccountTeamKeys();
    return team ? deriveLinkOwner(team).publicKey : null;
  }, []);
  const name = domain?.name ?? null;

  // "Verify": the button waits for it, an error says when it could not tell.
  const verify = async () => {
    if (name === null) return;
    setChecking(true);
    try {
      const result = await checkOwnDomain();
      if (result !== null) setCheck({ name, result, explicit: true });
    } finally {
      setChecking(false);
    }
  };
  // Read once the page shows a domain, quietly: its state follows, no error is shown.
  useEffect(() => {
    if (name === null) return;
    let alive = true;
    void checkOwnDomain().then((result) => {
      if (alive && result !== null) {
        setCheck((before) =>
          before?.name === name && before.explicit ? before : { name, result, explicit: false }
        );
      }
    });
    return () => {
      alive = false;
    };
  }, [name]);

  const save = async () => {
    Keyboard.dismiss();
    setFieldError(null);
    setSaving(true);
    try {
      const changed = await setDomain(text);
      setText("");
      saved("settings-domain", t("settings.domain.savedTitle"), changed.domain?.name, {
        verbatim: true
      });
    } catch (error) {
      if (error instanceof SettingsError && error.code === "invalid") {
        setFieldError(t("settings.domain.invalid"));
      } else {
        fail(error, "settings-domain");
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setRemoval("removing");
    try {
      await removeDomain();
      setCheck(null);
      saved("settings-domain", t("settings.domain.removedTitle"));
    } catch (error) {
      fail(error, "settings-domain");
    } finally {
      setRemoval(null);
    }
  };

  if (domain === null) {
    return (
      <>
        <SettingBlock description={t("settings.domain.description")}>
          <View style={styles.field}>
            <TextField
              label={t("settings.domain.field")}
              value={text}
              onChangeText={(value) => {
                setText(value);
                setFieldError(null);
              }}
              placeholder={t("settings.domain.placeholder")}
              monospace
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              keyboardType="url"
              inputMode="url"
              returnKeyType="done"
              onSubmitEditing={() => void save()}
              disabled={saving}
              error={fieldError}
              testID="domain-field"
            />
            <Text style={styles.hint}>{t("settings.domain.hint")}</Text>
          </View>
        </SettingBlock>
        <Button
          variant="primary"
          loading={saving}
          onPress={() => void save()}
          fullWidth={framed === "page"}
          testID="domain-save"
        >
          {t("settings.save")}
        </Button>
      </>
    );
  }

  const current = check?.name === domain.name ? check : null;
  const known =
    current?.result === "verified" || current?.result === "absent"
      ? current.result
      : knownOf(device, domain);
  const status = domainStatus(domain, known, current?.explicit === true);
  // The owner asked, and it could not tell: the resolvers, or the relays (the claim).
  const failed =
    current?.explicit === true && (current.result === "unknown" || current.result === "relays");
  const record = owner ? dnsRecordOf(domain.name, owner) : null;
  const dialog = framed === "dialog";

  return (
    <>
      <SettingBlock description={t("settings.domain.description")}>
        <View style={[styles.status, dialog && styles.outlined]} testID="domain-status">
          <Icon name="globe" size={14} color={styles.statusIcon.color} />
          <View style={styles.statusTexts}>
            <Text style={styles.statusDomain} numberOfLines={1}>
              {domain.name}
            </Text>
            <Text style={styles.statusCaption} numberOfLines={1}>
              {t(`settings.domain.captions.${status}`)}
            </Text>
          </View>
          <View testID={`domain-pill-${status}`}>
            <StatusPill
              state={PILLS[status]}
              label={t(`settings.domain.pills.${status}`)}
              size="sm"
            />
          </View>
        </View>
        {failed ? (
          <Callout tone="error" title={t("settings.domain.unknownTitle")} testID="domain-result">
            {current?.result === "relays"
              ? t("settings.errors.unreachable")
              : t("settings.domain.unknownBody")}
          </Callout>
        ) : status === "verified" ? (
          <Callout tone="success" title={t("settings.domain.verifiedTitle")} testID="domain-result">
            {t("settings.domain.verifiedBody", { domain: domain.name })}
          </Callout>
        ) : status === "notFound" ? (
          <Callout tone="warning" title={t("settings.domain.notFoundTitle")} testID="domain-result">
            {t("settings.domain.notFoundBody")}
          </Callout>
        ) : status === "lost" ? (
          <Callout tone="error" title={t("settings.domain.lostTitle")} testID="domain-result">
            {t("settings.domain.lostBody", { domain: domain.name })}
          </Callout>
        ) : null}
      </SettingBlock>

      {record ? (
        <SettingBlock
          title={t("settings.domain.record")}
          description={t(
            status === "verified" ? "settings.domain.recordKeep" : "settings.domain.recordCreate"
          )}
        >
          <View style={[styles.record, dialog && styles.outlined]} testID="domain-record">
            <RecordRow label={t("settings.domain.type")} value="TXT" />
            <View style={styles.rule} />
            <RecordRow
              label={t("settings.domain.name")}
              value={record.name}
              copyLabel={t("settings.domain.copyName")}
              testID="domain-record-name"
            />
            <View style={styles.rule} />
            <RecordRow
              label={t("settings.domain.value")}
              value={record.value}
              copyLabel={t("settings.domain.copyValue")}
              testID="domain-record-value"
            />
          </View>
        </SettingBlock>
      ) : null}

      <View style={styles.actions}>
        <Button
          variant={status === "verified" ? "secondary" : "primary"}
          icon="arrows-rotate"
          loading={checking}
          disabled={removal !== null}
          onPress={() => void verify()}
          fullWidth={!dialog}
          testID="domain-verify"
        >
          {t(status === "verified" ? "settings.domain.verifyAgain" : "settings.domain.verify")}
        </Button>
        <Button
          variant="destructive"
          icon="trash-can"
          disabled={checking || removal !== null}
          onPress={() => setRemoval("asking")}
          fullWidth={!dialog}
          testID="domain-remove"
        >
          {t("settings.domain.remove")}
        </Button>
      </View>
      <ConfirmDialog
        visible={removal !== null}
        title={t("settings.domain.removeTitle")}
        body={t("settings.domain.removeBody", { domain: domain.name })}
        confirmLabel={t("settings.domain.removeConfirm")}
        confirmIcon="trash-can"
        cancelLabel={t("common.cancel")}
        working={removal === "removing"}
        onConfirm={() => void remove()}
        onCancel={() => setRemoval(null)}
        testID="domain-remove-dialog"
        confirmTestID="domain-remove-confirm"
      />
    </>
  );
}

/** How long "Copied" shows in place of a row's copy button. */
const COPIED_MS = 2500;

/** A line of the DNS record: its label, its value whole (monospace), and a copy button. */
function RecordRow({
  label,
  value,
  copyLabel,
  testID
}: {
  label: string;
  value: string;
  copyLabel?: string;
  testID?: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => {
    Clipboard.setStringAsync(value).then(
      () => setCopied(true),
      (error: unknown) => logFailure("Copying the DNS record failed", error)
    );
  };
  return (
    <View style={styles.recordRow} testID={testID}>
      <View style={styles.recordText}>
        <Text style={styles.recordLabel}>{label}</Text>
        <Text style={styles.recordValue} selectable testID={testID && `${testID}-text`}>
          {value}
        </Text>
      </View>
      {copyLabel ? (
        copied ? (
          <View style={styles.copied} accessibilityLiveRegion="polite">
            <Icon name="check" size={12} color={colors.state.settled.fg} />
            <Text style={styles.copiedLabel}>{t("settings.domain.copied")}</Text>
          </View>
        ) : (
          <IconButton
            icon="copy-regular"
            label={copyLabel}
            color={colors.text.accent}
            onPress={copy}
            testID={testID && `${testID}-copy`}
          />
        )
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  field: { gap: space[3] },
  hint: {
    ...sans(500),
    paddingHorizontal: 4,
    fontSize: type.caption,
    lineHeight: type.caption * 1.4,
    color: colors.text.secondary
  },
  // The domain and its state, as a card of the settings (SettingsCard), raised on the page.
  status: {
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    minHeight: 64,
    paddingVertical: space[5],
    paddingHorizontal: 18,
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card
  },
  // On a dialog's white: ringed rather than raised.
  outlined: {
    boxShadow: "none",
    borderWidth: stroke.hairline,
    borderColor: colors.border.subtle
  },
  statusIcon: { color: colors.text.secondary },
  statusTexts: { flex: 1, minWidth: 0, gap: 2 },
  statusDomain: { ...mono(600), fontSize: type.label, color: colors.text.primary },
  statusCaption: { ...sans(500), fontSize: type.caption, color: colors.text.secondary },
  // The record, as the payer's receipt (pay.tsx): label over value, a copy button on the right.
  record: {
    borderRadius: radius.lg,
    backgroundColor: colors.background.surface,
    boxShadow: shadow.card,
    paddingVertical: 4,
    paddingLeft: 18,
    paddingRight: 6
  },
  rule: { height: stroke.hairline, marginRight: 12, backgroundColor: colors.border.faint },
  recordRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
  recordText: { flex: 1, minWidth: 0, gap: 2 },
  recordLabel: { ...sans(600), fontSize: 12, color: colors.text.secondary },
  recordValue: { ...mono(500), fontSize: type.label, color: colors.text.primary },
  copied: {
    height: 32,
    marginRight: 6,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.state.settled.bg
  },
  copiedLabel: { ...sans(700), fontSize: type.caption, color: colors.state.settled.fg },
  actions: { gap: space[5] },
  // As the node's dialog (BitcoinNodeScreen): scrolls within the dialog's height.
  scroll: { flexGrow: 0, flexShrink: 1 },
  dialogBody: { gap: 30 }
}));
