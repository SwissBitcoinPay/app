import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Callout } from "@/components/ui/Callout";
import { Sheet } from "@/components/ui/Sheet";
import { Text } from "@/components/ui/Text";
import { INTEGRATION_LOT_SIZE, MIN_ONCHAIN_SATS } from "@/config/onchain";
import { getDeviceLocale } from "@/lib/locale/device";
import { formatInteger } from "@/lib/locale/format";
import { makeStyles, proseLineHeight, radius, sans, space, tracked, type, useTheme } from "@/theme";

import { gaugeColors, gaugeLevel } from "./AddressGauge";
import type { AddressGaugeState } from "./useAddressGauges";

/**
 * An integration's on-chain addresses in detail, from its gauge: what its orders do with them, how
 * many are available, held by an order or to be replaced, live, and what the merchant can do.
 */
export function AddressGaugeSheet({
  visible,
  name,
  gauge,
  onClose
}: {
  visible: boolean;
  /** The integration's. */
  name: string;
  gauge: AddressGaugeState;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const { t } = useTranslation();
  const [languageTag] = useState(() => getDeviceLocale().languageTag);
  const count = gauge.status === "read" ? gauge : null;
  const fill = count ? gaugeColors(count, colors).fill : colors.background.subtle;
  const inUse = !count
    ? colors.background.subtle
    : count.stale
      ? colors.border.subtle
      : colors.state.unconfirmed.dot;
  const lines = [
    { id: "available", value: count?.available, dot: { backgroundColor: fill } },
    { id: "inUse", value: count?.inUse, dot: { backgroundColor: inUse } },
    { id: "toRenew", value: count?.toRenew, dot: styles.dotToRenew }
  ] as const;
  return (
    <Sheet
      title={t("integrations.addresses.title")}
      subtitle={name}
      closeLabel={t("navigation.close")}
      visible={visible}
      onClose={onClose}
      testID="addresses-sheet"
    >
      <Text style={styles.lead}>
        {t("integrations.addresses.detail.lead", {
          min: formatInteger(MIN_ONCHAIN_SATS, languageTag)
        })}
      </Text>
      {/* Decorative: the lines under it say it. */}
      <View
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.track, !count && gauge.status !== "reading" && styles.trackEmpty]}
      >
        {count ? (
          <>
            {count.available > 0 ? (
              <View style={{ width: share(count.available), backgroundColor: fill }} />
            ) : null}
            <View style={{ width: share(count.inUse), backgroundColor: inUse }} />
          </>
        ) : null}
      </View>
      <View>
        {lines.map(({ id, value, dot }, index) => (
          <View
            key={id}
            accessible
            style={[styles.line, index > 0 && styles.lineSeparated]}
            testID={`addresses-${id}`}
          >
            <View style={[styles.dot, dot]} />
            <Text style={styles.lineLabel}>{t(`integrations.addresses.detail.${id}`)}</Text>
            <Text style={[styles.lineValue, (!count || count.stale) && styles.lineValueUnsure]}>
              {value ?? "–"}
            </Text>
          </View>
        ))}
      </View>
      <Advice gauge={gauge} />
    </Sheet>
  );
}

const share = (count: number) => `${(count / INTEGRATION_LOT_SIZE) * 100}%` as const;

/** What the count means for the shop's customers, and what the merchant can do. */
function Advice({ gauge }: { gauge: AddressGaugeState }) {
  const { t } = useTranslation();
  const testID = "addresses-advice";
  if (gauge.status === "reading") return null;
  if (gauge.status !== "read") {
    return (
      <Callout tone="warning" testID={testID}>
        {t(`integrations.addresses.detail.${gauge.status}`)}
      </Callout>
    );
  }
  const level = gaugeLevel(gauge);
  switch (level) {
    case "stale":
      return (
        <Callout tone="warning" testID={testID}>
          {t("integrations.addresses.detail.stale")}
        </Callout>
      );
    case "empty":
      return (
        <Callout tone="error" title={t("integrations.addresses.detail.emptyTitle")} testID={testID}>
          {gauge.inUse > 0
            ? `${t("integrations.addresses.lightningOnly")} ${t("integrations.addresses.detail.freed")}`
            : t("integrations.addresses.lightningOnly")}
        </Callout>
      );
    case "normal":
      return (
        <Callout tone="success" testID={testID}>
          {t("integrations.addresses.detail.normal")}
        </Callout>
      );
    case "filling":
    case "low": {
      // Low because of its orders, or for want of addresses, which the app asks of the wallet.
      const busy = level === "low" && gauge.inUse > gauge.toRenew;
      return (
        <Callout
          tone="warning"
          icon="clock-regular"
          title={t(`integrations.addresses.detail.${busy ? "busyTitle" : "fillingTitle"}`)}
          testID={testID}
        >
          {t(`integrations.addresses.detail.${busy ? "busy" : "filling"}`)}
        </Callout>
      );
    }
  }
}

const useStyles = makeStyles(({ colors }) => ({
  lead: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },
  track: {
    flexDirection: "row",
    gap: 2,
    height: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.background.subtle,
    overflow: "hidden"
  },
  trackEmpty: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: colors.border.subtle
  },
  line: { flexDirection: "row", alignItems: "center", gap: space[4], minHeight: 36 },
  lineSeparated: { borderTopWidth: 1, borderTopColor: colors.border.subtle },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotToRenew: {
    backgroundColor: colors.background.subtle,
    borderWidth: 1,
    borderColor: colors.text.tertiary
  },
  lineLabel: {
    ...sans(500),
    flex: 1,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary
  },
  lineValue: {
    ...sans(600),
    fontSize: type.label,
    fontVariant: ["tabular-nums"],
    color: colors.text.primary
  },
  lineValueUnsure: { color: colors.text.secondary }
}));
