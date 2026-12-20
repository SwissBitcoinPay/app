import { Stack, useRouter } from "expo-router";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { BackHandler, Platform, View } from "react-native";
import Animated, {
  Easing,
  FadeIn,
  Keyframe,
  ReduceMotion,
  useReducedMotion
} from "react-native-reanimated";

import { StepScreen } from "@/components/layout/StepScreen";
import { Button } from "@/components/ui/Button";
import { Lead, ScreenTitle } from "@/components/ui/Heading";
import { Text } from "@/components/ui/Text";
import { getAccountSettings } from "@/features/account/session";
import { HoldStage } from "@/features/card/HoldStage";
import { signUpEnd } from "@/features/onboarding/useAccountSetup";
import { makeStyles, motion, sans, type } from "@/theme";

import { BrandMarks, TapToPayGlyph } from "./BrandMarks";

/*
 * The sign-up's last step on a phone that can take bank cards (bankCardStepDue,
 * src/features/onboarding/steps.ts), once its point of sale is prepared: a card held to the phone,
 * what bank cards bring, "Turn on" and "Later". The iPhone's says Apple's name, "Tap to Pay on
 * iPhone", with its symbol (never Apple's logo); Android's says bank cards, with Visa's and
 * Mastercard's marks (never Apple's name nor symbol). "Turn on" opens "Bank card" (Settings ›
 * Payments) over the point of sale, "Later" the point of sale (signUpEnd); either leaves the
 * sign-up, never shown again. Its back is off: the account is done.
 */
export function BankCardSignUpStep() {
  const { t } = useTranslation();
  const styles = useStyles();
  const router = useRouter();
  const arrival = useArrival();
  const ios = Platform.OS === "ios";

  // Android's back button held, as on the setup screen before it.
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => true);
    return () => subscription.remove();
  }, []);

  const leave = (turnOn: boolean) => {
    router.dismissTo("/");
    if (turnOn) {
      router.replace("/pos");
      router.push("/settings/bank-card");
    } else {
      router.replace(signUpEnd(getAccountSettings(), { migrated: false }));
    }
  };

  return (
    <StepScreen
      footer={
        <Animated.View entering={arrival.actions} style={styles.actions}>
          <Button
            onPress={() => leave(true)}
            leading={ios ? (color) => <TapToPayGlyph color={color} /> : undefined}
            icon={ios ? undefined : "credit-card"}
            testID="bank-card-step-activate"
          >
            {t(ios ? "bankCard.signUp.ios.activate" : "bankCard.signUp.android.activate")}
          </Button>
          <Button
            variant="text"
            size="md"
            onPress={() => leave(false)}
            testID="bank-card-step-later"
          >
            {t("bankCard.signUp.later")}
          </Button>
          <Text style={styles.where}>{t("bankCard.signUp.where")}</Text>
        </Animated.View>
      }
      testID="bank-card-step"
    >
      <Stack.Screen options={{ gestureEnabled: false }} />
      <View style={styles.push} />
      <View style={styles.block}>
        <Animated.View entering={arrival.stage}>
          <HoldStage
            bank
            waves
            badge={null}
            entering={{ card: arrival.card, waves: arrival.waves, glyph: arrival.glyph }}
          />
        </Animated.View>
        <Animated.View entering={arrival.title}>
          <ScreenTitle style={styles.title}>
            {t(ios ? "bankCard.pos.tapToPayLabel" : "bankCard.signUp.android.title")}
          </ScreenTitle>
        </Animated.View>
        <Animated.View entering={arrival.lead} style={styles.leadBox}>
          <Lead style={styles.centred}>
            {t(ios ? "bankCard.signUp.ios.lead" : "bankCard.signUp.android.lead")}
          </Lead>
          {ios ? null : (
            <View style={styles.marks}>
              <BrandMarks brands={["visa", "mastercard"]} testID="bank-card-step-brands" />
            </View>
          )}
        </Animated.View>
      </View>
    </StepScreen>
  );
}

/** Ease-out cubic, cubic-bezier(0.33, 1, 0.68, 1). */
const EASE_OUT = Easing.out(Easing.cubic);
/** When each part comes in after the screen shows (ms): the phone, the card, the texts. */
const STAGE_DELAY = 200;
const CARD_DELAY = 360;
const TITLE_DELAY = 560;
const ACTIONS_DELAY = 700;
const WAVES_DELAY = 760;
/** The card's way to the phone, and its waves lighting up (ms). */
const CARD_MS = 420;
const WAVES_MS = 300;

/**
 * How the step comes in, once: the disc and the phone grow in, the card slides to the phone and
 * settles at its tilt, the title then the sentence rise, the actions fade in, then the card's
 * waves light up with the screen's symbol. With Reduce Motion, all fades at once, the card held
 * already (Reanimated drops layout animations then by default: the fades stay).
 */
function useArrival() {
  const reduceMotion = useReducedMotion();
  if (reduceMotion) {
    const fade = FadeIn.duration(motion.loadingArrival).reduceMotion(ReduceMotion.Never);
    return { stage: fade, title: fade, lead: fade, actions: fade };
  }
  const rise = (delay: number) =>
    new Keyframe({
      0: { opacity: 0, transform: [{ translateY: 8 }] },
      100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT }
    })
      .delay(delay)
      .duration(motion.loadingEnter);
  return {
    stage: new Keyframe({
      0: { opacity: 0, transform: [{ scale: 0.94 }] },
      100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT }
    })
      .delay(STAGE_DELAY)
      .duration(motion.loadingEnter),
    card: new Keyframe({
      0: { opacity: 0, transform: [{ translateX: 46 }, { translateY: -38 }, { rotate: "8deg" }] },
      100: {
        opacity: 1,
        transform: [{ translateX: 0 }, { translateY: 0 }, { rotate: "-10deg" }],
        easing: EASE_OUT
      }
    })
      .delay(CARD_DELAY)
      .duration(CARD_MS),
    title: rise(TITLE_DELAY),
    lead: rise(TITLE_DELAY + motion.navStagger),
    actions: FadeIn.delay(ACTIONS_DELAY).duration(motion.loadingArrival),
    waves: new Keyframe({
      0: { opacity: 0, transform: [{ scale: 0.6 }] },
      60: { opacity: 1, transform: [{ scale: 1.15 }] },
      100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT }
    })
      .delay(WAVES_DELAY)
      .duration(WAVES_MS),
    glyph: FadeIn.delay(WAVES_DELAY).duration(motion.loadingArrival)
  };
}

const useStyles = makeStyles(({ colors }) => ({
  push: { flexGrow: 1 },
  block: { alignItems: "center" },
  title: { marginTop: 30, textAlign: "center" },
  leadBox: { maxWidth: 330, alignItems: "center" },
  centred: { textAlign: "center" },
  marks: { marginTop: 14 },
  actions: { gap: 4 },
  where: {
    ...sans(500),
    marginTop: 2,
    fontSize: type.caption,
    color: colors.text.secondary,
    textAlign: "center"
  }
}));
