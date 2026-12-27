import type { TFunction } from "i18next";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";

import { Button } from "@/components/ui/Button";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Icon } from "@/components/ui/Icon";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { usePosProfile } from "@/features/terminal/pos";
import { useAccountTakingsSuspended } from "@/features/terminal/suspension";
import { holdActivity } from "@/lib/activity";
import type { Wallet, WithdrawSource } from "@/lib/breez/types";
import { control, makeStyles, proseLineHeight, sans, tracked, type, useTheme } from "@/theme";

import type { WalletFormat } from "../format";
import { formatSats } from "./amount";
import { RESULT_DISC, RESULT_RING, Row, useSendStyles } from "./layout";
import { useWithdraw, type WithdrawState } from "./useWithdraw";

/**
 * "Send" once an LNURL-withdraw is read (a voucher, a service's withdrawal): what the sheet
 * receives instead of sending, under the title "Receive" (SendSheet). The kind read, the service
 * (its URL's host) and its description, then the amount: a line under them when the service asks
 * one amount only, else its field in sats, the service's maximum first; "Receive …". While the
 * request runs, the field and the sheet are locked and the auto-lock waits (`onLock`). Then: the
 * payment came, the sheet closes (`onReceived`); the service took the request, its payment not yet
 * received, "Request sent" while it is looked for; the service refused, its callback was refused,
 * or its answer is not known, said in place of the form, "Close" only: the code is scanned again
 * for another try. While the account's takings are suspended (src/features/terminal/
 * suspension.tsx), why, in place of the form: nothing is requested, as in "Receive".
 */
export function WithdrawPage({
  source,
  withdrawLnurl,
  listPaymentsPage,
  format,
  desktop,
  onClose,
  onLock,
  onReceived
}: {
  source: WithdrawSource;
  withdrawLnurl: Wallet["withdrawLnurl"];
  listPaymentsPage?: Wallet["listPaymentsPage"];
  format: WalletFormat;
  desktop: boolean;
  onClose: () => void;
  onLock: (locked: boolean) => void;
  /** The payment came: what it credited, in sats. */
  onReceived: (sats: bigint) => void;
}) {
  const styles = useSendStyles();
  const withdraw = useWithdraw({ source, withdrawLnurl, listPaymentsPage, onReceived });
  const requesting = withdraw.state.phase === "requesting";
  // Before a request only: one sent goes on to its answer.
  const suspended = useAccountTakingsSuspended() && withdraw.state.phase === "confirm";
  // The sheet cannot be closed while the request runs, nor can the auto-lock close it: its answer
  // would be lost.
  useEffect(() => {
    onLock(requesting);
    // Gone (the wallet closed with the sheet): never left locked for the next opening.
    return () => onLock(false);
  }, [requesting, onLock]);
  useEffect(() => {
    if (!requesting) return;
    return holdActivity();
  }, [requesting]);

  if (withdraw.state.phase === "pending") {
    return <Pending following={withdraw.state.following} desktop={desktop} onClose={onClose} />;
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      testID="withdraw-page"
    >
      <About source={source} fixed={withdraw.fixed} format={format} />
      {suspended ? (
        <Suspended desktop={desktop} onClose={onClose} />
      ) : withdraw.state.phase === "failed" ? (
        <Failure state={withdraw.state} desktop={desktop} onClose={onClose} />
      ) : (
        <>
          <Amount withdraw={withdraw} format={format} />
          <Actions withdraw={withdraw} desktop={desktop} onClose={onClose} />
        </>
      )}
    </ScrollView>
  );
}

/**
 * The kind read, as "Send" tells it under its field, then the service, its description and, when
 * it asks one amount only (`fixed`), that amount: in sats, then in the display currency when there
 * is a rate.
 */
function About({
  source,
  fixed,
  format
}: {
  source: WithdrawSource;
  fixed: boolean;
  format: WalletFormat;
}) {
  const { colors } = useTheme();
  const styles = useSendStyles();
  const own = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const fiat = fixed ? format.fiat(source.maxSats) : null;
  return (
    <View style={own.about}>
      <View style={styles.status} testID="withdraw-kind">
        <Icon name="circle-check" size={12} color={colors.success.fg} />
        <Text style={styles.statusRead}>{t("wallet.sendSheet.withdraw.kind")}</Text>
      </View>
      <View>
        <Row label={t("wallet.sendSheet.withdraw.service")}>
          <Text style={[styles.rowValue, own.value]} testID="withdraw-service">
            {source.domain}
          </Text>
        </Row>
        {source.description !== "" ? (
          <Row label={t("wallet.sendSheet.withdraw.description")}>
            {/* The service's own words (untrusted, cleaned), always under this fixed label. */}
            <Text style={[styles.rowValue, own.value]} testID="withdraw-description">
              {t("wallet.sendSheet.withdraw.quoted", { text: source.description })}
            </Text>
          </Row>
        ) : null}
        {fixed ? (
          <Row label={t("wallet.sendSheet.amount")} testID="withdraw-fixed">
            <Text style={[styles.rowValue, own.value]}>
              {formatSats(source.maxSats, languageTag)}
              {fiat !== null ? <Text style={own.fiat}>{` · ${fiat}`}</Text> : null}
            </Text>
          </Row>
        ) : null}
      </View>
    </View>
  );
}

/**
 * The amount's field, in sats, and its bounds under it. None when the service asks one amount
 * only: that amount is a line of About.
 */
function Amount({ withdraw, format }: { withdraw: WithdrawState; format: WalletFormat }) {
  const styles = useSendStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const { source } = withdraw;
  if (withdraw.fixed) return null;
  const fiat = withdraw.amountSats !== null ? format.fiat(withdraw.amountSats) : null;
  return (
    <View style={styles.amount}>
      <TextField
        label={t("wallet.sendSheet.amount")}
        value={withdraw.amountText}
        disabled={withdraw.setAmountText === undefined}
        onChangeText={withdraw.setAmountText}
        placeholder="0"
        keyboardType="number-pad"
        inputMode="numeric"
        error={amountError(withdraw, t, languageTag)}
        trailing={<Text style={styles.caption}>sats</Text>}
        testID="withdraw-amount"
      />
      <View style={styles.amountSub}>
        {fiat !== null ? <Text style={styles.caption}>{fiat}</Text> : <View />}
        <Text style={styles.caption} numberOfLines={1} testID="withdraw-bounds">
          {t("wallet.sendSheet.withdraw.bounds", {
            min: formatSats(source.minSats, languageTag),
            max: formatSats(source.maxSats, languageTag)
          })}
        </Text>
      </View>
    </View>
  );
}

function amountError(withdraw: WithdrawState, t: TFunction, languageTag: string): string | null {
  const issue = withdraw.amountIssue;
  if (issue === null || withdraw.fixed) return null;
  switch (issue.kind) {
    case "belowMin":
      return t("wallet.sendSheet.amountErrors.belowMin", {
        amount: formatSats(issue.sats, languageTag)
      });
    case "aboveMax":
      return t("wallet.sendSheet.amountErrors.aboveMax", {
        amount: formatSats(issue.sats, languageTag)
      });
    case "invalid":
      return t("wallet.sendSheet.amountErrors.invalid");
  }
}

/**
 * "Receive …": alone on mobile, after "Cancel" on desktop; "Requesting…" in its place while the
 * request runs. Above it, when the last attempt asked nothing of the service, why.
 */
function Actions({
  withdraw,
  desktop,
  onClose
}: {
  withdraw: WithdrawState;
  desktop: boolean;
  onClose: () => void;
}) {
  const styles = useSendStyles();
  const own = useStyles();
  const { t } = useTranslation();
  const { languageTag } = usePosProfile();
  const { state } = withdraw;
  const label =
    withdraw.amountSats !== null && withdraw.amountIssue === null
      ? t("wallet.sendSheet.withdraw.submit", {
          amount: formatSats(withdraw.amountSats, languageTag)
        })
      : t("wallet.sendSheet.withdraw.title");

  const primary = (
    <Button
      size={desktop ? "md" : "lg"}
      fullWidth={!desktop}
      style={desktop ? styles.sendDesktop : undefined}
      disabled={!withdraw.canRequest}
      onPress={() => void withdraw.request()}
      testID="withdraw-submit"
    >
      {label}
    </Button>
  );

  return (
    <View style={styles.actions}>
      {state.phase === "confirm" && state.notSent ? (
        <ErrorMessage testID="withdraw-not-sent">
          {t("wallet.sendSheet.withdraw.errors.notSent")}
        </ErrorMessage>
      ) : null}
      {state.phase === "requesting" ? (
        <View style={own.waiting} accessibilityLiveRegion="polite" testID="withdraw-requesting">
          <Spinner size={22} />
          <Text style={own.waitingText}>{t("wallet.sendSheet.withdraw.requesting")}</Text>
        </View>
      ) : desktop ? (
        <View style={styles.actionsDesktop}>
          <Button
            variant="secondary"
            size="md"
            fullWidth={false}
            style={styles.cancelDesktop}
            onPress={onClose}
            testID="withdraw-cancel"
          >
            {t("wallet.sendSheet.cancel")}
          </Button>
          {primary}
        </View>
      ) : (
        primary
      )}
    </View>
  );
}

/**
 * In place of the form once the request failed: the service's refusal under "Refused by the
 * service" (its reason, else what it may mean), the callback the SDK refused, or the answer not
 * known; then "Close" only.
 */
function Failure({
  state,
  desktop,
  onClose
}: {
  state: Extract<WithdrawState["state"], { phase: "failed" }>;
  desktop: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const own = useStyles();
  const { t } = useTranslation();
  return (
    <View style={own.failure} testID="withdraw-failure">
      <View style={own.failureText} accessibilityLiveRegion="polite">
        {state.code === "refused" ? (
          <>
            <Text style={[own.failureTitle, { color: colors.danger.fg }]}>
              {t("wallet.sendSheet.withdraw.errors.refusedTitle")}
            </Text>
            {/* The service's own words (cleaned), never shown as anything but a refusal. */}
            <Text style={own.failureBody} testID="withdraw-reason">
              {state.reason ?? t("wallet.sendSheet.withdraw.errors.refused")}
            </Text>
          </>
        ) : (
          <ErrorMessage>{t(`wallet.sendSheet.withdraw.errors.${state.code}`)}</ErrorMessage>
        )}
      </View>
      <Button
        variant="secondary"
        size={desktop ? "md" : "lg"}
        fullWidth
        onPress={onClose}
        testID="withdraw-close"
      >
        {t("wallet.sendSheet.close")}
      </Button>
    </View>
  );
}

/** The account's takings suspended: why, "Close" only. */
function Suspended({ desktop, onClose }: { desktop: boolean; onClose: () => void }) {
  const own = useStyles();
  const { t } = useTranslation();
  return (
    <View style={own.failure} testID="withdraw-suspended">
      <View style={own.failureText} accessibilityLiveRegion="polite">
        <ErrorMessage>{t("account.errors.recoveryOverdue")}</ErrorMessage>
      </View>
      <Button
        variant="secondary"
        size={desktop ? "md" : "lg"}
        fullWidth
        onPress={onClose}
        testID="withdraw-close"
      >
        {t("wallet.sendSheet.close")}
      </Button>
    </View>
  );
}

/**
 * The service took the request, its payment not received yet: the disc of "Send"'s pending
 * payment, its ring turning while the payment is looked for, still once it no longer is; the note
 * stays, the payment will show in the movements.
 */
function Pending({
  following,
  desktop,
  onClose
}: {
  following: boolean;
  desktop: boolean;
  onClose: () => void;
}) {
  const { colors } = useTheme();
  const styles = useSendStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.content} testID="withdraw-pending">
      <View style={styles.result}>
        {/* Never flattened, as "Send"'s outcome (OverlayModal). */}
        <View collapsable={false} style={styles.resultDisc}>
          {following ? (
            <View collapsable={false} style={styles.resultRingBox} testID="withdraw-following">
              <Spinner size={RESULT_DISC} thickness={RESULT_RING} />
            </View>
          ) : (
            <View
              collapsable={false}
              style={[styles.resultRing, { borderColor: colors.border.subtle }]}
            />
          )}
          <View
            collapsable={false}
            style={[styles.resultInner, { backgroundColor: colors.background.accentSubtle }]}
          >
            <Icon name="bolt" size={28} color={colors.text.accent} />
          </View>
        </View>
        <View style={styles.resultText} accessibilityLiveRegion="polite">
          <Text style={[styles.resultTitle, { color: colors.text.primary }]}>
            {t("wallet.sendSheet.withdraw.pendingTitle")}
          </Text>
          <Text style={styles.resultNote}>{t("wallet.sendSheet.withdraw.pendingBody")}</Text>
        </View>
      </View>
      <Button
        variant="secondary"
        size={desktop ? "md" : "lg"}
        fullWidth
        onPress={onClose}
        testID="withdraw-close"
      >
        {t("wallet.sendSheet.close")}
      </Button>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  about: { gap: 10 },
  // A long description wraps on the right, its label kept whole.
  value: { flexShrink: 1, textAlign: "right", paddingVertical: 12 },
  // After the sats of a fixed amount: their value, secondary.
  fiat: { ...sans(500), color: colors.text.secondary },
  // As SendWaiting: as tall as the button, so the panel keeps its height.
  waiting: {
    minHeight: control.lg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 12
  },
  waitingText: {
    ...sans(600),
    flexShrink: 1,
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.secondary
  },
  failure: { gap: 18 },
  failureText: { gap: 8 },
  failureTitle: { ...sans(700), fontSize: 15 },
  failureBody: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.primary
  }
}));
