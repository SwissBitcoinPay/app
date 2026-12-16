import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { ErrorMessage } from "@/components/ui/ErrorMessage";
import { Sheet } from "@/components/ui/Sheet";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { TextField } from "@/components/ui/TextField";
import { toldAs } from "@/lib/security-key/failures";
import {
  cancelSecurityKey,
  chooseSecurityKeyAccount,
  closeSecurityKeyFailure,
  currentSecurityKeyStep,
  submitSecurityKeyPin,
  subscribeSecurityKeyPrompt,
  type SecurityKeyReason,
  type SecurityKeyStep
} from "@/lib/security-key/prompt";
import { makeStyles, proseLineHeight, sans, space, type } from "@/theme";

/**
 * "Security key": a passkey's ceremony on a key the app talks to itself
 * (src/lib/security-key/security-key.ts), over whatever the app shows. It asks for the key
 * (plugged, or held against the phone), first saying why when the system's prompt could not create
 * or offer the passkey, then its touch or fingerprint, its PIN when the key wants it, the account
 * when the key holds several, and tells what failed: with a code for support when it has no
 * message of its own (toldAs). "Cancel" stops it at any step. Mounted once, at the root: account
 * creation and login come before any account.
 */
export function SecurityKeySheet() {
  const { t } = useTranslation();
  const step = useSyncExternalStore(subscribeSecurityKeyPrompt, currentSecurityKeyStep, () => null);
  return (
    <Sheet
      title={t("securityKey.title")}
      closeLabel={t("securityKey.cancel")}
      visible={step !== null}
      onClose={step?.step === "failed" ? closeSecurityKeyFailure : cancelSecurityKey}
      testID="security-key-sheet"
    >
      {step ? <StepView step={step} /> : null}
    </Sheet>
  );
}

function StepView({ step }: { step: SecurityKeyStep }) {
  const { t } = useTranslation();
  const styles = useStyles();
  switch (step.step) {
    case "connect": {
      const notice = step.notice ?? reasonNotice(step.reason);
      return (
        <View style={styles.body}>
          {notice ? (
            <ErrorMessage testID="security-key-notice">
              {t(`securityKey.notice.${notice}`)}
            </ErrorMessage>
          ) : null}
          <Waiting text={t(`securityKey.connect.${step.reason}`)} />
          <Cancel />
        </View>
      );
    }
    case "touch":
      return (
        <View style={styles.body}>
          <Waiting text={t("securityKey.touch")} />
          <Cancel />
        </View>
      );
    case "pin":
      return <PinForm wrong={step.wrong} retries={step.retries} />;
    case "choose":
      return (
        <View style={styles.body}>
          <Text style={styles.text}>{t("securityKey.choose")}</Text>
          <View style={styles.actions}>
            {step.names.map((name, index) => (
              <Button
                key={`${index}-${name}`}
                variant="secondary"
                onPress={() => chooseSecurityKeyAccount(index)}
                testID={`security-key-account-${index}`}
              >
                {name || t("securityKey.account", { number: index + 1 })}
              </Button>
            ))}
          </View>
          <Cancel />
        </View>
      );
    case "failed": {
      const told = toldAs(step.failure);
      return (
        <View style={styles.body}>
          {told === "failed" && step.code ? (
            <Callout
              tone="error"
              alert
              detail={{ label: t("securityKey.failed.code"), value: step.code }}
              testID="security-key-failure"
            >
              {t("securityKey.failed.failed")}
            </Callout>
          ) : (
            <ErrorMessage testID="security-key-failure">
              {t(`securityKey.failed.${told}`)}
            </ErrorMessage>
          )}
          <Button onPress={closeSecurityKeyFailure} testID="security-key-close">
            {t("securityKey.close")}
          </Button>
        </View>
      );
    }
  }
}

/**
 * Why the panel opened by itself, above its wait: the system's prompt found no password manager to
 * save the passkey, or offered none of the app's. A key asked again says why instead (`notice`).
 */
function reasonNotice(reason: SecurityKeyReason): "noProvider" | "noPasskey" | null {
  return reason === "noProvider" || reason === "noPasskey" ? reason : null;
}

function Waiting({ text }: { text: string }) {
  const styles = useStyles();
  return (
    <View style={styles.waiting}>
      <Spinner size={20} />
      <Text style={[styles.text, styles.waitingText]}>{text}</Text>
    </View>
  );
}

function Cancel() {
  const { t } = useTranslation();
  return (
    <Button variant="text" size="md" onPress={cancelSecurityKey} testID="security-key-cancel">
      {t("securityKey.cancel")}
    </Button>
  );
}

/** The key's PIN: kept in this form only until submitted, never shown as typed. */
function PinForm({ wrong, retries }: { wrong: boolean; retries: number | null }) {
  const { t } = useTranslation();
  const styles = useStyles();
  const [pin, setPin] = useState("");
  // CTAP2: a PIN has at least 4 characters (Unicode code points) and at most 63 bytes of UTF-8.
  const ready = [...pin].length >= 4 && new TextEncoder().encode(pin).length <= 63;
  const submit = () => {
    if (ready) submitSecurityKeyPin(pin);
  };
  const error = wrong
    ? retries !== null
      ? t("securityKey.pin.wrongRetries", { count: retries })
      : t("securityKey.pin.wrong")
    : null;
  return (
    <View style={styles.body}>
      <Text style={styles.text}>{t("securityKey.pin.body")}</Text>
      <TextField
        label={t("securityKey.pin.label")}
        value={pin}
        onChangeText={setPin}
        error={error}
        secureTextEntry
        autoComplete="off"
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus
        returnKeyType="done"
        onSubmitEditing={submit}
        maxLength={63}
        testID="security-key-pin"
      />
      <View style={styles.actions}>
        <Button onPress={submit} disabled={!ready} testID="security-key-pin-submit">
          {t("securityKey.pin.submit")}
        </Button>
        <Cancel />
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  body: { gap: space[6] },
  text: {
    ...sans(500),
    fontSize: type.prose,
    lineHeight: proseLineHeight,
    color: colors.text.secondary
  },
  waiting: { flexDirection: "row", alignItems: "center", gap: space[4] },
  waitingText: { flex: 1 },
  actions: { gap: space[2] }
}));
