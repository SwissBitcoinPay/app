import * as Clipboard from "expo-clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View } from "react-native";

import { Button } from "@/components/ui/Button";
import {
  ContactBadge,
  contactColorOf,
  contactFill,
  contactIconOf,
  contactMark
} from "@/components/ui/ContactBadge";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { HardwareWalletMark } from "@/components/ui/HardwareWalletMark";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import {
  CONTACT_COLORS,
  CONTACT_ICONS,
  CONTACT_INITIAL_ICON,
  CONTACT_LABEL_MAX_LENGTH,
  CONTACT_MAX_SCAN_ADDRESSES,
  CONTACT_SCAN_RETRY_DELAYS_MS,
  DEFAULT_CONTACT_ICON,
  type ContactColor,
  type ContactIcon
} from "@/config/contacts";
import { CopyButton } from "@/features/activity/parts";
import { pauseClock } from "@/features/migration/TransferProgress";
import { usePosProfile } from "@/features/terminal/pos";
import { RecipientTools } from "@/features/wallet/send/SendSheet";
import { PARSE_DELAY_MS } from "@/features/wallet/send/useSend";
import { SendError } from "@/lib/breez/errors";
import type { SendDestination } from "@/lib/breez/types";
import { nowUnix } from "@/lib/clock";
import { targetText, type Contact, type ContactTarget } from "@/lib/contacts/record";
import { formatInteger } from "@/lib/locale/format";
import { logFailure } from "@/lib/log/log";
import type { PacePause } from "@/lib/onchain/pace";
import {
  extendedKeyAddress,
  parseExtendedKey,
  scriptOfPrefix,
  type ExtendedKeyPrefix
} from "@/lib/onchain/extended-key";
import { secureRandomBytes } from "@/lib/random";
import { makeStyles, palette, proseLineHeight, radius, sans, type, useTheme } from "@/theme";

import { addContact, ContactsError, removeContact, updateContact } from "./contacts";
import { findFirstUnusedIndex, KeyScanTooLongError } from "./extended-key-scan";
import { KindIcon, targetKind, type RecipientKind } from "./kind";

/** What the editor shows, kept by "Send" while its scanner shows in its place. */
export type ContactForm = {
  contact: Contact | null;
  label: string;
  icon: ContactIcon;
  color: ContactColor;
  text: string;
};

/** The icons offered: the name's initial, then the glyphs. */
const ICON_CHOICES: readonly ContactIcon[] = [CONTACT_INITIAL_ICON, ...CONTACT_ICONS];

/** A colour of CONTACT_COLORS at random, each as likely: a byte past the last full round is redrawn. */
function randomContactColor(): ContactColor {
  const limit = 256 - (256 % CONTACT_COLORS.length);
  for (;;) {
    const byte = secureRandomBytes(1)[0];
    if (byte < limit) return CONTACT_COLORS[byte % CONTACT_COLORS.length];
  }
}

/**
 * A new contact's form, its destination `text` already typed ("Save as a contact"): its name's
 * initial, a colour drawn once.
 */
export function newContactForm(text = ""): ContactForm {
  return {
    contact: null,
    label: "",
    icon: DEFAULT_CONTACT_ICON,
    color: randomContactColor(),
    text
  };
}

export function contactForm(contact: Contact): ContactForm {
  return {
    contact,
    label: contact.label,
    icon: contactIconOf(contact.icon),
    color: contactColorOf(contact.color),
    text: targetText(contact.target)
  };
}

/** The destination typed, as read. */
type Read =
  | { state: "empty" }
  | { state: "reading" }
  | { state: "invalid"; message: string }
  | { state: "fixed"; target: ContactTarget }
  | { state: "key"; key: string; prefix: ExtendedKeyPrefix };

/**
 * Where the look for an extended key's first unused address stands. `retrying`: it failed after
 * `read` addresses, tried again at `until` (Unix ms).
 */
type Scan =
  | { state: "idle" }
  | { state: "scanning"; read: number; pause: PacePause | null }
  | { state: "found"; index: number }
  | { state: "retrying"; read: number; until: number }
  | { state: "tooLong" };

/** A destination read by "Send"'s reader as a contact's, or why it cannot be one. */
function fixedTarget(destination: SendDestination, text: string): ContactTarget | null {
  switch (destination.kind) {
    case "bolt11":
      return null;
    case "lnurlPay":
      return { kind: "lnurlPay", lnurl: text };
    default:
      return { kind: destination.kind, address: destination.address };
  }
}

/**
 * "New contact", "Edit the contact": its name, its destination (an address, an LNURL or an extended
 * public key; never an invoice: it is paid once), its icon and its colour. An extended key's first
 * address never paid is looked for on the explorer and shown for information: saved with it, the
 * next payment goes there. `count`: the contacts listed (MAX_CONTACTS).
 */
export function ContactEditor({
  form,
  onForm,
  count,
  parse,
  onScan,
  onSaved,
  onRemoved
}: {
  form: ContactForm;
  onForm: (change: (form: ContactForm) => ContactForm) => void;
  count: number;
  /** "Send"'s reader (SendSource.parseSendInput). */
  parse: (text: string) => Promise<SendDestination>;
  onScan: () => void;
  onSaved: (contact: Contact) => void;
  onRemoved: (id: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  // What "Send"'s reader answered for the text `text` (the latest only).
  const [answer, setAnswer] = useState<{ text: string; read: Read } | null>(null);
  // What the look for the key `for` (its key, format and round) told last.
  const [looked, setLooked] = useState<{ for: string; scan: Scan; at: number } | null>(null);
  const [scanRound, setScanRound] = useState(0);
  // The failures in a row of the look for `for` (its key and format): the rank of the last wait
  // (CONTACT_SCAN_RETRY_DELAYS_MS), and the addresses read when it failed.
  const retries = useRef<{ for: string; step: number; read: number } | null>(null);
  const [now, setNow] = useState(Date.now);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const { contact, text } = form;
  const typed = text.trim();

  // The destination: an extended key read here, a contact's own destination unchanged taken as it
  // is, anything else by "Send"'s reader after a pause in typing.
  const extended = useMemo(() => parseExtendedKey(typed), [typed]);
  const own =
    contact && contact.target.kind !== "extendedKey" && targetText(contact.target) === typed
      ? contact.target
      : null;
  const asked = typed !== "" && !extended && !own;
  let read: Read;
  if (typed === "") read = { state: "empty" };
  else if (extended) read = { state: "key", key: extended.key, prefix: extended.prefix };
  else if (own) read = { state: "fixed", target: own };
  else read = answer?.text === typed ? answer.read : { state: "reading" };

  useEffect(() => {
    if (!asked) return;
    let stale = false;
    const answered = (next: Read) => {
      if (!stale) setAnswer({ text: typed, read: next });
    };
    const timer = setTimeout(() => {
      parse(typed).then(
        (destination) => {
          const target = fixedTarget(destination, typed);
          answered(
            target
              ? { state: "fixed", target }
              : { state: "invalid", message: t("wallet.contacts.editor.invoice") }
          );
        },
        (error: unknown) => {
          if (stale) return;
          logFailure("Reading a contact's destination failed", error, false);
          const code = error instanceof SendError ? error.code : "failed";
          answered({
            state: "invalid",
            message: t(
              `wallet.sendSheet.recipientErrors.${code === "withdraw" ? "unsupported" : code}`
            )
          });
        }
      );
    }, PARSE_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [asked, parse, t, typed]);

  const key = extended;
  // The contact's own key: its format and count go on, nothing to look for. Any other key's format
  // is its prefix's.
  const keptKey =
    key && contact?.target.kind === "extendedKey" && contact.target.key === key.key
      ? contact.target
      : null;
  const script = keptKey ? keptKey.script : key ? scriptOfPrefix(key.prefix) : null;

  // The key's first address never paid, looked for once its key is known.
  const lookKey = key && script !== null && !keptKey ? key.key : null;
  const lookFor = lookKey === null ? null : `${lookKey}:${script}:${scanRound}`;
  const scan: Scan =
    lookFor === null
      ? { state: "idle" }
      : looked?.for === lookFor
        ? looked.scan
        : { state: "scanning", read: 0, pause: null };
  useEffect(() => {
    if (lookKey === null || lookFor === null || script === null) return;
    const abort = new AbortController();
    const look = `${lookKey}:${script}`;
    if (retries.current?.for !== look) retries.current = null;
    let read = 0;
    const tell = (next: Scan) => {
      if (!abort.signal.aborted) setLooked({ for: lookFor, scan: next, at: Date.now() });
    };
    findFirstUnusedIndex(lookKey, script, {
      signal: abort.signal,
      onProgress: (progress) => {
        read = progress.read;
        tell({ state: "scanning", ...progress });
      }
    }).then(
      (index) => {
        if (!abort.signal.aborted) retries.current = null;
        tell({ state: "found", index });
      },
      (error: unknown) => {
        if (abort.signal.aborted) return;
        if (error instanceof KeyScanTooLongError) {
          tell({ state: "tooLong" });
          return;
        }
        logFailure("Looking for a contact's first unused address failed", error);
        // A try that read further waits the first delay again; one that did not, the next one.
        const last = retries.current;
        const step =
          last && read <= last.read
            ? Math.min(last.step + 1, CONTACT_SCAN_RETRY_DELAYS_MS.length - 1)
            : 0;
        retries.current = { for: look, step, read };
        tell({ state: "retrying", read, until: Date.now() + CONTACT_SCAN_RETRY_DELAYS_MS[step] });
      }
    );
    return () => abort.abort();
  }, [lookFor, lookKey, script]);

  // A failed look tried again once its wait is over; never while another key is looked for, nor
  // once the editor is left.
  const retryAt = scan.state === "retrying" ? scan.until : null;
  useEffect(() => {
    if (retryAt === null) return;
    const timer = setTimeout(
      () => setScanRound((round) => round + 1),
      Math.max(0, retryAt - Date.now())
    );
    return () => clearTimeout(timer);
  }, [retryAt]);

  // The pause's or the wait's countdown, from the time it was told at the latest.
  const counting = (scan.state === "scanning" && scan.pause !== null) || retryAt !== null;
  useEffect(() => {
    if (!counting) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [counting]);
  const clock = Math.max(now, looked?.at ?? 0);

  let target: ContactTarget | null = null;
  if (read.state === "fixed") target = read.target;
  else if (keptKey) target = keptKey;
  else if (key && script !== null && scan.state === "found") {
    target = {
      kind: "extendedKey",
      key: key.key,
      script,
      nextIndex: scan.index,
      indexedAt: nowUnix()
    };
  }
  const label = form.label.trim();
  const canSave = !saving && !removing && label !== "" && target !== null;

  const failureText = (error: unknown) =>
    t(
      `wallet.contacts.editor.errors.${error instanceof ContactsError ? error.code : "unreachable"}`
    );

  const save = () => {
    if (!canSave || !target) return;
    setSaving(true);
    setFailure(null);
    const draft = { label, icon: form.icon, color: form.color, target };
    (contact ? updateContact(contact, draft) : addContact(draft, count)).then(
      (saved) => {
        setSaving(false);
        onSaved(saved);
      },
      (error: unknown) => {
        logFailure("Saving a contact failed", error);
        setSaving(false);
        setFailure(failureText(error));
      }
    );
  };

  const remove = () => {
    if (!contact) return;
    setRemoving(true);
    setFailure(null);
    removeContact(contact).then(
      () => {
        setRemoving(false);
        setConfirming(false);
        onRemoved(contact.id);
      },
      (error: unknown) => {
        logFailure("Removing a contact failed", error);
        setRemoving(false);
        setConfirming(false);
        setFailure(failureText(error));
      }
    );
  };

  const paste = async () => {
    let pasted = "";
    try {
      pasted = (await Clipboard.getStringAsync()).trim();
    } catch (error) {
      logFailure("Reading the clipboard failed", error);
    }
    if (pasted !== "") onForm((shown) => ({ ...shown, text: pasted }));
  };

  const kind: RecipientKind | null =
    read.state === "fixed" ? targetKind(read.target) : key ? "extendedKey" : null;
  const firstIndex = keptKey ? null : scan.state === "found" ? scan.index : null;
  const readCount = (count: number) =>
    t("wallet.contacts.editor.read", { count, formatted: formatInteger(count, languageTag) });

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <TextField
        label={t("wallet.contacts.editor.name")}
        placeholder={t("wallet.contacts.editor.namePlaceholder")}
        value={form.label}
        onChangeText={(value) => onForm((shown) => ({ ...shown, label: value }))}
        maxLength={CONTACT_LABEL_MAX_LENGTH}
        leading={
          <View style={styles.leading}>
            <ContactBadge icon={form.icon} color={form.color} label={form.label} size={28} />
          </View>
        }
        autoFocus={contact === null}
        testID="contact-name"
      />

      <View style={styles.block}>
        <TextField
          label={t("wallet.contacts.editor.destination")}
          placeholder={t("wallet.contacts.editor.destinationPlaceholder")}
          value={form.text}
          onChangeText={(value) => onForm((shown) => ({ ...shown, text: value }))}
          error={read.state === "invalid" ? read.message : null}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          trailing={
            <RecipientTools onPaste={() => void paste()} onScan={onScan} testID="contact" />
          }
          testID="contact-destination"
        />
        {read.state === "reading" ? (
          <View style={styles.status}>
            <Spinner size={13} />
            <Text style={styles.statusReading}>{t("wallet.sendSheet.reading")}</Text>
          </View>
        ) : kind ? (
          <View style={styles.status} testID="contact-kind">
            <KindIcon kind={kind} size={12} color={colors.success.fg} />
            <Text style={styles.statusRead}>
              {t(`wallet.sendSheet.kinds.${kind}`, { prefix: key?.prefix })}
            </Text>
          </View>
        ) : null}
      </View>

      {scan.state === "scanning" || scan.state === "retrying" ? (
        <View style={styles.box} accessibilityLiveRegion="polite" testID="contact-scanning">
          <View style={styles.boxLine}>
            <Spinner size={13} />
            <Text style={styles.boxTitle}>
              {scan.state === "retrying"
                ? t("wallet.contacts.editor.retrying", { time: pauseClock(scan.until - clock) })
                : scan.pause
                  ? t(
                      scan.pause.reason === "silent"
                        ? "wallet.contacts.editor.retrying"
                        : "wallet.contacts.editor.paused",
                      { time: pauseClock(scan.pause.until - clock) }
                    )
                  : t("wallet.contacts.editor.scanning")}
            </Text>
          </View>
          {scan.read > 0 ? <Text style={styles.hint}>{readCount(scan.read)}</Text> : null}
        </View>
      ) : scan.state === "tooLong" ? (
        <ErrorMessage testID="contact-scan-failed">
          {t("wallet.contacts.editor.tooLong", {
            formatted: formatInteger(CONTACT_MAX_SCAN_ADDRESSES, languageTag)
          })}
        </ErrorMessage>
      ) : key && script !== null && firstIndex !== null ? (
        <FirstAddress
          address={extendedKeyAddress(key.key, script, firstIndex)}
          index={firstIndex}
        />
      ) : null}

      <View style={styles.block}>
        <Text style={styles.fieldLabel}>{t("wallet.contacts.editor.icon")}</Text>
        <View style={styles.choices} accessibilityRole="radiogroup">
          {ICON_CHOICES.map((icon) => {
            const chosen = icon === form.icon;
            const color = chosen ? colors.text.accent : colors.text.secondary;
            const { glyph, initial, brand } = contactMark(icon, form.label);
            return (
              <Pressable
                key={icon}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                accessibilityLabel={t(`wallet.contacts.editor.icons.${icon}`)}
                onPress={() => onForm((shown) => ({ ...shown, icon }))}
                style={[styles.iconChoice, chosen && styles.chosen]}
                testID={`contact-icon-${icon}`}
              >
                {brand ? (
                  <HardwareWalletMark brand={brand} size={20} color={color} />
                ) : initial !== "" ? (
                  <Text style={[styles.iconInitial, { color }]}>{initial}</Text>
                ) : (
                  <Icon name={glyph} size={16} color={color} />
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.block}>
        <Text style={styles.fieldLabel}>{t("wallet.contacts.editor.color")}</Text>
        <View style={styles.choices} accessibilityRole="radiogroup">
          {CONTACT_COLORS.map((color) => {
            const chosen = color === form.color;
            return (
              <Pressable
                key={color}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                accessibilityLabel={t(`wallet.contacts.editor.colors.${color}`)}
                onPress={() => onForm((shown) => ({ ...shown, color }))}
                style={[styles.colorChoice, chosen && styles.chosen]}
                testID={`contact-color-${color}`}
              >
                <View style={[styles.swatch, { backgroundColor: contactFill(colors, color) }]}>
                  {chosen ? <Icon name="check" size={12} color={palette.white} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={styles.actions}>
        {failure ? <ErrorMessage testID="contact-failure">{failure}</ErrorMessage> : null}
        <Button
          icon="check"
          disabled={!canSave}
          loading={saving}
          onPress={save}
          testID="contact-save"
        >
          {t("wallet.contacts.editor.save")}
        </Button>
        {contact ? (
          <Button
            variant="destructive"
            icon="trash-can"
            disabled={saving || removing}
            onPress={() => setConfirming(true)}
            testID="contact-remove"
          >
            {t("wallet.contacts.editor.remove")}
          </Button>
        ) : null}
      </View>
      {contact ? (
        <ConfirmDialog
          visible={confirming}
          title={t("wallet.contacts.editor.removeTitle", { name: contact.label })}
          body={t("wallet.contacts.editor.removeBody")}
          confirmLabel={t("wallet.contacts.editor.removeConfirm")}
          confirmIcon="trash-can"
          cancelLabel={t("wallet.contacts.editor.removeCancel")}
          onConfirm={remove}
          working={removing}
          onCancel={() => setConfirming(false)}
          confirmTestID="contact-remove-confirm"
        />
      ) : null}
    </ScrollView>
  );
}

/** The first address an extended key's contact will be paid to, for information. */
function FirstAddress({ address, index }: { address: string; index: number }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.box} testID="contact-first-address">
      <Text style={styles.boxTitle}>{t("wallet.contacts.editor.first", { index })}</Text>
      <View style={styles.boxLine}>
        <Text style={styles.address} selectable>
          {address}
        </Text>
        <CopyButton
          copy={() => Clipboard.setStringAsync(address)}
          label={t("wallet.contacts.copyAddress")}
          copiedLabel={t("wallet.contacts.addressCopied")}
          what="a contact's address"
          testID="contact-first-copy"
        />
      </View>
      <Text style={styles.hint}>{t("wallet.contacts.editor.firstHint")}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { gap: 18 },
  // The disc as far from the field's left edge as from its top and bottom (12 px inside).
  leading: { marginLeft: -6 },
  block: { gap: 8 },
  status: { flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 4, minHeight: 18 },
  statusRead: { ...sans(600), fontSize: type.fieldLabel, color: colors.success.fg },
  statusReading: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  fieldLabel: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  hint: {
    ...sans(500),
    fontSize: 12.5,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },
  box: {
    borderRadius: radius.md,
    backgroundColor: colors.background.subtle,
    padding: 14,
    gap: 6
  },
  boxLine: { flexDirection: "row", alignItems: "center", gap: 8 },
  boxTitle: { ...sans(600), fontSize: 13.5, color: colors.text.primary, flexShrink: 1 },
  address: { ...sans(500), fontSize: 13.5, color: colors.text.primary, flex: 1 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  iconChoice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.background.subtle,
    borderWidth: 2,
    borderColor: "transparent"
  },
  iconInitial: { ...sans(700), fontSize: 16 },
  colorChoice: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent"
  },
  swatch: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center"
  },
  chosen: { borderColor: colors.text.accent },
  actions: { gap: 12 }
}));
