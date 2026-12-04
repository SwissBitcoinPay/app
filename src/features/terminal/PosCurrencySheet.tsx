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
import { BTC_UNIT, SATS_UNIT } from "@/lib/terminal/pos-unit";
import { control, makeStyles, palette, sans, space, type, useTheme } from "@/theme";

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

type Group = { key: string; title: string | null; codes: readonly string[] };

/**
 * "Currency of the till": what the point of sale's keypad, articles, scan and basket count in on
 * this device. The reference currency first, sats and bitcoin, then the currencies chosen last
 * ("Recent", none of the ones above), then every other reference currency in alphabetical order,
 * each by its flag, code and name as in CurrencyPicker (sats and bitcoin by the bitcoin sign and
 * their name); the one counted in is checked. A choice closes the sheet. Bottom sheet on mobile,
 * centred dialog on desktop.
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
  const first = [reference, SATS_UNIT, BTC_UNIT];
  const recentShown = recent.filter((code) => !first.includes(code) && isReferenceCurrency(code));
  const others = REFERENCE_CURRENCIES.filter(
    (code) => !first.includes(code) && !recentShown.includes(code)
  );
  const groups: Group[] = [
    { key: "first", title: null, codes: first },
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
              {group.title !== null ? (
                <View style={[styles.groupTitle, { paddingHorizontal: inset }]}>
                  <Text accessibilityRole="header" style={styles.groupText}>
                    {group.title}
                  </Text>
                </View>
              ) : null}
              {group.codes.map((code) => (
                <UnitRow
                  key={code}
                  code={code}
                  selected={code === value}
                  reference={code === reference}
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

/**
 * One unit, checked when counted in: a currency's flag, code and name ("Reference currency" said
 * of the account's), or the bitcoin sign and the name of sats or bitcoin.
 */
function UnitRow({
  code,
  selected,
  reference,
  inset,
  onPress
}: {
  code: string;
  selected: boolean;
  reference: boolean;
  inset: number;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const weight = selected ? sans(700) : sans(600);
  let content: ReactNode;
  let label: string;
  if (code === SATS_UNIT || code === BTC_UNIT) {
    label = t(code === SATS_UNIT ? "pos.currency.sats" : "pos.currency.btc");
    content = (
      <>
        <View style={styles.lead}>
          <Icon name="bitcoin" size={16} color={palette.orange} />
        </View>
        <Text numberOfLines={1} style={[styles.unitName, weight]}>
          {label}
        </Text>
      </>
    );
  } else {
    const currency = code as ReferenceCurrency;
    const name = t(`currencyNames.${currency}`);
    label = reference ? `${code}, ${name}, ${t("pos.currency.reference")}` : `${code}, ${name}`;
    content = (
      <>
        <Flag code={CURRENCY_FLAG[currency]} />
        <Text style={[styles.code, weight]}>{code}</Text>
        <Text numberOfLines={1} style={styles.name}>
          {name}
        </Text>
        {reference ? (
          <Text numberOfLines={1} style={styles.tag}>
            {t("pos.currency.reference")}
          </Text>
        ) : null}
      </>
    );
  }
  return (
    <ListRow
      inset={inset}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={label}
      onPress={onPress}
      testID={`pos-currency-${code}`}
      style={styles.row}
    >
      {content}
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
  name: { ...sans(500), flex: 1, fontSize: type.body, color: colors.text.secondary },
  tag: { ...sans(500), flexShrink: 0, fontSize: type.caption, color: colors.text.secondary },
  // As wide as a flag (Flag: 24 px).
  lead: { width: 24, alignItems: "center" },
  unitName: { flex: 1, fontSize: type.body, color: colors.text.primary }
}));
