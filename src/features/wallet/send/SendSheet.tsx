import * as Clipboard from "expo-clipboard";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { AddAction } from "@/components/ui/AddAction";
import { SatsAmount } from "@/components/ui/AmountBlock";
import { Button } from "@/components/ui/Button";
import { ContactBadge } from "@/components/ui/ContactBadge";
import { formatClock } from "@/components/ui/Countdown";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Icon } from "@/components/ui/Icon";
import { IconButton } from "@/components/ui/IconButton";
import { NotificationAmount } from "@/components/ui/Notification";
import { Sheet } from "@/components/ui/Sheet";
import { SheetPages } from "@/components/ui/sheet-pages";
import { SparkMark } from "@/components/ui/SparkMark";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { UnitSwitch } from "@/components/ui/UnitSwitch";
import { unlockFailureMessage } from "@/features/account/usePasskeyAccount";
import { CopyButton } from "@/features/activity/parts";
import { noteContactPayment } from "@/features/contacts/contact-payments";
import {
  ContactEditor,
  contactForm,
  newContactForm,
  type ContactForm
} from "@/features/contacts/ContactEditor";
import { ContactList, contactsMatching } from "@/features/contacts/ContactList";
import {
  catchUp,
  followKeyPayment,
  notePaying,
  type KeyRecipient
} from "@/features/contacts/extended-key-send";
import { destinationKind, kindGlyph, KindIcon, targetKind } from "@/features/contacts/kind";
import { useContacts } from "@/features/contacts/useContacts";
import { useNotifications } from "@/features/notifications/NotificationsProvider";
import { ReservedNote } from "@/features/sell/ReservedNote";
import { usePosProfile } from "@/features/terminal/pos";
import { holdActivity } from "@/lib/activity";
import type { SendDestination, SentPayment } from "@/lib/breez/types";
import { nowUnix } from "@/lib/clock";
import { sameTargetText, targetText, type Contact } from "@/lib/contacts/record";
import { withCurrency } from "@/lib/locale/currency";
import { logFailure } from "@/lib/log/log";
import { formatFiat, formatSatsGrouped } from "@/lib/terminal/amount";
import { useTheme } from "@/theme";

import { useWalletFormat, type WalletFormat } from "../format";
import { fiatPlaceholder, formatSats } from "./amount";
import { RESULT_DISC, RESULT_RING, Row, useSendStyles as useStyles } from "./layout";
import { Scanner, canScan } from "./Scanner";
import { SendWaiting } from "./SendWaiting";
import { SpeedControl } from "./SpeedControl";
import { useSend, type SendSource, type SendState } from "./useSend";
import { WithdrawPage } from "./WithdrawPage";

/** A contact's editor in the sheet: its title, and the arrow back to "Send". */
export type SendHeader = { title: string; back: { label: string; onPress: () => void } };

/**
 * The contact the payment goes to. `key`, for an extended key's: the address to pay, read from
 * the wallet's history (extended-key-send.ts).
 */
type Chosen = {
  contact: Contact;
  key:
    { state: "reading" } | { state: "ready"; recipient: KeyRecipient } | { state: "failed" } | null;
};

/** The text a contact is saved with for `destination`: its address, or the LNURL typed. */
function destinationText(destination: SendDestination, recipientText: string): string {
  return destination.kind === "lnurlPay" || destination.kind === "bolt11"
    ? recipientText.trim()
    : destination.address;
}

/**
 * "Send" of the wallet screen: a bottom sheet on mobile, a centred dialog on desktop. The recipient
 * alone first; once read, the form adapts to its kind: amount and fees for a Lightning address, the
 * invoice's amount read for a Lightning invoice, the speed too for a Bitcoin address. The passkey
 * is asked at "Send", then the sheet stays until the payment's outcome. An LNURL-withdraw read (a
 * voucher) is received instead (WithdrawPage), under the title "Receive": once its payment came,
 * the sheet closes and "Payment received" tells its amount (none in the discreet mode, `hidden`).
 */
export function SendSheet({
  visible,
  onClose,
  balanceSats,
  onSent,
  hidden
}: {
  visible: boolean;
  onClose: () => void;
  balanceSats: bigint;
  /** A payment left or came (or may have): the wallet's balance and list are read again. */
  onSent: () => void;
  /** The wallet screen's amounts are masked ("Discreet"): so is a notification's. */
  hidden: boolean;
}) {
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const { notify } = useNotifications();
  const format = useWalletFormat();
  const { languageTag } = usePosProfile();
  // Kept here, not in the content: the sheet must not close while a payment is being sent.
  const [locked, setLocked] = useState(false);
  // An LNURL-withdraw shows: the sheet receives.
  const [receiving, setReceiving] = useState(false);
  // A contact's editor shows: its title, and the arrow back to "Send".
  const [header, setHeader] = useState<SendHeader | null>(null);
  const received = (sats: bigint) => {
    const amount = format.fiat(sats) ?? formatSats(sats, languageTag);
    notify({
      tone: "success",
      title: t("wallet.sendSheet.withdraw.received"),
      ...(hidden
        ? {}
        : { body: <NotificationAmount>{amount}</NotificationAmount>, bodyLabel: amount }),
      key: "wallet-withdraw"
    });
    onSent();
    onClose();
  };
  return (
    <Sheet
      title={header?.title ?? (receiving ? t("wallet.sendSheet.withdraw.title") : t("wallet.send"))}
      closeLabel={t("wallet.sendSheet.close")}
      visible={visible}
      onClose={onClose}
      dismissible={!locked}
      back={header && !locked ? header.back : undefined}
      dialogWidth={560}
      testID="send-sheet"
    >
      <SendForm
        desktop={desktop}
        balanceSats={balanceSats}
        onSent={onSent}
        onClose={onClose}
        onLock={setLocked}
        onReceiving={setReceiving}
        onReceived={received}
        onHeader={setHeader}
      />
    </Sheet>
  );
}

/**
 * "Send"'s content, in its sheet, or in another panel: a card's "Withdraw" (CardWalletFlow.tsx),
 * from the card's wallet (`source`), with `aside` under the field while no recipient is read ("To
 * my main balance"), and `readAside` under "Send" once one is read and the form is still being
 * filled ("Empty the card", to that recipient). `underTitle`: right under a sheet's title, its
 * intro as a subtitle. `initialRecipient`: the recipient of a form shown again, read at once.
 * An LNURL-withdraw, where `source` can receive it (SendSource.withdrawLnurl): WithdrawPage, told
 * by `onReceiving`; once its payment came, `onReceived` with what it credited.
 * With `onHeader` (the account's "Send"), the owner's contacts: listed under the field while no
 * recipient is read, chosen, added and edited (ContactEditor, under the title `onHeader` gives).
 */
export function SendForm({
  desktop,
  balanceSats,
  onSent,
  onClose,
  onLock,
  source,
  aside = null,
  readAside,
  underTitle = true,
  initialRecipient,
  onReceiving,
  onReceived,
  onHeader
}: {
  desktop: boolean;
  balanceSats: bigint;
  onSent: () => void;
  onClose: () => void;
  onLock: (locked: boolean) => void;
  /** The wallet the payment leaves: the account's by default (useSend). */
  source?: SendSource;
  aside?: ReactNode;
  readAside?: (read: { destination: SendDestination; recipientText: string }) => ReactNode;
  underTitle?: boolean;
  initialRecipient?: string;
  onReceiving?: (receiving: boolean) => void;
  onReceived?: (sats: bigint) => void;
  onHeader?: (header: SendHeader | null) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const format = useWalletFormat();
  const book = useContacts(onHeader !== undefined);
  const contacts = book.view.state === "ready" ? book.view.contacts : [];
  // The contact chosen in the list, and for an extended key the address it is paid at this time.
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const chooseSeq = useRef(0);
  // The contact's editor, in place of the form.
  const [editor, setEditor] = useState<ContactForm | null>(null);
  // The contact the payment goes to, as the latest render shows it (onSending).
  const payee = useRef<Chosen | null>(null);
  // The recipient read again, from the form: set once `send` exists (beforeSend).
  const retarget = useRef<(text: string) => void>(() => {});
  // Before it leaves to a contact's extended key, its address checked again against the wallet's
  // own history (no relay, no explorer): paid meanwhile from another device, the next one shows
  // with a new quote and nothing leaves. A history that cannot be read keeps the address the
  // choice found.
  const beforeSend = useCallback(async (destination: SendDestination) => {
    const shown = payee.current;
    const target = shown?.contact.target;
    if (shown?.key?.state !== "ready" || target?.kind !== "extendedKey") return;
    const current = shown.key.recipient;
    if (destination.kind !== "bitcoinAddress" || destination.address !== current.address) return;
    let next: KeyRecipient;
    try {
      next = await catchUp(target);
    } catch (error) {
      logFailure("Reading the wallet's payments before paying a contact's key failed", error);
      return;
    }
    if (next.address === current.address) return;
    chooseSeq.current++;
    setChosen({ contact: shown.contact, key: { state: "ready", recipient: next } });
    retarget.current(next.address);
    throw new Error("The contact's address was paid meanwhile");
  }, []);
  const onSending = useCallback((destination: SendDestination, sending: Promise<SentPayment>) => {
    const shown = payee.current;
    if (!shown) return;
    const { contact } = shown;
    const ready = shown.key?.state === "ready" ? shown.key.recipient : null;
    // Only the address the form showed: never another one counted as the contact's.
    const key =
      ready && destination.kind === "bitcoinAddress" && destination.address === ready.address
        ? ready
        : null;
    if (key) notePaying(key);
    sending.then(
      (sent) => {
        noteContactPayment({
          payment: sent.id,
          contact: contact.id,
          label: contact.label,
          icon: contact.icon,
          color: contact.color,
          at: nowUnix()
        });
        if (key) followKeyPayment(contact.id, key, sent.id);
      },
      () => {
        if (key) followKeyPayment(contact.id, key, null);
      }
    );
  }, []);
  const send = useSend({ balanceSats, onSent, source, initialRecipient, beforeSend, onSending });
  const [scanning, setScanning] = useState(false);
  const [pasteError, setPasteError] = useState<"pasteEmpty" | "pasteFailed" | null>(null);
  const busy = send.phase === "confirming" || send.phase === "sending";
  // The sheet cannot be closed while the passkey or the payment runs.
  useEffect(() => {
    onLock(busy);
  }, [busy, onLock]);
  // Nor can the auto-lock close it: the passkey's prompt takes no touch of the app, however long
  // it stays open (another device's passkey), and the payment's outcome would be lost.
  useEffect(() => {
    if (!busy) return;
    return holdActivity();
  }, [busy]);
  const withdrawLnurl = send.wallet.withdrawLnurl;
  const withdraw = send.recipient.state === "withdraw" && withdrawLnurl ? send.recipient : null;
  const receiving = withdraw !== null;
  useEffect(() => {
    onReceiving?.(receiving);
  }, [receiving, onReceiving]);
  // Gone (the sheet closed): "Send" again at the next opening, from its first frame.
  useEffect(() => () => onReceiving?.(false), [onReceiving]);
  const editorTitle = editor
    ? t(editor.contact ? "wallet.contacts.editor.editTitle" : "wallet.contacts.editor.newTitle")
    : null;
  useEffect(() => {
    onHeader?.(
      editorTitle === null
        ? null
        : {
            title: editorTitle,
            back: {
              label: t("wallet.contacts.back"),
              onPress: () => {
                setScanning(false);
                setEditor(null);
              }
            }
          }
    );
  }, [editorTitle, onHeader, t]);
  useEffect(() => () => onHeader?.(null), [onHeader]);

  const { changeRecipient } = send;
  useEffect(() => {
    retarget.current = (text) => changeRecipient(text, "now");
  }, [changeRecipient]);
  const choose = useCallback(
    (contact: Contact) => {
      const seq = ++chooseSeq.current;
      setPasteError(null);
      const { target } = contact;
      if (target.kind !== "extendedKey") {
        setChosen({ contact, key: null });
        changeRecipient(targetText(target), "now");
        return;
      }
      // An extended key: the next address never paid, from the wallet's own history.
      setChosen({ contact, key: { state: "reading" } });
      changeRecipient("", "now");
      catchUp(target).then(
        (recipient) => {
          if (seq !== chooseSeq.current) return;
          setChosen({ contact, key: { state: "ready", recipient } });
          changeRecipient(recipient.address, "now");
        },
        (error: unknown) => {
          if (seq !== chooseSeq.current) return;
          logFailure("Reading the wallet's payments for a contact's key failed", error);
          setChosen({ contact, key: { state: "failed" } });
        }
      );
    },
    [changeRecipient, setPasteError]
  );
  const unchoose = useCallback(() => {
    chooseSeq.current++;
    setChosen(null);
    changeRecipient("", "now");
  }, [changeRecipient]);

  // The contact shown in the field: the one chosen, else the first by name whose destination is
  // the one read (pasted, scanned, typed). Never an invoice: it is paid once.
  const { destination: readDestination, recipientText } = send;
  const readText = readDestination ? destinationText(readDestination, recipientText) : null;
  const matched =
    readText !== null && readDestination?.kind !== "bolt11"
      ? (contactsMatching(
          contacts.filter((contact) => sameTargetText(contact.target, readText)),
          "",
          languageTag
        )[0] ?? null)
      : null;
  const shown: Chosen | null = chosen ?? (matched ? { contact: matched, key: null } : null);
  useEffect(() => {
    payee.current = shown;
  });
  const received = useCallback(
    (sats: bigint) => {
      if (onReceived) onReceived(sats);
      else {
        onSent();
        onClose();
      }
    },
    [onClose, onReceived, onSent]
  );

  const paste = async () => {
    setPasteError(null);
    let text: string;
    try {
      text = await Clipboard.getStringAsync();
    } catch (error) {
      logFailure("Reading the clipboard failed", error);
      setPasteError("pasteFailed");
      return;
    }
    if (!text.trim()) {
      setPasteError("pasteEmpty");
      return;
    }
    send.changeRecipient(text.trim(), "now");
  };

  // The form, its scanner, its outcome, a contact's editor: one fades into the other, this form's
  // state kept (Sheet's pages).
  if (scanning) {
    return (
      <SheetPages page="scan">
        <Scanner
          onScanned={(data) => {
            setScanning(false);
            if (editor) setEditor({ ...editor, text: data });
            else send.changeRecipient(data, "now");
          }}
          onCancel={() => setScanning(false)}
        />
      </SheetPages>
    );
  }

  if (editor) {
    return (
      <SheetPages page="contact">
        <ContactEditor
          form={editor}
          onForm={(change) => setEditor((form) => (form ? change(form) : form))}
          count={contacts.length}
          parse={send.wallet.parseSendInput}
          onScan={() => setScanning(true)}
          onSaved={(contact) => {
            book.changed(contact.id, contact);
            setEditor(null);
            if (chosen?.contact.id === contact.id) choose(contact);
          }}
          onRemoved={(id) => {
            book.changed(id, null);
            setEditor(null);
            if (shown?.contact.id === id) unchoose();
          }}
        />
      </SheetPages>
    );
  }

  // "Add to contacts": an address or an LNURL paid that no contact has yet.
  const canAddContact =
    book.view.state === "ready" && shown === null && readDestination?.kind !== "bolt11";
  const addContact =
    canAddContact && readText !== null ? () => setEditor(newContactForm(readText)) : null;

  if (send.phase === "done" && send.sent) {
    return (
      <SheetPages page="result">
        <Result
          send={send}
          format={format}
          desktop={desktop}
          onClose={onClose}
          contactLabel={shown?.contact.label ?? null}
          onAddContact={addContact}
        />
      </SheetPages>
    );
  }

  if (withdraw && withdrawLnurl) {
    return (
      <SheetPages page="withdraw">
        <WithdrawPage
          // Another code read: its own page, from the start.
          key={withdraw.seq}
          source={withdraw.source}
          withdrawLnurl={withdrawLnurl}
          listPaymentsPage={send.wallet.listPaymentsPage}
          format={format}
          desktop={desktop}
          onClose={onClose}
          onLock={onLock}
          onReceived={received}
        />
      </SheetPages>
    );
  }

  const { recipient, destination } = send;
  // A name being typed is no address refused.
  const naming =
    recipientText.trim() !== "" &&
    contactsMatching(contacts, recipientText, languageTag).length > 0;
  const recipientError = pasteError
    ? t(`wallet.sendSheet.recipientErrors.${pasteError}`)
    : recipient.state === "invalid" && !naming
      ? t(`wallet.sendSheet.recipientErrors.${recipient.code}`)
      : send.expired
        ? t("wallet.sendSheet.recipientErrors.expired")
        : null;
  const listed = onHeader !== undefined;

  return (
    <SheetPages page="form">
      <ScrollView
        // With the intro, the scroll view itself is pulled up under the title: pulling up the intro
        // inside it would clip its first line. The intro still scrolls away, for large text sizes.
        style={[styles.scroll, destination || !underTitle ? null : styles.scrollUnderTitle]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {destination || shown ? null : (
          <Text style={styles.intro} testID="send-intro">
            {listed
              ? canScan
                ? t("wallet.sendSheet.introContacts")
                : t("wallet.sendSheet.introContactsNoScan")
              : canScan
                ? t("wallet.sendSheet.intro")
                : t("wallet.sendSheet.introNoScan")}
          </Text>
        )}
        <View style={styles.recipient}>
          {shown ? (
            <ContactField
              chosen={shown}
              busy={busy}
              onEdit={() => setEditor(contactForm(shown.contact))}
              onClear={unchoose}
              onRetry={() => choose(shown.contact)}
            />
          ) : (
            <TextField
              label={t("wallet.sendSheet.recipient")}
              placeholder={
                listed
                  ? t("wallet.sendSheet.recipientPlaceholderContacts")
                  : t("wallet.sendSheet.recipientPlaceholder")
              }
              value={send.recipientText}
              // Disabled while the passkey or the payment runs: the outcome names this recipient.
              disabled={busy}
              onChangeText={
                busy
                  ? undefined
                  : (text) => {
                      setPasteError(null);
                      send.changeRecipient(text);
                    }
              }
              icon={(destination && kindGlyph(destinationKind(destination))) ?? undefined}
              leading={
                destination?.kind === "sparkAddress" ? (
                  <SparkMark size={14} color={colors.text.secondary} />
                ) : undefined
              }
              error={recipientError}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="off"
              // On a phone, the keyboard would hide the contacts: focused only without any.
              autoFocus={
                desktop ||
                !listed ||
                (book.view.state === "ready" && book.view.contacts.length === 0)
              }
              trailing={
                busy ? null : (
                  <RecipientTools
                    onPaste={() => void paste()}
                    onScan={() => {
                      setPasteError(null);
                      setScanning(true);
                    }}
                    testID="send"
                  />
                )
              }
              testID="send-recipient"
            />
          )}
          {shown ? null : <RecipientStatus send={send} />}
          {addContact && send.phase === "edit" ? (
            <View style={styles.saveContact}>
              <AddAction
                label={t("wallet.contacts.saveAs")}
                icon="user"
                onPress={addContact}
                testID="send-save-contact"
              />
            </View>
          ) : null}
        </View>

        {listed && !destination && !shown && recipient.state !== "withdraw" ? (
          <ContactList
            view={book.view}
            query={recipientText}
            onRetry={book.retry}
            onChoose={choose}
            onAdd={() => setEditor(newContactForm())}
          />
        ) : null}

        {destination ? (
          <Form send={send} reserves={source === undefined} format={format} desktop={desktop} />
        ) : aside !== null ? (
          <View style={desktop ? styles.asideDesktop : null}>{aside}</View>
        ) : null}

        {destination ? (
          <Actions send={send} format={format} desktop={desktop} onClose={onClose} />
        ) : null}
        {destination && readAside && send.phase === "edit" ? (
          <View style={desktop ? styles.asideDesktop : null}>
            {readAside({ destination, recipientText: send.recipientText })}
          </View>
        ) : null}
      </ScrollView>
    </SheetPages>
  );
}

/**
 * In the recipient's field: "Paste" and "Scan", icons only (no button under the field), the
 * scanner's where a camera can scan. `testID`: the form's prefix (`<prefix>-paste`,
 * `<prefix>-scan`). Also CardDrain's.
 */
export function RecipientTools({
  onPaste,
  onScan,
  testID
}: {
  onPaste: () => void;
  onScan: () => void;
  testID: string;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.tools}>
      <IconButton
        icon="paste"
        label={t("wallet.sendSheet.paste")}
        size={16}
        color={colors.text.accent}
        style={canScan ? undefined : styles.toolLast}
        onPress={onPaste}
        testID={`${testID}-paste`}
      />
      {canScan ? (
        <IconButton
          icon="qrcode"
          label={t("wallet.sendSheet.scan")}
          size={16}
          color={colors.text.accent}
          style={styles.toolLast}
          onPress={onScan}
          testID={`${testID}-scan`}
        />
      ) : null}
    </View>
  );
}

/**
 * The field once a contact is the recipient: its disc and its name, "Edit" and "Remove" (another
 * recipient then); under it, where it is paid: its address, or an extended key's next address.
 */
function ContactField({
  chosen,
  busy,
  onEdit,
  onClear,
  onRetry
}: {
  chosen: Chosen;
  busy: boolean;
  onEdit: () => void;
  onClear: () => void;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const { contact, key } = chosen;
  return (
    <>
      <TextField
        label={t("wallet.sendSheet.recipient")}
        value={contact.label}
        editable={false}
        disabled={busy}
        leading={
          <View style={styles.contactBadge}>
            <ContactBadge
              icon={contact.icon}
              color={contact.color}
              label={contact.label}
              size={28}
            />
          </View>
        }
        trailing={
          busy ? null : (
            <View style={styles.tools}>
              <IconButton
                icon="pen"
                label={t("wallet.contacts.edit")}
                size={15}
                color={colors.text.accent}
                onPress={onEdit}
                testID="send-contact-edit"
              />
              <IconButton
                icon="xmark"
                label={t("wallet.contacts.clear")}
                size={16}
                color={colors.text.secondary}
                style={styles.toolLast}
                onPress={onClear}
                testID="send-contact-clear"
              />
            </View>
          )
        }
        testID="send-recipient"
      />
      {key === null ? (
        <View style={styles.status} testID="send-contact-target">
          <KindIcon kind={targetKind(contact.target)} size={12} color={colors.success.fg} />
          <Text style={styles.statusTarget} numberOfLines={1} ellipsizeMode="middle">
            {targetText(contact.target)}
          </Text>
        </View>
      ) : key.state === "reading" ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          <Spinner size={13} />
          <Text style={styles.statusReading}>{t("wallet.contacts.keyReading")}</Text>
        </View>
      ) : key.state === "failed" ? (
        <View style={styles.quoteFailed} testID="send-contact-failed">
          <ErrorMessage>{t("wallet.contacts.keyFailed")}</ErrorMessage>
          <Button
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={onRetry}
            testID="send-contact-retry"
          >
            {t("wallet.retry")}
          </Button>
        </View>
      ) : (
        <View style={styles.keyAddress} testID="send-contact-address">
          <View style={styles.keyAddressTexts}>
            <Text style={styles.keyAddressTitle}>
              {t("wallet.contacts.keyAddress", { index: key.recipient.index })}
            </Text>
            <Text style={styles.keyAddressValue} selectable>
              {key.recipient.address}
            </Text>
          </View>
          <CopyButton
            copy={() => Clipboard.setStringAsync(key.recipient.address)}
            label={t("wallet.contacts.copyAddress")}
            copiedLabel={t("wallet.contacts.addressCopied")}
            what="a contact's address"
            testID="send-contact-copy"
          />
        </View>
      )}
    </>
  );
}

/** Under the field: the kind read, with its sign, or the read in progress. */
function RecipientStatus({ send }: { send: SendState }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  if (send.recipient.state === "reading") {
    return (
      <View style={styles.status} accessibilityLiveRegion="polite">
        <Spinner size={13} />
        <Text style={styles.statusReading}>{t("wallet.sendSheet.reading")}</Text>
      </View>
    );
  }
  if (!send.destination || send.expired) return null;
  return (
    <View style={styles.status} testID="send-kind">
      <KindIcon kind={destinationKind(send.destination)} size={12} color={colors.success.fg} />
      <Text style={styles.statusRead}>
        {t(`wallet.sendSheet.kinds.${destinationKind(send.destination)}`)}
      </Text>
    </View>
  );
}

/** The form for the kind read: the invoice's amount, else the amount to send. */
function Form({
  send,
  reserves,
  format,
  desktop
}: {
  send: SendState;
  /** From the account's wallet, where the share that waits for its sale is set aside. */
  reserves: boolean;
  format: WalletFormat;
  desktop: boolean;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag, profile } = usePosProfile();
  const destination = send.destination;
  if (!destination) return null;
  const locked = send.phase !== "edit";
  const issue = send.amountIssue?.kind;
  const reserved = (
    <ReservedNote over={reserves && (issue === "aboveBalance" || issue === "feesAboveBalance")} />
  );
  const fixedInvoice = destination.kind === "bolt11" && destination.amountSats !== null;
  // A balance in the unit being typed (in francs for an invoice of its own amount), to compare
  // it with the amount at a glance: francs rounded down, as francs typed become sats rounded up
  // (fiatToSats), so that typing the figure shown never goes above the balance. Only in the
  // currency of the francs typed: another display currency would relabel them (useSend).
  const balanceWords = (sats: bigint): string =>
    (fixedInvoice || (send.unit === "fiat" && send.fiatCurrency === profile.currency)
      ? format.fiat(sats, "", "down")
      : null) ?? formatSats(sats, languageTag);
  const balanceAfter =
    desktop && send.balanceAfterSats !== null && send.amountIssue === null
      ? balanceWords(send.balanceAfterSats)
      : null;

  return (
    <View style={styles.form}>
      {fixedInvoice && destination.amountSats !== null ? (
        <View style={styles.invoice} testID="send-invoice">
          {destination.description ? (
            <Text style={styles.invoiceDescription}>{destination.description}</Text>
          ) : null}
          {format.fiat(destination.amountSats) !== null ? (
            <Text style={[styles.invoiceFiat, desktop && styles.invoiceFiatDesktop]}>
              {format.fiat(destination.amountSats)}
            </Text>
          ) : null}
          <View style={styles.invoiceSats}>
            <SatsAmount value={formatSatsGrouped(destination.amountSats)} size={16} />
          </View>
          {reserved}
        </View>
      ) : (
        <View style={styles.amount}>
          <TextField
            label={t("wallet.sendSheet.amount")}
            value={send.amountText}
            disabled={locked}
            onChangeText={locked ? undefined : send.setAmountText}
            placeholder={send.unit === "fiat" ? fiatPlaceholder(send.fiatDigits, languageTag) : "0"}
            keyboardType={send.unit === "fiat" ? "decimal-pad" : "number-pad"}
            inputMode={send.unit === "fiat" ? "decimal" : "numeric"}
            error={amountError(send, t, languageTag)}
            trailing={
              <UnitSwitch
                unit={send.unit === "fiat" ? send.fiatCurrency : "sats"}
                label={
                  send.unit === "fiat"
                    ? t("wallet.sendSheet.switchToSats")
                    : t("wallet.sendSheet.switchToFiat", { currency: send.fiatCurrency })
                }
                enabled={send.canSwitchUnit && !locked}
                onPress={send.switchUnit}
                testID="send-unit"
              />
            }
            testID="send-amount"
          />
          <View style={styles.amountSub}>
            <Equivalent send={send} format={format} />
            <Text style={styles.caption} numberOfLines={1} testID="send-available">
              {t("wallet.sendSheet.available", { amount: balanceWords(send.balanceSats) })}
            </Text>
          </View>
          {reserved}
        </View>
      )}

      {destination.kind === "bitcoinAddress" ? (
        <View style={styles.speed}>
          <Text style={styles.fieldLabel}>{t("wallet.sendSheet.speed")}</Text>
          <SpeedControl
            value={send.speed}
            onChange={send.setSpeed}
            locked={locked}
            testID="send-speed"
          />
        </View>
      ) : null}

      <View>
        {destination.kind === "bolt11" ? (
          <Row label={t("wallet.sendSheet.expiresIn")}>
            <Text style={styles.clock}>{formatClock(send.secondsLeft)}</Text>
          </Row>
        ) : null}
        <Row label={t("wallet.sendSheet.fee")}>
          {send.feeSats !== null ? (
            <SatsAmount value={formatSatsGrouped(send.feeSats)} size={13.5} showIcon={false} />
          ) : send.quote.state === "preparing" ? (
            <Text style={styles.rowPending}>{t("wallet.sendSheet.feePreparing")}</Text>
          ) : (
            <Text style={styles.rowPending}>—</Text>
          )}
        </Row>
        {balanceAfter !== null ? (
          <Row label={t("wallet.sendSheet.balanceAfter")}>
            <Text style={styles.rowValue} testID="send-balance-after">
              {balanceAfter}
            </Text>
          </Row>
        ) : null}
      </View>
      {send.quote.state === "failed" ? (
        <View style={styles.quoteFailed}>
          <ErrorMessage>{t("wallet.sendSheet.quoteFailed")}</ErrorMessage>
          {/* Nothing else would prepare it again for an invoice of its own amount: no field. */}
          <Button
            variant="secondary"
            size="md"
            fullWidth={false}
            onPress={send.retryQuote}
            testID="send-quote-retry"
          >
            {t("wallet.retry")}
          </Button>
        </View>
      ) : null}
    </View>
  );
}

/** The amount in the other unit, under the field: sats under francs, francs under sats. */
function Equivalent({ send, format }: { send: SendState; format: WalletFormat }) {
  const styles = useStyles();
  if (send.requestedSats === null) return <View />;
  if (send.unit === "fiat") {
    return (
      <SatsAmount value={formatSatsGrouped(send.requestedSats)} size={12.5} showIcon={false} />
    );
  }
  const fiat = format.fiat(send.requestedSats);
  return fiat !== null ? <Text style={styles.caption}>{fiat}</Text> : <View />;
}

function amountError(send: SendState, t: TFunction, languageTag: string): string | null {
  const issue = send.amountIssue;
  if (!issue) return null;
  switch (issue.kind) {
    case "belowMin":
      return t("wallet.sendSheet.amountErrors.belowMin", {
        amount: formatSats(issue.sats, languageTag)
      });
    case "aboveMax":
      return t("wallet.sendSheet.amountErrors.aboveMax", {
        amount: formatSats(issue.sats, languageTag)
      });
    default:
      return t(`wallet.sendSheet.amountErrors.${issue.kind}`);
  }
}

/**
 * The amount as the form shows it: an invoice's in francs (else sats), the francs typed, or the
 * sats typed. Null while there is none.
 */
function useAmountWords(send: SendState, format: WalletFormat): string | null {
  const { languageTag } = usePosProfile();
  const destination = send.destination;
  if (destination?.kind === "bolt11" && destination.amountSats !== null) {
    return format.fiat(destination.amountSats) ?? formatSats(destination.amountSats, languageTag);
  }
  // In the currency they were typed in, whatever the display currency is now (useSend).
  if (send.unit === "fiat" && send.typedFiatMinor !== null && send.typedFiatMinor > 0) {
    const figure = formatFiat(send.typedFiatMinor, send.fiatDigits, languageTag);
    return withCurrency(figure, send.fiatCurrency, languageTag);
  }
  if (send.unit === "sats" && send.requestedSats !== null && send.requestedSats > 0n) {
    return formatSats(send.requestedSats, languageTag);
  }
  return null;
}

/** What the button names: "Pay 23.70 CHF" for an invoice, else "Send 142.20 CHF". */
function useAmountLabel(send: SendState, format: WalletFormat): string {
  const { t } = useTranslation();
  const amount = useAmountWords(send, format);
  if (amount === null) return t("wallet.send");
  const fixed = send.destination?.kind === "bolt11" && send.destination.amountSats !== null;
  return fixed ? t("wallet.sendSheet.pay", { amount }) : t("wallet.sendSheet.send", { amount });
}

/** The failure of the last attempt, then "Send": alone on mobile, after "Cancel" on desktop. */
function Actions({
  send,
  format,
  desktop,
  onClose
}: {
  send: SendState;
  format: WalletFormat;
  desktop: boolean;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const label = useAmountLabel(send, format);
  const failure = send.failure;
  const message =
    failure?.kind === "passkey"
      ? unlockFailureMessage(failure.failure, t)
      : failure?.kind === "noRate"
        ? t("wallet.sendSheet.noRate")
        : failure?.kind === "record"
          ? t("wallet.sendSheet.recordFailed")
          : failure?.kind === "moved"
            ? t("wallet.contacts.keyMoved")
            : failure?.kind === "send"
              ? t("wallet.sendSheet.sendFailed")
              : null;

  const waiting =
    send.phase === "confirming" || send.phase === "sending" ? (
      <SendWaiting phase={send.phase} testID="send-waiting" />
    ) : null;

  const primary = (
    <Button
      icon="paper-plane"
      size={desktop ? "md" : "lg"}
      fullWidth={!desktop}
      style={desktop ? styles.sendDesktop : undefined}
      disabled={!send.canSend}
      onPress={() => void send.send()}
      testID="send-confirm"
    >
      {label}
    </Button>
  );

  return (
    <View style={styles.actions}>
      {message ? <ErrorMessage testID="send-failure">{message}</ErrorMessage> : null}
      {waiting ??
        (desktop ? (
          <View style={styles.actionsDesktop}>
            <Button
              variant="secondary"
              size="md"
              fullWidth={false}
              style={styles.cancelDesktop}
              onPress={onClose}
            >
              {t("wallet.sendSheet.cancel")}
            </Button>
            {primary}
          </View>
        ) : (
          primary
        ))}
    </View>
  );
}

/**
 * The payment's outcome: a disc, the state, the amount and its recipient, then a note. The same
 * frame for every outcome, so that a pending payment turning completed or failed changes only its
 * disc, its title, its note and its button. Pending, the spinner turns around the disc while the
 * payment is followed (useSend); once it is no longer followed, the ring stops and the note says
 * where its outcome will show. Sent (completed, on-chain), the point of sale's paid disc: tinted,
 * a check. Nothing is finished while it is pending: "Close", not the filled "Done".
 */
function Result({
  send,
  format,
  desktop,
  onClose,
  contactLabel,
  onAddContact
}: {
  send: SendState;
  format: WalletFormat;
  desktop: boolean;
  onClose: () => void;
  /** The contact paid: named in place of its address. */
  contactLabel: string | null;
  /** "Add to contacts", for a recipient no contact has. */
  onAddContact: (() => void) | null;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const amount = useAmountWords(send, format);
  const destination = send.destination;
  const outcome = outcomeOf(send.sent?.status ?? "pending", destination);
  const stalled = outcome === "pending" && send.followEnded;
  const sent = outcome === "completed" || outcome === "onchain";
  const recipient = contactLabel ?? (destination ? recipientName(destination) : "");
  const recipientLine =
    recipient === ""
      ? t("wallet.sendSheet.kinds.bolt11")
      : t(sent ? "wallet.sendSheet.result.recipientSent" : "wallet.sendSheet.result.recipientTo", {
          recipient
        });
  const title = t(`wallet.sendSheet.result.${stalled ? "stalled" : outcome}Title`);
  const note =
    outcome === "completed"
      ? null
      : t(`wallet.sendSheet.result.${stalled ? "stalled" : outcome}Body`);
  const titleColor = sent
    ? colors.success.fg
    : outcome === "failed"
      ? colors.danger.fg
      : colors.text.primary;

  let disc: ReactNode;
  if (outcome === "pending") {
    disc = (
      // The same view in every outcome, its background and testID changing while the sheet shows:
      // never flattened, as Android crashed when that changed in a sheet (OverlayModal).
      <View
        collapsable={false}
        style={styles.resultDisc}
        testID={stalled ? "send-result-stalled" : undefined}
      >
        {stalled ? (
          <View
            collapsable={false}
            style={[styles.resultRing, { borderColor: colors.border.subtle }]}
          />
        ) : (
          <View collapsable={false} style={styles.resultRingBox} testID="send-result-following">
            <Spinner size={RESULT_DISC} thickness={RESULT_RING} />
          </View>
        )}
        <View
          collapsable={false}
          style={[
            styles.resultInner,
            {
              backgroundColor: stalled ? colors.background.subtle : colors.background.accentSubtle
            }
          ]}
        >
          <Icon
            name={
              stalled
                ? "clock-regular"
                : destination?.kind === "sparkAddress"
                  ? "right-left"
                  : "bolt"
            }
            size={28}
            color={stalled ? colors.text.secondary : colors.text.accent}
          />
        </View>
      </View>
    );
  } else {
    const tone = sent ? colors.success : colors.danger;
    disc = (
      <View
        collapsable={false}
        style={[styles.resultDisc, styles.resultFull, { backgroundColor: tone.bg }]}
      >
        <Icon name={sent ? "check" : "xmark"} size={34} color={tone.fg} />
      </View>
    );
  }

  return (
    <View style={styles.content} testID={`send-result-${outcome}`}>
      <View style={styles.result}>
        {disc}
        <View style={styles.resultText} accessibilityLiveRegion="polite">
          <Text style={[styles.resultTitle, { color: titleColor }]}>{title}</Text>
          {amount ? <Text style={styles.resultAmount}>{amount}</Text> : null}
          <Text style={styles.resultRecipient}>{recipientLine}</Text>
          {note ? <Text style={styles.resultNote}>{note}</Text> : null}
        </View>
        {onAddContact && outcome !== "failed" ? (
          <AddAction
            label={t("wallet.contacts.addFromResult")}
            icon="user"
            onPress={onAddContact}
            testID="send-add-contact"
          />
        ) : null}
      </View>
      {outcome === "pending" ? (
        <Button
          variant="secondary"
          size={desktop ? "md" : "lg"}
          fullWidth
          onPress={onClose}
          testID="send-done"
        >
          {t("wallet.sendSheet.close")}
        </Button>
      ) : (
        <Button size={desktop ? "md" : "lg"} fullWidth onPress={onClose} testID="send-done">
          {t("wallet.sendSheet.result.done")}
        </Button>
      )}
    </View>
  );
}

/**
 * What the outcome says of a payment the SDK returned, read again while it was pending. A Bitcoin
 * address's is "onchain", sent, whether the SDK reads it pending or completed: spark-sdk 0.32.0
 * returns a withdrawal only once Spark's provider took its payout on
 * (spark/src/services/coop_exit.rs, `request_payout`: `CoopExitAcceptance::Accepted`, else an
 * error); its pending is the transfer to the provider not settled yet
 * (breez-sdk/core/src/models/adaptors.rs). Neither proves the transaction confirmed (Accepted holds
 * from `CompleteRequestReceived` on): the network's confirmation is said as still to come. A
 * failure read later still shows as one. Elsewhere (Lightning, Spark), a pending payment is still
 * on its way and may yet fail: "Payment in progress".
 */
type SendOutcome = "completed" | "onchain" | "pending" | "failed";

function outcomeOf(
  status: "completed" | "pending" | "failed",
  destination: SendDestination | null
): SendOutcome {
  if (status === "failed") return "failed";
  return destination?.kind === "bitcoinAddress" ? "onchain" : status;
}

/** Who was paid, for the outcome: the address, the LNURL's domain, the invoice's description. */
function recipientName(destination: SendDestination): string {
  switch (destination.kind) {
    case "lightningAddress":
      return destination.address;
    case "lnurlPay":
      return destination.domain;
    case "bolt11":
      return destination.description ?? "";
    case "bitcoinAddress":
    case "sparkAddress": {
      const { address } = destination;
      return address.length > 16 ? `${address.slice(0, 8)}…${address.slice(-6)}` : address;
    }
  }
}
