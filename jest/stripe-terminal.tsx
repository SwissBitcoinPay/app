import type { ReactElement } from "react";
import { NativeModules } from "react-native";

/**
 * A fake of @stripe/stripe-terminal-react-native 6.0.0 as the app uses it
 * (src/features/tap-to-pay/TapToPayHost.tsx, src/lib/tap-to-pay/terminal.ts): its provider and
 * the hook's functions, over one simulated Tap to Pay reader. Registered for every test
 * (jest.setup.ts), but the app loads it only where Stripe's native module is in the build:
 * `installStripeTerminal()` puts it there, `uninstallStripeTerminal()` takes it out (an older
 * binary). Reset before each test (jest.after-env.ts).
 *
 * What the reader does next is set on `reader`: `collect` (the card presented and read, the
 * payer closing Stripe's screen, the card declined, no card before the screen timed out, the
 * screen held open until `releaseCollect`),
 * `confirm` (Stripe's answer to the confirmation, none at all, or a decline, told or lost),
 * `connectError`, `connect` (the connection at once, or held until `releaseConnect`: the reader
 * being prepared, its configuration installed meanwhile with `installConfiguration`),
 * `confirmHeld` (the confirmation on its way until `releaseConfirm`), `clientSecret` (whether the
 * SDK's payments carry their client secret), `retrieve` (Stripe's answer when a payment is read
 * again, or none). `calls` records the SDK's calls; `intents` the payments created; `connects`
 * the connections.
 */

type Outcome = "approve" | "cancel" | "decline" | "timeout" | "hold";
/**
 * Stripe's answer to a confirmation: paid, declined, none (the card charged, the answer lost), none
 * after a decline (the card declined, the answer lost), none and never sent (nothing charged), or
 * still processing.
 */
type Confirmation = "succeed" | "decline" | "noAnswer" | "declineLost" | "notSent" | "processing";

type FakeError = {
  name: "StripeError";
  code: string;
  message: string;
  nativeErrorCode: string;
  metadata: Record<string, unknown>;
  apiError?: { code: string; message: string; declineCode: string; type?: string };
  paymentIntent?: FakeIntent;
};

type FakeIntent = {
  id: string;
  amount: number;
  currency: string;
  clientSecret?: string;
  status: string;
  livemode: boolean;
  created: string;
  sdkUuid: string;
  latestCharge?: unknown;
};

export const reader = {
  collect: "approve" as Outcome,
  confirm: "succeed" as Confirmation,
  connectError: null as {
    code: string;
    message?: string;
    nativeErrorCode?: string;
    apiCode?: string;
  } | null,
  connect: "now" as "now" | "hold",
  /** The confirmation held until `releaseConfirm`, then answered as `confirm` says. */
  confirmHeld: false,
  createError: null as { code: string; apiCode?: string } | null,
  card: { brand: "visa", last4: "4242" },
  livemode: false,
  clientSecret: true,
  retrieve: "answer" as "answer" | "noAnswer"
};

export const calls: string[] = [];
export const intents: Record<string, unknown>[] = [];
export const connects: Record<string, unknown>[] = [];
/**
 * The payments as Stripe has them, by client secret (`<id>_secret_Fake`, kept even when the SDK
 * does not give it): what retrievePaymentIntent reads.
 */
export const stripeIntents = new Map<string, FakeIntent>();

let tokenProvider: (() => Promise<string>) | null = null;
let connected = false;
let nextIntent = 1;
let releaseHeld: ((outcome: Exclude<Outcome, "hold">) => void) | null = null;
let releaseConnecting: (() => void) | null = null;
let releaseConfirming: (() => void) | null = null;
let disconnectListener: (() => void) | null = null;
let updateListeners: {
  start?: () => void;
  progress?: (progress: number) => void;
} = {};

export function installStripeTerminal(): void {
  (NativeModules as Record<string, unknown>).StripeTerminalReactNative = {};
}

export function uninstallStripeTerminal(): void {
  delete (NativeModules as Record<string, unknown>).StripeTerminalReactNative;
}

export function resetStripeTerminal(): void {
  uninstallStripeTerminal();
  reader.collect = "approve";
  reader.confirm = "succeed";
  reader.connectError = null;
  reader.connect = "now";
  reader.createError = null;
  reader.card = { brand: "visa", last4: "4242" };
  reader.livemode = false;
  reader.clientSecret = true;
  reader.retrieve = "answer";
  calls.length = 0;
  intents.length = 0;
  connects.length = 0;
  stripeIntents.clear();
  tokenProvider = null;
  connected = false;
  nextIntent = 1;
  releaseHeld = null;
  releaseConnecting = null;
  releaseConfirming = null;
  reader.confirmHeld = false;
  disconnectListener = null;
  updateListeners = {};
}

/** Whether Stripe's reading screen is shown, held open (`collect: "hold"`). */
export function collecting(): boolean {
  return releaseHeld !== null;
}

/** Ends the reading held open: the card read, declined, or the screen closed. */
export function releaseCollect(outcome: Exclude<Outcome, "hold"> = "approve"): void {
  const release = releaseHeld;
  releaseHeld = null;
  release?.(outcome);
}

/** Whether a confirmation is held (`confirmHeld`), on its way to Stripe. */
export function confirming(): boolean {
  return releaseConfirming !== null;
}

/** Ends the confirmation held: Stripe answers as `reader.confirm` says now. */
export function releaseConfirm(): void {
  const release = releaseConfirming;
  releaseConfirming = null;
  release?.();
}

/** Ends the connection held (`connect: "hold"`): it goes on as `reader` says now. */
export function releaseConnect(): void {
  const release = releaseConnecting;
  releaseConnecting = null;
  release?.();
}

/** The reader dropped by the system (the app in the background on iPhone). */
export function dropReader(): void {
  connected = false;
  disconnectListener?.();
}

/**
 * The reader's configuration being installed while it connects (held with `connect: "hold"`):
 * its start, then each progress given (0 to 1), as the SDK reports them.
 */
export function installConfiguration(...progress: number[]): void {
  updateListeners.start?.();
  for (const value of progress) updateListeners.progress?.(value);
}

/** A payment's client secret, as Stripe has it (the SDK's copy may not carry it). */
function secretOf(intent: FakeIntent): string {
  return `${intent.id}_secret_Fake`;
}

/** Stripe's copy of a payment the app passes back. */
function stored(intent: FakeIntent): FakeIntent {
  return stripeIntents.get(secretOf(intent)) ?? intent;
}

/** A payment as the SDK gives it: without its client secret when `reader.clientSecret` is false. */
function given(intent: FakeIntent): FakeIntent {
  if (reader.clientSecret) return { ...intent, clientSecret: secretOf(intent) };
  const { clientSecret: _secret, ...rest } = intent;
  return rest;
}

function error(code: string, message = code, extra: Partial<FakeError> = {}): FakeError {
  return { name: "StripeError", code, message, nativeErrorCode: code, metadata: {}, ...extra };
}

/** The API's error code Stripe's SDK gives beside its own, when Stripe's API answered one. */
function apiErrorOf(apiCode: string | undefined): Partial<FakeError> {
  return apiCode ? { apiError: { code: apiCode, message: apiCode, declineCode: "" } } : {};
}

function charge(intent: FakeIntent) {
  return {
    id: `ch_${intent.id.slice(3)}`,
    amount: intent.amount,
    currency: intent.currency,
    status: "succeeded",
    paid: true,
    authorizationCode: "123456",
    paymentMethodDetails: {
      type: "card_present",
      cardPresentDetails: {
        brand: reader.card.brand,
        last4: reader.card.last4,
        expMonth: 12,
        expYear: 2030,
        receipt: {
          applicationPreferredName: "VISA CREDIT",
          dedicatedFileName: "A0000000031010",
          authorizationCode: "123456",
          authorizationResponseCode: "3030",
          accountType: "credit",
          cvm: "none"
        }
      }
    }
  };
}

export function StripeTerminalProvider({
  children,
  tokenProvider: provider
}: {
  children: ReactElement | ReactElement[];
  tokenProvider: () => Promise<string>;
  localeConfig: unknown;
  logLevel?: string;
}) {
  tokenProvider = provider;
  return children;
}

export function useStripeTerminal(
  callbacks: {
    onDidDisconnect?: () => void;
    onDidChangeConnectionStatus?: (s: string) => void;
    onDidStartInstallingUpdate?: (update: unknown) => void;
    onDidReportReaderSoftwareUpdateProgress?: (progress: number) => void;
  } = {}
) {
  disconnectListener = () => {
    callbacks.onDidDisconnect?.();
    callbacks.onDidChangeConnectionStatus?.("notConnected");
  };
  updateListeners = {
    start: () => callbacks.onDidStartInstallingUpdate?.({ deviceSoftwareVersion: "1.0" }),
    progress: (value) => callbacks.onDidReportReaderSoftwareUpdateProgress?.(value)
  };
  return api;
}

const api = {
  initialize: async () => {
    calls.push("initialize");
    return {};
  },
  easyConnect: async (params: Record<string, unknown>) => {
    calls.push("easyConnect");
    connects.push(params);
    if (reader.connect === "hold") {
      await new Promise<void>((resolve) => {
        releaseConnecting = resolve;
      });
    }
    try {
      await tokenProvider?.();
    } catch {
      return { error: error("CONNECTION_TOKEN_PROVIDER_ERROR") };
    }
    if (reader.connectError) {
      const { code, message, nativeErrorCode, apiCode } = reader.connectError;
      return {
        error: error(code, message, {
          ...(nativeErrorCode ? { nativeErrorCode } : {}),
          ...apiErrorOf(apiCode)
        })
      };
    }
    connected = true;
    return { reader: { serialNumber: "tap-to-pay", locationId: params.locationId } };
  },
  getConnectedReader: async () => ({ reader: connected ? { serialNumber: "tap-to-pay" } : null }),
  createPaymentIntent: async (params: { amount: number; currency: string }) => {
    calls.push("createPaymentIntent");
    intents.push(params);
    if (!connected) return { error: error("NOT_CONNECTED_TO_READER") };
    if (reader.createError) {
      const { code, apiCode } = reader.createError;
      return { error: error(code, code, apiErrorOf(apiCode)) };
    }
    const id = `pi_Fake${nextIntent++}`;
    const intent: FakeIntent = {
      id,
      amount: params.amount,
      currency: params.currency,
      clientSecret: `${id}_secret_Fake`,
      status: "requiresPaymentMethod",
      livemode: reader.livemode,
      created: "0",
      sdkUuid: id
    };
    stripeIntents.set(secretOf(intent), intent);
    return { paymentIntent: given(intent) };
  },
  collectPaymentMethod: async ({ paymentIntent }: { paymentIntent: FakeIntent }) => {
    calls.push("collectPaymentMethod");
    const outcome =
      reader.collect === "hold"
        ? await new Promise<Exclude<Outcome, "hold">>((resolve) => {
            releaseHeld = resolve;
          })
        : reader.collect;
    if (outcome === "cancel") return { error: error("CANCELED") };
    if (outcome === "timeout")
      return { error: error("CARD_READ_TIMED_OUT", "Card read timed out.") };
    if (outcome === "decline") {
      return {
        error: error("DECLINED_BY_STRIPE_API", "Your card was declined.", {
          apiError: {
            code: "card_declined",
            message: "Your card was declined.",
            declineCode: "generic_decline",
            type: "card_error"
          }
        })
      };
    }
    const read = { ...stored(paymentIntent), status: "requiresConfirmation" };
    stripeIntents.set(secretOf(read), read);
    return { paymentIntent: given(read) };
  },
  confirmPaymentIntent: async ({ paymentIntent }: { paymentIntent: FakeIntent }) => {
    calls.push("confirmPaymentIntent");
    if (reader.confirmHeld) {
      await new Promise<void>((resolve) => {
        releaseConfirming = resolve;
      });
    }
    const intent = stored(paymentIntent);
    const key = secretOf(intent);
    switch (reader.confirm) {
      case "succeed": {
        const paid = { ...intent, status: "succeeded", latestCharge: charge(intent) };
        stripeIntents.set(key, paid);
        return { paymentIntent: given(paid) };
      }
      case "decline": {
        const declined = { ...intent, status: "requiresPaymentMethod" };
        stripeIntents.set(key, declined);
        return {
          error: error("DECLINED_BY_STRIPE_API", "Your card has insufficient funds.", {
            apiError: {
              code: "card_declined",
              message: "Your card has insufficient funds.",
              declineCode: "insufficient_funds",
              type: "card_error"
            },
            paymentIntent: given(declined)
          })
        };
      }
      case "processing": {
        const processing = { ...intent, status: "processing" };
        stripeIntents.set(key, processing);
        return { paymentIntent: given(processing) };
      }
      case "noAnswer":
        // Stripe charged the card, its answer lost on the way.
        stripeIntents.set(key, { ...intent, status: "succeeded", latestCharge: charge(intent) });
        return { error: error("STRIPE_API_CONNECTION_ERROR", "The network connection was lost.") };
      case "declineLost":
        // Stripe declined the card, its answer lost on the way.
        stripeIntents.set(key, { ...intent, status: "requiresPaymentMethod" });
        return { error: error("STRIPE_API_CONNECTION_ERROR", "The network connection was lost.") };
      case "notSent":
        // Lost before reaching Stripe: the payment stays to confirm, nothing charged.
        return { error: error("STRIPE_API_CONNECTION_ERROR", "The network connection was lost.") };
    }
  },
  retrievePaymentIntent: async (clientSecret: string) => {
    calls.push("retrievePaymentIntent");
    if (reader.retrieve === "noAnswer") {
      return { error: error("STRIPE_API_CONNECTION_ERROR", "The network connection was lost.") };
    }
    const intent = stripeIntents.get(clientSecret);
    return intent
      ? { paymentIntent: given(intent) }
      : { error: error("STRIPE_API_ERROR", "No such payment_intent") };
  },
  cancelPaymentIntent: async ({ paymentIntent }: { paymentIntent: FakeIntent }) => {
    calls.push("cancelPaymentIntent");
    const intent = stored(paymentIntent);
    // A payment charged already is never cancelled.
    if (intent.status === "succeeded" || intent.status === "processing") {
      return { error: error("STRIPE_API_ERROR", "This PaymentIntent cannot be canceled") };
    }
    const canceled = { ...intent, status: "canceled" };
    stripeIntents.set(secretOf(canceled), canceled);
    return { paymentIntent: given(canceled) };
  },
  cancelCollectPaymentMethod: async () => {
    calls.push("cancelCollectPaymentMethod");
    releaseCollect("cancel");
    return {};
  },
  clearCachedCredentials: async () => {
    calls.push("clearCachedCredentials");
    return {};
  },
  disconnectReader: async () => {
    calls.push("disconnectReader");
    connected = false;
    return {};
  }
};
