import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";

import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { outOfReach } from "@/components/ui/reach";
import { FadeInPlace, usePageFade } from "@/components/ui/sheet-pages";
import { Spinner } from "@/components/ui/Spinner";
import { Text } from "@/components/ui/Text";
import { makeStyles, palette, sans, space, tracked, type } from "@/theme";

import type { PhoneTapStep } from "./usePhoneTap";

/**
 * "Lightning, contactless" beside the BoltCard's line (usePhoneTap): pressed, the button becomes
 * "Read a card" and the line invites the payer's phone, each fading in place, nothing moving.
 * `boltCard` stays mounted meanwhile, paused by the screen, out of sight. `disabled`: a BoltCard is
 * paying.
 */
export function PhoneTapRow({
  step,
  boltCard,
  disabled,
  onPress,
  onBack
}: {
  /** Null while cards are read. */
  step: PhoneTapStep | null;
  boltCard: ReactNode;
  disabled: boolean;
  onPress: () => void;
  onBack: () => void;
}) {
  const styles = useStyles();
  const { t } = useTranslation();
  const active = step !== null;
  const boltCardFade = usePageFade(active, active);
  return (
    <View style={styles.row}>
      <View style={styles.half}>
        <Button
          variant="secondary"
          size="md"
          icon={active ? "credit-card" : "bolt"}
          caption={active ? undefined : t("pos.phoneTap.buttonCaption")}
          labelKey={active ? "back" : "phone"}
          disabled={disabled}
          onPress={active ? onBack : onPress}
          testID={active ? "phone-tap-back" : "phone-tap"}
        >
          {t(active ? "pos.phoneTap.back" : "pos.phoneTap.button")}
        </Button>
      </View>
      <View style={styles.half}>
        <Animated.View {...outOfReach(active)} style={[active && styles.under, boltCardFade]}>
          {boltCard}
        </Animated.View>
        <FadeInPlace page={step ?? "card"}>
          {step === null ? null : <PhoneTapLine step={step} />}
        </FadeInPlace>
      </View>
    </View>
  );
}

function PhoneTapLine({ step }: { step: PhoneTapStep }) {
  const styles = useStyles();
  const { t } = useTranslation();
  return (
    <View style={styles.line} testID="phone-tap-line">
      <View style={styles.icon}>
        {step === "starting" ? (
          <Spinner size={20} />
        ) : step === "offered" ? (
          <Icon name="mobile-screen-button" size={20} color={palette.orange} />
        ) : (
          <Icon name="hourglass-half" size={18} color={palette.orange} />
        )}
      </View>
      <Text style={styles.label} accessibilityLiveRegion="polite">
        {t(
          step === "starting"
            ? "pos.phoneTap.starting"
            : step === "offered"
              ? "pos.phoneTap.approach"
              : "pos.phoneTap.read"
        )}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ colors }) => ({
  // Three lines of the label high: the row keeps its height from one step to the next.
  row: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 61
  },
  half: { flex: 1, minWidth: 0, justifyContent: "center" },
  under: { ...StyleSheet.absoluteFill, justifyContent: "center", pointerEvents: "none" },
  line: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space[4],
    minHeight: 44
  },
  icon: { width: 20, height: 20, alignItems: "center", justifyContent: "center" },
  label: {
    ...sans(500),
    fontSize: type.label,
    letterSpacing: tracked.label,
    color: colors.text.primary,
    flexShrink: 1,
    textAlign: "center"
  }
}));
