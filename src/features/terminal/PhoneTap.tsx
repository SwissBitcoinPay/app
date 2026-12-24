import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { Icon } from "@/components/ui/Icon";
import { outOfReach } from "@/components/ui/reach";
import { FadeInPlace, usePageFade } from "@/components/ui/sheet-pages";
import { Spinner } from "@/components/ui/Spinner";
import { makeStyles, palette } from "@/theme";

import { BoltCardMark, ContactlessLine, RoundButton } from "./Contactless";
import type { PhoneTapStep } from "./usePhoneTap";

/**
 * "Contactless Lightning" (usePhoneTap): pressed, the button becomes "Read a BoltCard"
 * (PhoneTapButton) and the BoltCard's line invites the payer's phone instead, each fading in place,
 * nothing moving.
 * `boltCard` stays mounted meanwhile, paused by the screen, out of sight.
 */
export function PhoneTapLine({
  step,
  boltCard
}: {
  /** Null while cards are read. */
  step: PhoneTapStep | null;
  boltCard: ReactNode;
}) {
  const styles = useStyles();
  const active = step !== null;
  const boltCardFade = usePageFade(active, active);
  return (
    <View style={styles.line}>
      <Animated.View {...outOfReach(active)} style={[active && styles.under, boltCardFade]}>
        {boltCard}
      </Animated.View>
      <FadeInPlace page={step ?? "card"}>{step === null ? null : <Step step={step} />}</FadeInPlace>
    </View>
  );
}

function Step({ step }: { step: PhoneTapStep }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <ContactlessLine
      active
      testID="phone-tap-line"
      leading={
        <View style={styles.icon}>
          {step === "starting" ? (
            <Spinner size={20} />
          ) : step === "offered" ? (
            <Icon name="mobile-screen-button" size={22} color={palette.orange} />
          ) : (
            <Icon name="hourglass-half" size={18} color={palette.orange} />
          )}
        </View>
      }
    >
      {t(
        step === "starting"
          ? "pos.phoneTap.starting"
          : step === "offered"
            ? "pos.phoneTap.approach"
            : "pos.phoneTap.read"
      )}
    </ContactlessLine>
  );
}

/** `active`: the payer's phone is invited, a press reads cards again. `disabled`: a BoltCard is paying. */
export function PhoneTapButton({
  active,
  disabled,
  onPress,
  onBack
}: {
  active: boolean;
  disabled: boolean;
  onPress: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  return (
    <RoundButton
      label={t(active ? "pos.phoneTap.back" : "pos.phoneTap.button")}
      disabled={disabled}
      onPress={active ? onBack : onPress}
      testID={active ? "phone-tap-back" : "phone-tap"}
    >
      <FadeInPlace page={active ? "back" : "phone"}>
        {active ? (
          <BoltCardMark size={32} />
        ) : (
          <Icon name="mobile-screen-button" size={22} color={palette.orange} />
        )}
      </FadeInPlace>
    </RoundButton>
  );
}

const useStyles = makeStyles(() => ({
  line: { alignSelf: "stretch", justifyContent: "center" },
  under: { ...StyleSheet.absoluteFill, justifyContent: "center", pointerEvents: "none" },
  icon: { width: 22, height: 26, alignItems: "center", justifyContent: "center" }
}));
