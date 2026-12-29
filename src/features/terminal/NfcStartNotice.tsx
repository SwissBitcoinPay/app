import { useTranslation } from "react-i18next";
import Animated, {
  FadeIn,
  FadeInUp,
  FadeOut,
  ReduceMotion,
  useReducedMotion
} from "react-native-reanimated";

import { Callout } from "@/components/ui/Callout";
import { NAV_EASING } from "@/components/ui/easing";
import type { NfcStartFailure } from "@/lib/nfc/reader-start";
import { motion } from "@/theme";

import { nfcStartRefusal } from "./card-refusal";

/** It comes down once the line it replaces has started to fade, from this far above (points). */
const ARRIVAL_DELAY_MS = 80;
const ARRIVAL_FROM = -16;

/**
 * Why no card can be read (the browser refuses NFC, NFC off…) and what to do, in the place of the
 * contactless ways' line (ContactlessButtons' `notice`): the code stays in sight, and "BoltCard"
 * under it tries again. It comes down from under the code's choice, and fades out; with Reduce
 * Motion, it only fades.
 */
export function NfcStartNotice({
  failure,
  onHeight
}: {
  failure: NfcStartFailure;
  /** Its height, for the screen to make room for it (waitingLayout's `extra`). */
  onHeight: (height: number) => void;
}) {
  const { t } = useTranslation();
  const reduceMotion = useReducedMotion();
  const { title, message, next } = nfcStartRefusal(failure, t);
  const arrival = reduceMotion
    ? FadeIn.duration(motion.fast)
    : FadeInUp.duration(motion.sheet)
        .delay(ARRIVAL_DELAY_MS)
        .easing(NAV_EASING)
        .withInitialValues({ opacity: 0, transform: [{ translateY: ARRIVAL_FROM }] });
  return (
    <Animated.View
      entering={arrival.reduceMotion(ReduceMotion.Never)}
      exiting={FadeOut.duration(motion.fast).reduceMotion(ReduceMotion.Never)}
      onLayout={({ nativeEvent }) => {
        // 0 while another screen hides this one (`display: none` on the web).
        if (nativeEvent.layout.height > 0) onHeight(nativeEvent.layout.height);
      }}
    >
      <Callout tone="warning" title={title} rich alert testID="nfc-start-notice">
        {`${message}\n${next}`}
      </Callout>
    </Animated.View>
  );
}
