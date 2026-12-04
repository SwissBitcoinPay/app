import { Fragment, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { Flag } from "@/components/ui/Flag";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet, useSheetInset } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import {
  isReferenceCurrency,
  REFERENCE_CURRENCIES,
  type ReferenceCurrency
} from "@/config/payout-currencies";
import { CURRENCY_FLAG } from "@/lib/currencies";
import { control, makeStyles, sans, space, type, useTheme } from "@/theme";

type PosCurrencySheetProps = {
  visible: boolean;
  /** The account's reference currency: first, the till's default. */
  reference: string;
  /** The unit the till counts in (PosUnit.code). */
  value: string;
  /** The fiat currencies chosen last on this device, the newest first. */
  recent: readonly string[];
  onSelect: (code: string) => void;
  onClose: () => void;
};

const ROW = control.md;

type Group = { key: string; title: string; codes: readonly string[] };

/**
 * "Currency of the till": what the point of sale's keypad, articles, scan and basket count in on
 * this device. The reference currency first, then the currencies chosen last ("Recent", none of
 * the ones above), then every other reference currency in alphabetical order, each by its flag,
 * code and name as in CurrencyPicker; the one counted in is checked. A choice closes the sheet.
 * Bottom sheet on mobile, centred dialog on desktop.
 */
export function PosCurrencySheet({
  visible,
  reference,
  value,
  recent,
  onSelect,
  onClose
}: PosCurrencySheetProps) {
  const { t } = useTranslation();
  const styles = useStyles();
  const inset = useSheetInset();
  const first = [reference];
  const recentShown = recent.filter((code) => !first.includes(code) && isReferenceCurrency(code));
  const others = REFERENCE_CURRENCIES.filter(
    (code) => !first.includes(code) && !recentShown.includes(code)
  );
  const groups: Group[] = [
    { key: "reference", title: t("pos.currency.reference"), codes: first },
    { key: "recent", title: t("pos.currency.recent"), codes: recentShown },
    { key: "others", title: t("pos.currency.others"), codes: others }
  ];
  return (
    <Sheet
      title={t("pos.currency.title")}
      closeLabel={t("currencyPicker.close")}
      visible={visible}
      onClose={onClose}
      testID="pos-currency-sheet"
    >
      {/* As wide as the panel: its rows are pressed up to its edges (ListRow). */}
      <ScrollView style={[styles.list, { marginHorizontal: -inset }]}>
        {groups.map((group) =>
          group.codes.length === 0 ? null : (
            <Fragment key={group.key}>
              <View style={[styles.groupTitle, { paddingHorizontal: inset }]}>
                <Text accessibilityRole="header" style={styles.groupText}>
                  {group.title}
                </Text>
              </View>
              {group.codes.map((code) => (
                <UnitRow
                  key={code}
                  code={code}
                  selected={code === value}
                  inset={inset}
                  onPress={() => {
                    onSelect(code);
                    onClose();
                  }}
                />
              ))}
            </Fragment>
          )
        )}
      </ScrollView>
    </Sheet>
  );
}

/** One unit: a currency's flag, code and name, checked when counted in. */
function UnitRow({
  code,
  selected,
  inset,
  onPress
}: {
  code: string;
  selected: boolean;
  inset: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const currency = code as ReferenceCurrency;
  const name = t(`currencyNames.${currency}`);
  const lead: ReactNode = <Flag code={CURRENCY_FLAG[currency]} />;
  return (
    <ListRow
      inset={inset}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${code}, ${name}`}
      onPress={onPress}
      testID={`pos-currency-${code}`}
      style={styles.row}
    >
      {lead}
      <Text style={[styles.code, selected ? sans(700) : sans(600)]}>{code}</Text>
      <Text numberOfLines={1} style={styles.name}>
        {name}
      </Text>
      {selected ? <Icon name="check" size={14} color={colors.text.accent} /> : null}
    </ListRow>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  list: { flexGrow: 0 },
  groupTitle: { paddingTop: space[5], paddingBottom: space[2] },
  groupText: { ...sans(600), fontSize: type.fieldLabel, color: colors.text.secondary },
  row: {
    height: ROW,
    flexDirection: "row",
    alignItems: "center",
    gap: space[5],
    borderBottomWidth: 1,
    borderBottomColor: colors.border.subtle
  },
  code: { width: 40, fontSize: type.body, color: colors.text.primary },
  name: { ...sans(500), flex: 1, fontSize: type.body, color: colors.text.secondary }
}));
