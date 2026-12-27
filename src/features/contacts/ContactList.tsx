import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { AddAction } from "@/components/ui/AddAction";
import { Button } from "@/components/ui/Button";
import { ContactBadge } from "@/components/ui/ContactBadge";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { usePosProfile } from "@/features/terminal/pos";
import type { Contact } from "@/lib/contacts/record";
import { foldText } from "@/lib/text/fold";
import { makeStyles, proseLineHeight, radius, sans, type, useTheme } from "@/theme";

import { KindIcon, targetCaption, targetKind } from "./kind";
import type { ContactsView } from "./useContacts";

/** The contacts whose name holds `query` (case and accents ignored), by name in the device's order. */
export function contactsMatching(
  contacts: readonly Contact[],
  query: string,
  languageTag: string
): Contact[] {
  const folded = foldText(query.trim());
  const collator = new Intl.Collator(languageTag, { sensitivity: "base", numeric: true });
  return contacts
    .filter((contact) => foldText(contact.label).includes(folded))
    .sort((a, b) => collator.compare(a.label, b.label));
}

/**
 * Under "Send"'s field while no recipient is read: the contacts whose name holds what is typed, and
 * "New contact". Never "No contact yet" unless a majority of the relays said so: while they are
 * read, a line says it; when they could not be, a box says so, with "Retry", the field still
 * taking an address. Hidden once the text typed matches no name.
 */
export function ContactList({
  view,
  query,
  onRetry,
  onChoose,
  onAdd
}: {
  view: ContactsView;
  query: string;
  onRetry: () => void;
  onChoose: (contact: Contact) => void;
  onAdd: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const typed = query.trim() !== "";

  if (view.state === "loading") {
    if (typed) return null;
    return (
      <View style={styles.loading} accessibilityLiveRegion="polite" testID="contacts-loading">
        <Spinner size={13} />
        <Text style={styles.caption}>{t("wallet.contacts.loading")}</Text>
      </View>
    );
  }
  if (view.state === "unavailable") {
    if (typed) return null;
    return (
      <View style={styles.box} testID="contacts-unavailable">
        <Text style={styles.boxTitle}>{t("wallet.contacts.unavailableTitle")}</Text>
        <Text style={styles.boxBody}>{t("wallet.contacts.unavailableBody")}</Text>
        <Button
          variant="secondary"
          size="md"
          fullWidth={false}
          style={styles.boxButton}
          onPress={onRetry}
          testID="contacts-retry"
        >
          {t("wallet.retry")}
        </Button>
      </View>
    );
  }

  const shown = contactsMatching(view.contacts, query, languageTag);
  if (typed && shown.length === 0) return null;
  return (
    <View style={styles.group} testID="contacts">
      <View style={styles.header}>
        <Text style={styles.label}>{t("wallet.contacts.title")}</Text>
        {view.contacts.length === 0 ? null : (
          <AddAction label={t("wallet.contacts.add")} onPress={onAdd} testID="contacts-add" />
        )}
      </View>
      {view.contacts.length === 0 ? (
        <View style={styles.box} testID="contacts-empty">
          <Icon name="address-book" size={22} color={colors.text.secondary} />
          <Text style={styles.boxTitle}>{t("wallet.contacts.emptyTitle")}</Text>
          <Text style={styles.boxBody}>{t("wallet.contacts.emptyBody")}</Text>
          <Button
            variant="secondary"
            size="md"
            fullWidth={false}
            style={styles.boxButton}
            icon="user-plus"
            onPress={onAdd}
            testID="contacts-add"
          >
            {t("wallet.contacts.add")}
          </Button>
        </View>
      ) : (
        <View style={styles.list} testID="contacts-list">
          {shown.map((contact, index) => {
            const kind = targetKind(contact.target);
            return (
              <ListRow
                key={contact.id}
                inset={14}
                accessibilityRole="button"
                accessibilityLabel={contact.label}
                onPress={() => onChoose(contact)}
                style={[styles.row, index < shown.length - 1 && styles.rowSeparated]}
                testID={`contact-${contact.id}`}
              >
                <ContactBadge icon={contact.icon} color={contact.color} label={contact.label} />
                <View style={styles.rowTexts}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {contact.label}
                  </Text>
                  <View style={styles.rowCaption}>
                    <KindIcon kind={kind} size={11} color={colors.text.secondary} />
                    <Text style={styles.caption} numberOfLines={1}>
                      {targetCaption(contact.target)}
                    </Text>
                  </View>
                </View>
              </ListRow>
            );
          })}
        </View>
      )}
      {view.partial || view.newerUnreadable ? (
        <View style={styles.notes}>
          {view.partial ? (
            <Text style={styles.caption} testID="contacts-partial">
              {t("wallet.contacts.partial")}
            </Text>
          ) : null}
          {view.newerUnreadable ? (
            <Text style={styles.caption} testID="contacts-newer">
              {t("wallet.contacts.newer")}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ colors, shadow }) => ({
  loading: { flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 4, minHeight: 18 },
  group: { gap: 9 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingLeft: 4
  },
  label: { ...sans(600), fontSize: type.caption, color: colors.text.secondary },
  box: {
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: colors.text.tertiary,
    paddingVertical: 20,
    paddingHorizontal: 18,
    alignItems: "center",
    gap: 8
  },
  boxTitle: { ...sans(700), fontSize: type.body, color: colors.text.primary, textAlign: "center" },
  boxBody: {
    ...sans(400),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary,
    textAlign: "center"
  },
  // A button as wide as its label stands at its parent's start (Button): centred here.
  boxButton: { alignSelf: "center" },
  list: {
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.background.surface,
    boxShadow: `${shadow.card}, inset 0 0 0 1px ${colors.border.faint}`
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 62, paddingVertical: 9 },
  rowSeparated: { borderBottomWidth: 1, borderBottomColor: colors.border.subtle },
  rowTexts: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { ...sans(600), fontSize: 15, color: colors.text.primary },
  rowCaption: { flexDirection: "row", alignItems: "center", gap: 5 },
  caption: { ...sans(500), fontSize: 12, color: colors.text.secondary, flexShrink: 1 },
  notes: { gap: 4, paddingHorizontal: 4 }
}));
