import type { TFunction } from "i18next";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, View, type ViewInstance } from "react-native";

import { Arrival } from "@/components/ui/Arrival";
import { Button } from "@/components/ui/Button";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Icon } from "@/components/ui/Icon";
import { ListRow } from "@/components/ui/ListRow";
import { Popover } from "@/components/ui/Popover";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { useHover } from "@/components/ui/useHover";
import { DueDateField } from "@/features/invoices/DueDateField";
import { calendarDate } from "@/features/invoices/invoices";
import { relativeDayLabel } from "@/features/table/period-label";
import { usePosProfile } from "@/features/terminal/pos";
import { EXPORT_FIRST_DAY, type DayRange } from "@/features/wallet/export/period";
import { control, makeStyles, radius, sans, space, stroke, tracked, type, useTheme } from "@/theme";

import { daysText } from "./format";
import { SALES_PERIODS, salesDays, type SalesPeriod } from "./period";

const MENU_WIDTH = 320;
/** The check's column, before a period's name. */
const CHECK = 16;

type PeriodPickerProps = {
  period: SalesPeriod;
  /** The days shown, `period`'s. */
  days: DayRange;
  /** The days "Specific dates" starts from. */
  custom: DayRange;
  onChange: (period: SalesPeriod, custom: DayRange) => void;
  desktop: boolean;
};

/**
 * The period of "Statistics", in the screen's header: its name and its days, which open the others,
 * in a menu on a computer, in a sheet on a phone (where it is the screen's title, its days shown
 * with the total). "Specific dates" unfolds its two days there, shown once asked ("Show").
 */
export function PeriodPicker({ period, days, custom, onChange, desktop }: PeriodPickerProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const { languageTag } = usePosProfile();
  const anchor = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  // The name fades in once another period was chosen, not with the screen.
  const [changed, setChanged] = useState(false);
  const { hovered, hoverProps } = useHover();
  const nameOf = (value: SalesPeriod) => periodName(t, value, languageTag);
  const close = () => setOpen(false);
  const choices = (
    <PeriodChoices
      period={period}
      custom={custom}
      nameOf={nameOf}
      onChoose={(next, range) => {
        setChanged(true);
        onChange(next, range);
        close();
      }}
      desktop={desktop}
    />
  );
  const title = t("walletExport.period");
  const button = {
    accessibilityRole: "button",
    accessibilityLabel: `${title}, ${nameOf(period)}`,
    accessibilityState: { expanded: open },
    onPress: () => setOpen(true),
    testID: "stats-period"
  } as const;

  if (desktop) {
    return (
      <View ref={anchor} collapsable={false}>
        <Pressable
          {...button}
          {...hoverProps}
          style={[styles.button, (hovered || open) && styles.buttonOpen]}
        >
          <Icon name="calendar-day" size={14} color={colors.text.secondary} />
          <Arrival key={period} fade={changed} style={styles.named}>
            <Text singleLine style={styles.name}>
              {nameOf(period)}
            </Text>
            <Text singleLine style={styles.days} testID="stats-days">
              {daysText(t, days, languageTag)}
            </Text>
          </Arrival>
          <Icon
            name="chevron-down"
            size={11}
            color={colors.text.secondary}
            style={open && styles.flipped}
          />
        </Pressable>
        <Popover
          visible={open}
          anchor={anchor}
          align="end"
          width={MENU_WIDTH}
          label={title}
          onClose={close}
          testID="stats-periods"
        >
          <ScrollView style={styles.list}>{choices}</ScrollView>
        </Popover>
      </View>
    );
  }
  return (
    <>
      <Pressable
        {...button}
        style={({ pressed }) => [styles.title, pressed && styles.titlePressed]}
      >
        <Text numberOfLines={1} style={styles.screen}>
          {t("navigation.destinations.stats")}
        </Text>
        <Arrival key={period} fade={changed} style={styles.titleLine}>
          <Text numberOfLines={1} style={[styles.name, styles.titleName]}>
            {nameOf(period)}
          </Text>
          <Icon name="chevron-down" size={10} color={colors.text.secondary} />
        </Arrival>
      </Pressable>
      <Sheet
        title={title}
        closeLabel={t("walletExport.close")}
        visible={open}
        onClose={close}
        testID="stats-periods"
      >
        <ScrollView style={styles.list}>{choices}</ScrollView>
      </Sheet>
    </>
  );
}

function periodName(t: TFunction, period: SalesPeriod, languageTag: string): string {
  if (period === "today") return relativeDayLabel(t, languageTag, "today");
  if (period === "custom") return t("walletExport.periods.custom");
  return t(`sales.periods.${period}`);
}

/** Mounted while the menu or the sheet shows: "Specific dates" starts from the days shown. */
function PeriodChoices({
  period,
  custom,
  nameOf,
  onChoose,
  desktop
}: {
  period: SalesPeriod;
  custom: DayRange;
  nameOf: (period: SalesPeriod) => string;
  onChoose: (period: SalesPeriod, custom: DayRange) => void;
  desktop: boolean;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles();
  const { languageTag } = usePosProfile();
  const today = new Date();
  const [exact, setExact] = useState(period === "custom");
  const [range, setRange] = useState(custom);
  const valid = salesDays("custom", today, range) !== null;
  const inset = desktop ? space[5] : space[2];
  const field = (bound: "first" | "last") => (
    <DueDateField
      label={t(bound === "first" ? "walletExport.from" : "walletExport.to")}
      value={range[bound]}
      first={EXPORT_FIRST_DAY}
      last={calendarDate(today)}
      onChange={(day) => setRange((days) => ({ ...days, [bound]: day }))}
      languageTag={languageTag}
      disabled={false}
      invalid={!valid}
      testID={`stats-${bound}`}
    />
  );
  return (
    <>
      <View accessibilityRole="radiogroup" accessibilityLabel={t("walletExport.period")}>
        {SALES_PERIODS.map((value) => {
          const isCustom = value === "custom";
          const chosen = exact ? isCustom : value === period;
          return (
            <View key={value}>
              {isCustom ? <View style={styles.divider} /> : null}
              <ListRow
                inset={inset}
                accessibilityRole="radio"
                accessibilityState={{ checked: chosen }}
                onPress={() => (isCustom ? setExact(true) : onChoose(value, custom))}
                style={[styles.row, desktop ? styles.rowDesktop : styles.rowPhone]}
                testID={`stats-period-${value}`}
              >
                <View style={styles.check}>
                  {chosen ? <Icon name="check" size={13} color={colors.text.accent} /> : null}
                </View>
                <Text numberOfLines={1} style={[styles.rowName, chosen && styles.rowNameChosen]}>
                  {nameOf(value)}
                </Text>
                {isCustom ? (
                  exact ? null : (
                    <Icon name="chevron-right" size={11} color={colors.text.secondary} />
                  )
                ) : (
                  <Text singleLine style={styles.days}>
                    {daysText(t, salesDays(value, today, custom), languageTag)}
                  </Text>
                )}
              </ListRow>
            </View>
          );
        })}
      </View>
      {exact ? (
        <View style={[styles.dates, desktop && styles.datesDesktop]}>
          {field("first")}
          {field("last")}
          {valid ? null : (
            <ErrorMessage testID="stats-dates-invalid">{t("sales.datesInvalid")}</ErrorMessage>
          )}
          <Button
            size={desktop ? "sm" : "md"}
            disabled={!valid}
            onPress={() => onChoose("custom", range)}
            testID="stats-dates-show"
          >
            {t("sales.show")}
          </Button>
        </View>
      ) : null}
    </>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  button: {
    height: control.min,
    flexDirection: "row",
    alignItems: "center",
    gap: space[4],
    paddingHorizontal: space[6],
    borderRadius: radius.pill,
    borderWidth: stroke.control,
    borderColor: colors.border.subtle,
    backgroundColor: colors.background.surface
  },
  buttonOpen: { backgroundColor: colors.background.accentSubtle },
  named: { flexDirection: "row", alignItems: "center", gap: space[4] },
  name: {
    ...sans(700),
    fontSize: type.body,
    letterSpacing: tracked.label,
    color: colors.text.primary
  },
  days: {
    ...sans(500),
    fontSize: type.caption,
    fontVariant: ["tabular-nums"],
    color: colors.text.secondary
  },
  flipped: { transform: [{ rotate: "180deg" }] },
  title: { maxWidth: "100%", height: 52, alignItems: "center", justifyContent: "center" },
  titlePressed: { opacity: 0.6 },
  screen: { ...sans(600), fontSize: 12, lineHeight: 17, color: colors.text.secondary },
  titleLine: { maxWidth: "100%", flexDirection: "row", alignItems: "center", gap: space[3] },
  titleName: { flexShrink: 1, lineHeight: 22 },
  // Takes what is left of the panel's height, then scrolls.
  list: { flexGrow: 0, flexShrink: 1 },
  divider: {
    height: stroke.hairline,
    marginVertical: space[3],
    backgroundColor: colors.border.subtle
  },
  row: { flexDirection: "row", alignItems: "center", gap: space[4], minHeight: control.min },
  rowPhone: { minHeight: 52 },
  // Ends with the fields under it.
  rowDesktop: { paddingRight: space[2] },
  check: { width: CHECK, alignItems: "center" },
  rowName: {
    ...sans(500),
    flex: 1,
    minWidth: 0,
    fontSize: type.body,
    color: colors.text.primary
  },
  rowNameChosen: { ...sans(700) },
  dates: { gap: space[5], paddingTop: space[3] },
  datesDesktop: { paddingHorizontal: space[6], paddingBottom: space[3] }
}));
