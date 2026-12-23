import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Platform } from "react-native";

import { NotificationAmount } from "@/components/ui/Notification";
import { useOptionalNotifications } from "@/features/notifications/NotificationsProvider";
import { formatDate } from "@/lib/locale/date";
import { getDeviceLocale } from "@/lib/locale/device";
import { logFailure } from "@/lib/log/log";
import { showTapToPayEducationOnce } from "@/lib/tap-to-pay/education";
import { isTestKey } from "@/lib/tap-to-pay/key";
import {
  fetchConnectionToken,
  hasTerminalModule,
  isDeviceRefusal,
  prepareReader,
  readerConfigurationProgress,
  readerDisconnected,
  registerTerminalSdk,
  setTerminalLink,
  tapToPayUnavailable,
  watchReader,
  type TerminalSdk
} from "@/lib/tap-to-pay/terminal";
import { formatFiat } from "@/lib/terminal/amount";
import { isCardHolderProfile, isMemberProfile, type TerminalProfile } from "@/lib/terminal/model";

import { useDeviceBankCardLink } from "./device-link";
import { forgetDeviceRefusal, rememberDeviceRefusal } from "./device-refusal";
import {
  settleLeftBankCardPayment,
  watchLeftBankCardRefusals,
  type LeftBankCardRefusal
} from "./pending-payment";

type TerminalModule = typeof import("@stripe/stripe-terminal-react-native");

/**
 * Required lazily, and only where Stripe's native module is in the build: the package reads its
 * native module's constants as soon as it is loaded, which the web and an older binary do not
 * have.
 */
function loadTerminal(): TerminalModule | null {
  if (!hasTerminalModule()) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy on purpose, see above
    return require("@stripe/stripe-terminal-react-native") as TerminalModule;
  } catch (error) {
    logFailure("Loading Stripe Terminal failed", error);
    return null;
  }
}

/**
 * Stripe Terminal's SDK for the point of sale of `profile`, mounted beside the app's screens while
 * this device holds a Stripe link (device-link.ts) and can take bank cards: without a link,
 * nothing of Stripe is loaded nor called. Its reader is prepared at launch and at each return to
 * the foreground (Apple's requirement for Tap to Pay on iPhone; on Android, the first payment is
 * then quicker).
 */
export function TapToPayHost({ profile }: { profile: TerminalProfile }) {
  const holder = isCardHolderProfile(profile) ? null : profile;
  const link = useDeviceBankCardLink(profile);
  const usable = link && holder && tapToPayUnavailable() === null ? link : null;
  const owner = holder !== null && !isMemberProfile(holder);
  const merchantName = holder?.businessName ?? "";
  useEffect(() => {
    // Prepared once told: the SDK's bridge, a child, mounts before this effect runs.
    void setTerminalLink(usable ? { link: usable, owner, merchantName } : null).then(() => {
      if (usable) void prepareReader();
    });
  }, [usable, owner, merchantName]);
  useEffect(() => () => void setTerminalLink(null), []);
  const terminal = useMemo(() => (usable ? loadTerminal() : null), [usable]);
  if (!usable || !terminal) return null;
  const { StripeTerminalProvider } = terminal;
  return (
    <StripeTerminalProvider
      tokenProvider={fetchConnectionToken}
      // The payer's card's language on Stripe's screen when it tells one, else the device's.
      localeConfig={{ type: "cardLanguagePreferenceIfAvailable" }}
      logLevel="error"
    >
      <TerminalBridge
        useTerminal={terminal.useStripeTerminal}
        profile={profile}
        // Apple's education follows the acceptance of its terms: on the owner's iPhone, with a
        // live key (a test key's reader is simulated, without Apple's terms).
        education={owner && Platform.OS === "ios" && !isTestKey(usable.key)}
      />
    </StripeTerminalProvider>
  );
}

/**
 * Registers the SDK's calls for src/lib/tap-to-pay/terminal.ts and prepares the reader. Each time
 * it is ready, and at each return to the foreground, the payment left without Stripe's answer, if
 * any, is read again (pending-payment.ts) until Stripe tells, and told over the app once not paid
 * (useLeftRefusalNotice), and Stripe's refusal of this phone, remembered once the reader told it
 * (device-refusal.ts), is forgotten; the first time, Apple's education is shown when `education`
 * says so (once per device, src/lib/tap-to-pay/education.ts).
 */
function TerminalBridge({
  useTerminal,
  profile,
  education
}: {
  useTerminal: TerminalModule["useStripeTerminal"];
  profile: TerminalProfile;
  education: boolean;
}) {
  useLeftRefusalNotice();
  const api = useTerminal({
    onDidDisconnect: () => readerDisconnected(),
    onDidChangeConnectionStatus: (status) => {
      if (status === "notConnected") readerDisconnected();
    },
    // The reader's configuration being installed while it connects: its progress is shown
    // (Apple's requirement for Tap to Pay on iPhone).
    onDidStartInstallingUpdate: () => readerConfigurationProgress(0),
    onDidReportReaderSoftwareUpdateProgress: (progress) => readerConfigurationProgress(progress)
  });
  // The hook's functions of the last render: new objects at each render, over one SDK.
  const latest = useRef(api);
  const latestProfile = useRef(profile);
  const latestEducation = useRef(education);
  useEffect(() => {
    latest.current = api;
    latestProfile.current = profile;
    latestEducation.current = education;
  });
  useEffect(() => {
    const sdk: TerminalSdk = {
      initialize: () => latest.current.initialize(),
      easyConnect: (params) => latest.current.easyConnect(params),
      createPaymentIntent: (params) => latest.current.createPaymentIntent(params),
      collectPaymentMethod: (params) => latest.current.collectPaymentMethod(params),
      confirmPaymentIntent: (params) => latest.current.confirmPaymentIntent(params),
      retrievePaymentIntent: (clientSecret) => latest.current.retrievePaymentIntent(clientSecret),
      cancelPaymentIntent: (params) => latest.current.cancelPaymentIntent(params),
      cancelCollectPaymentMethod: () => latest.current.cancelCollectPaymentMethod(),
      clearCachedCredentials: () => latest.current.clearCachedCredentials(),
      disconnectReader: async () => (await latest.current.disconnectReader()) ?? {}
    };
    registerTerminalSdk(sdk);
    // One reading at a time; a later one reads anew.
    let settling = false;
    const settleLeft = () => {
      if (settling) return;
      settling = true;
      settleLeftBankCardPayment(latestProfile.current)
        .catch((error: unknown) =>
          logFailure("Reading a card payment left unanswered failed", error)
        )
        .finally(() => {
          settling = false;
        });
    };
    const stopWatching = watchReader((state) => {
      if (state.status === "failed" && isDeviceRefusal(state.reason)) {
        rememberDeviceRefusal(state.reason);
      }
      if (state.status !== "ready") return;
      forgetDeviceRefusal();
      if (latestEducation.current) void showTapToPayEducationOnce();
      settleLeft();
    });
    void prepareReader();
    const subscription = AppState.addEventListener("change", (state) => {
      // A reader still connected stays ready (no change to watch): read again from here too.
      if (state === "active") {
        void prepareReader().then((ready) => {
          if (ready.status === "ready") settleLeft();
        });
      }
    });
    return () => {
      subscription.remove();
      stopWatching();
      registerTerminalSdk(null);
    };
  }, []);
  return null;
}

/**
 * A card payment left without Stripe's answer that Stripe then tells not paid (declined, or never
 * confirmed), its sale's screen gone meanwhile (pending-payment.ts): the merchant may have left the
 * app before its answer and believe it paid. Told over the app until dismissed, with its amount and
 * when it was sent (Apple's requirement for Tap to Pay on iPhone).
 */
function useLeftRefusalNotice() {
  const notify = useOptionalNotifications()?.notify;
  const { t } = useTranslation();
  useEffect(() => {
    if (!notify) return;
    return watchLeftBankCardRefusals((refusal) => {
      const { amount, sent } = leftRefusalText(refusal, getDeviceLocale().languageTag, new Date());
      notify({
        key: `bank-card-left-refused:${refusal.saleKey}`,
        tone: "error",
        title: t("bankCard.pos.leftRefusedTitle"),
        body: (
          <>
            <NotificationAmount>{amount}</NotificationAmount>
            {` · ${sent}`}
          </>
        ),
        bodyLabel: `${amount}, ${sent}`,
        duration: null
      });
    });
  }, [notify, t]);
}

/** Its amount in its currency, and when it was sent: its time that day, its date too before. */
export function leftRefusalText(
  { minor, digits, currency, sentAt }: LeftBankCardRefusal,
  languageTag: string,
  now: Date
): { amount: string; sent: string } {
  const at = new Date(sentAt);
  const today =
    at.getFullYear() === now.getFullYear() &&
    at.getMonth() === now.getMonth() &&
    at.getDate() === now.getDate();
  return {
    amount: `${formatFiat(minor, digits, languageTag)} ${currency}`,
    sent: formatDate(
      at,
      languageTag,
      today ? { timeStyle: "short" } : { dateStyle: "short", timeStyle: "short" }
    )
  };
}
