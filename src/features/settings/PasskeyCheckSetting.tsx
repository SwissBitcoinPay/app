import { useIsFocused } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";

import { useIsDesktop } from "@/components/layout/useIsDesktop";
import { Button } from "@/components/ui/Button";
import { Callout } from "@/components/ui/Callout";
import { Fold } from "@/components/ui/Fold";
import { Text } from "@/components/ui/Text";
import { subscribeAccount } from "@/features/account/session";
import {
  toUnlockFailure,
  unlockFailureMessage,
  type UnlockFailure
} from "@/features/account/usePasskeyAccount";
import { usePasskeysPreparing } from "@/features/account/usePasskeysPreparing";
import { checkPasskey, type PasskeyCheck } from "@/features/account/wallet-access";
import { logFailure } from "@/lib/log/log";
import { makeStyles, sans, type } from "@/theme";

import { SettingBlock } from "./fields";

type CheckResult = { check: PasskeyCheck } | { failure: UnlockFailure };

const TONES = { account: "success", incompleteCopy: "warning", other: "error" } as const;

/**
 * "Passkey" of "Security": whether a passkey opens this account (checkPasskey), for a copy made by
 * another password manager to be checked before the original is deleted. The result takes the
 * hint's place and stays while the original is deleted elsewhere: until the next tap, the screen
 * left, or the account closed. A dismissed prompt shows nothing.
 */
export function PasskeyCheckSetting() {
  const styles = useStyles();
  const { t } = useTranslation();
  const desktop = useIsDesktop();
  const focused = useIsFocused();
  const preparing = usePasskeysPreparing();
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  // Refs: a double tap asks for one passkey; an answer that comes once the screen was left or the
  // account closed shows nothing.
  const running = useRef(false);
  const visit = useRef(0);

  useEffect(() => {
    if (!focused) return;
    const clear = () => {
      visit.current++;
      setResult(null);
    };
    const unsubscribe = subscribeAccount(clear);
    return () => {
      unsubscribe();
      clear();
    };
  }, [focused]);

  const check = async () => {
    if (running.current) return;
    running.current = true;
    const started = visit.current;
    setResult(null);
    setAsking(true);
    try {
      const found = await checkPasskey();
      if (started === visit.current) setResult({ check: found });
    } catch (error) {
      if (started !== visit.current) return;
      logFailure("Checking a passkey failed", error);
      const failure = toUnlockFailure(error);
      if (failure) setResult({ failure });
    } finally {
      running.current = false;
      setAsking(false);
    }
  };

  return (
    <SettingBlock
      title={t("settings.passkey.title")}
      description={t("settings.passkey.description")}
      anchor="passkey"
    >
      <Button
        variant="secondary"
        size="md"
        icon="fingerprint"
        fullWidth={!desktop}
        loading={asking || preparing}
        onPress={() => void check()}
        testID="passkey-check"
      >
        {t("settings.passkey.check")}
      </Button>
      <View accessibilityLiveRegion="polite">
        <Fold open={result === null}>
          <Text style={styles.hint}>{t("settings.passkey.hint")}</Text>
        </Fold>
        {result ? (
          <Fold open enter>
            {"check" in result ? (
              <Callout
                tone={TONES[result.check]}
                title={t(`settings.passkey.${result.check}.title`)}
                testID="passkey-check-result"
              >
                {t(`settings.passkey.${result.check}.body`)}
              </Callout>
            ) : (
              <Callout tone="error" testID="passkey-check-result">
                {unlockFailureMessage(result.failure, t)}
              </Callout>
            )}
          </Fold>
        ) : null}
      </View>
    </SettingBlock>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  hint: { ...sans(500), fontSize: type.caption, color: colors.text.secondary }
}));
