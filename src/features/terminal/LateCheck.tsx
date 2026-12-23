import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Countdown } from "@/components/ui/Countdown";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Text } from "@/components/ui/Text";
import { LNURL_TIMEOUT_MS } from "@/lib/lightning/lnurl";
import {
  gutter,
  makeStyles,
  proseLineHeight,
  sans,
  space,
  tracked,
  tracking,
  type,
  useTheme
} from "@/theme";

import { EXPIRY_GRACE_SECONDS } from "./invoice";

/*
 * A sale ended with nothing received: its invoices are still checked for 2 minutes, a payment of
 * them may still be reported (EXPIRY_GRACE_SECONDS, `lateUntil` of useSale). What the point of sale
 * (src/app/(app)/pos/charge.tsx) and the payer's page (src/app/pay.tsx) show meanwhile (a blank
 * plate under a spinner, at 00:00, would look like a stuck screen).
 */

/**
 * Past the end of those checks, how long their countdown stays at 00:00 while the last check is
 * answered (its request's timeout). Then, the sale still checked (the LNURL server failing, the
 * explorer or the relays not read), it gives way: no countdown stuck at zero.
 */
const LAST_CHECK_SECONDS = LNURL_TIMEOUT_MS / 1000;

type EndedProps = {
  desktop: boolean;
  /** The point of sale's: its plate's side. Read at arm's length: larger texts, which it holds. */
  plate?: number;
};

/** In the code's plate (`CodePlate`'s `ended`): the request expired, a payment may still come. */
export function EndedRequest(props: EndedProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <Ended
      {...props}
      icon="hourglass-end"
      color={colors.state.expired.fg}
      title={t("pos.lateCheck.title")}
      body={t("pos.lateCheck.body")}
      testID="request-ended"
    />
  );
}

/**
 * In the code's plate (`CodePlate`'s `ended`): a payment came, and whether it belongs to this sale
 * only is checked for long (SaleState `settling`).
 */
export function SettlingPayment(props: EndedProps) {
  const { colors } = useTheme();
  const { t } = useTranslation();
  return (
    <Ended
      {...props}
      icon="circle-check"
      color={colors.success.fg}
      title={t("pos.settling.title")}
      body={t("pos.settling.body")}
      testID="payment-settling"
    />
  );
}

function Ended({
  desktop,
  plate,
  icon,
  color,
  title,
  body,
  testID
}: EndedProps & { icon: IconName; color: string; title: string; body: string; testID: string }) {
  const styles = useStyles();
  // Too high for the plate in a long language: the title one size down.
  const [tight, setTight] = useState(false);
  const large = plate !== undefined;
  return (
    <View
      style={[styles.ended, desktop && styles.endedDesktop, large && styles.endedLarge]}
      onLayout={(event) => {
        if (large && event.nativeEvent.layout.height > plate - space[6]) setTight(true);
      }}
      testID={testID}
    >
      <Icon name={icon} size={desktop || large ? 34 : 28} color={color} />
      <Text
        style={[
          styles.title,
          desktop && styles.titleDesktop,
          large && styles.titleLarge,
          large && tight && styles.titleTight
        ]}
      >
        {title}
      </Text>
      <Text style={[styles.body, large && styles.bodyLarge]}>{body}</Text>
    </View>
  );
}

/**
 * "Check ends in": the time left until `lateUntil` (Unix seconds, nowUnix, as
 * `now`), then 00:00 while the last check may be answered; `hidden` once the
 * sale is still checked past that, or when no invoice is checked any more (`lateUntil` null).
 */
export function lateCheckTime(lateUntil: number | null, now: number) {
  const left = lateUntil === null ? null : lateUntil - now;
  const seconds = Math.max(0, left ?? 0);
  return {
    seconds,
    progress: seconds / EXPIRY_GRACE_SECONDS,
    hidden: left === null || left <= -LAST_CHECK_SECONDS
  };
}

/** That time with its bar (`lateCheckTime`), kept in place once hidden. */
export function LateCountdown({ lateUntil, now }: { lateUntil: number | null; now: number }) {
  const { t } = useTranslation();
  return <Countdown label={t("pos.lateCheck.endsIn")} {...lateCheckTime(lateUntil, now)} />;
}

const useStyles = makeStyles(({ colors }) => ({
  ended: { alignItems: "center", paddingHorizontal: gutter },
  endedDesktop: { paddingHorizontal: space[10] },
  endedLarge: { paddingHorizontal: space[5] },
  title: {
    ...sans(600),
    marginTop: space[5],
    fontSize: type.body,
    color: colors.text.primary,
    textAlign: "center"
  },
  titleDesktop: { fontSize: type.title, letterSpacing: tracked.title },
  titleLarge: {
    ...sans(700),
    marginTop: space[5],
    fontSize: type.keypad,
    lineHeight: 32,
    letterSpacing: tracking(-0.03, type.keypad)
  },
  titleTight: { fontSize: type.title, lineHeight: 24, letterSpacing: tracked.title },
  body: {
    ...sans(500),
    marginTop: space[3],
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary,
    textAlign: "center"
  },
  bodyLarge: { fontSize: type.action, lineHeight: 24 }
}));
