import type {
  EasyConnectTapToPayParams,
  PaymentIntent,
  StripeError
} from "@stripe/stripe-terminal-react-native";
import { NativeModules, Platform } from "react-native";

import {
  INTERAC_COUNTRIES,
  TAP_TO_PAY_MIN_ANDROID_API,
  iosTapToPayEnabled,
  stripeAmountMultiple,
  stripeCurrencyDigits
} from "@/config/tap-to-pay";
import { logFailure } from "@/lib/log/log";
import { withSystemUi } from "@/lib/system-ui";
import { rescaleMinor } from "@/lib/terminal/amount";

import { isTestKey } from "./key";
import type { BankCardLink } from "./link";
import {
  isClientSecret,
  isPaymentIntentId,
  paymentIntentIdOf,
  type DeviceRefusal
} from "./store-format";
import { StripeApiError, createConnectionToken } from "./stripe-api";

/*
 * Bank card payments on the phone itself, through Stripe Terminal's React Native SDK
 * (@stripe/stripe-terminal-react-native): its reader is the phone (Tap to Pay), connected at the
 * device's Stripe link (the business's key and location), and its reading screen is Stripe's
 * (Android: an activity of its own process) or Apple's (iPhone: the system's sheet), never the
 * app's. The SDK is loaded only where its native module is in the build (not the web, nor Jest
 * without its fake): TapToPayHost mounts its provider and registers the SDK's calls here
 * (registerTerminalSdk). docs/bank-card-payments.md.
 *
 * Money: a payment is "paid" only once its confirmation answers `succeeded`. A confirmation sent
 * without a known answer is "unresolved", never paid nor failed, and never charged again on its
 * own: its client secret is kept (store.ts) and read again (resolveBankCardPayment).
 */

/** Why this device cannot take bank cards at all. */
export type TapToPayUnavailable =
  /** The web app. */
  | "web"
  /** An iPad: Apple's Tap to Pay is the iPhone's only. */
  | "ipad"
  /** An iOS build without Apple's entitlement (app.config.ts, IOS_TAP_TO_PAY_GRANTS). */
  | "iosNotEnabled"
  /** A build without Stripe's SDK (an older binary). */
  | "notInBuild"
  /** Android before 13. */
  | "androidVersion";

/** Whether this build and device can take bank cards, or why not. */
export function tapToPayUnavailable(): TapToPayUnavailable | null {
  if (Platform.OS === "web") return "web";
  if (Platform.OS === "ios") {
    if (Platform.isPad) return "ipad";
    if (!iosTapToPayEnabled()) return "iosNotEnabled";
  }
  if (!hasTerminalModule()) return "notInBuild";
  if (
    Platform.OS === "android" &&
    typeof Platform.Version === "number" &&
    Platform.Version < TAP_TO_PAY_MIN_ANDROID_API
  ) {
    return "androidVersion";
  }
  return null;
}

/** Whether Stripe's native module is in this build: its SDK may be loaded. */
export function hasTerminalModule(): boolean {
  return (NativeModules as Record<string, unknown>).StripeTerminalReactNative != null;
}

/** What the app calls of the SDK (its hook's functions, `useStripeTerminal`). */
export type TerminalSdk = {
  initialize: () => Promise<{ error?: StripeError }>;
  easyConnect: (params: EasyConnectTapToPayParams) => Promise<{ error?: StripeError }>;
  createPaymentIntent: (params: {
    amount: number;
    currency: string;
    description?: string;
    metadata?: Record<string, string>;
    captureMethod: "automatic";
    paymentMethodTypes?: ("cardPresent" | "interacPresent")[];
  }) => Promise<{ paymentIntent?: PaymentIntent.Type; error?: StripeError }>;
  collectPaymentMethod: (params: {
    paymentIntent: PaymentIntent.Type;
  }) => Promise<{ paymentIntent?: PaymentIntent.Type; error?: StripeError }>;
  confirmPaymentIntent: (params: {
    paymentIntent: PaymentIntent.Type;
  }) => Promise<{ paymentIntent?: PaymentIntent.Type; error?: StripeError }>;
  retrievePaymentIntent: (
    clientSecret: string
  ) => Promise<{ paymentIntent?: PaymentIntent.Type; error?: StripeError }>;
  cancelPaymentIntent: (params: {
    paymentIntent: PaymentIntent.Type;
  }) => Promise<{ paymentIntent?: PaymentIntent.Type; error?: StripeError }>;
  cancelCollectPaymentMethod: () => Promise<{ error?: StripeError }>;
  clearCachedCredentials: () => Promise<{ error?: StripeError }>;
  disconnectReader: () => Promise<{ error?: StripeError }>;
};

/** The device's link as the reader connects with it, and who holds the device. */
export type TerminalLink = {
  link: BankCardLink;
  /** The owner's device: it may accept Apple's terms (an employee's asks the owner). */
  owner: boolean;
  /** The business's name, which Apple's terms and sheet show. */
  merchantName: string;
};

/** Why a payment, or the reader's preparation, failed: what the merchant can do about it. */
export type BankCardFailure =
  /** Stripe refuses this phone's hardware: no NFC, no hardware keystore, an unsupported processor. */
  | "unsupportedDevice"
  /** Stripe refuses this phone's system: rooted, its bootloader unlocked, not the maker's own. */
  | "modifiedSystem"
  /** Android's security update is older than Stripe takes (12 months). */
  | "securityUpdate"
  /** Stripe no longer takes this version of its SDK: the app is to be updated. */
  | "appOutdated"
  /** NFC off in the phone's settings. */
  | "nfcOff"
  /** Location off or refused: Stripe requires it while taking payments. */
  | "location"
  /** Developer options, an accessibility service, a screen recording or an overlay. */
  | "insecure"
  /** The key no longer opens the account (revoked, replaced): the owner links Stripe again. */
  | "keyRefused"
  /** The key lacks a permission. */
  | "permission"
  /** The location was deleted in Stripe. */
  | "locationUnknown"
  /** Apple's terms not accepted yet on an employee's device: the owner accepts them. */
  | "appleTerms"
  /** Under Stripe's minimum for the currency. */
  | "amountTooSmall"
  /** No card read before Stripe's reading screen timed out: nothing was charged. */
  | "timedOut"
  /** Stripe refused the account (country not supported, details missing in Stripe). */
  | "accountRefused"
  /** No answer from Stripe. */
  | "network"
  /** Anything else. */
  | "other";

export type ReaderState =
  | { status: "idle" }
  /**
   * Being connected; `progress`, 0 to 1, once the SDK installs the reader's configuration (Tap to
   * Pay on iPhone the first time on a device, and after Apple updates it).
   */
  | { status: "preparing"; progress?: number }
  | { status: "ready" }
  | { status: "failed"; reason: BankCardFailure };

/** What a receipt can tell of a card payment, as the SDK gives it (empty when it does not). */
export type BankCardReceipt = {
  brand: string | null;
  last4: string | null;
  applicationName: string | null;
  aid: string | null;
  authorizationCode: string | null;
  authorizationResponseCode: string | null;
  accountType: string | null;
  cvm: string | null;
  receiptUrl: string | null;
};

export type BankCardPayment = {
  paymentIntentId: string;
  brand: string | null;
  last4: string | null;
  livemode: boolean;
  receipt: BankCardReceipt;
};

export type BankCardOutcome =
  | { status: "paid"; payment: BankCardPayment }
  /** The payer or the merchant closed the reading screen: nothing was charged. */
  | { status: "cancelled" }
  | { status: "declined"; reason: string | null; receipt: BankCardReceipt | null }
  | { status: "failed"; reason: BankCardFailure }
  /** Sent to Stripe without a known answer: neither paid nor failed until Stripe tells. */
  | ({ status: "unresolved" } & SentBankCardPayment);

/**
 * A payment whose confirmation went to Stripe: its id and its client secret, either null when the
 * SDK gave none (read again only with the client secret).
 */
export type SentBankCardPayment = {
  paymentIntentId: string | null;
  clientSecret: string | null;
  /** When its confirmation was sent, Unix milliseconds. */
  sentAt: number;
};

/** A sale to charge: its amount as typed (minor units, the app's digits), and what it is for. */
export type BankCardRequest = {
  minor: number;
  digits: number;
  currency: string;
  /** The link's country: Canada's debit cards are Interac's. */
  country: string;
  /** Shown in Stripe's dashboard: the sale's note, or none. */
  description?: string;
};

let sdk: TerminalSdk | null = null;
/** Why the last connection token was refused: tells a revoked key from a network failure. */
let lastTokenError: StripeApiError["code"] | null = null;
let current: TerminalLink | null = null;
let reader: ReaderState = { status: "idle" };
let preparing: Promise<ReaderState> | null = null;
let initialized = false;
/** The link the reader was connected with, to tell a link changed since. */
let connectedWith: string | null = null;
const listeners = new Set<(state: ReaderState) => void>();
const sdkListeners = new Set<() => void>();

function setReader(next: ReaderState): void {
  reader = next;
  for (const listener of listeners) listener(next);
}

function linkId({ link, owner }: TerminalLink): string {
  return `${link.key}|${link.locationId}|${owner ? "owner" : "member"}`;
}

/** The SDK's calls, once its provider is mounted (TapToPayHost); null when it is not. */
export function registerTerminalSdk(next: TerminalSdk | null): void {
  sdk = next;
  if (next === null) {
    initialized = false;
    connectedWith = null;
    setReader({ status: "idle" });
  }
  for (const listener of sdkListeners) listener();
}

export function terminalSdkReady(): boolean {
  return sdk !== null;
}

export function watchTerminalSdk(listener: () => void): () => void {
  sdkListeners.add(listener);
  return () => sdkListeners.delete(listener);
}

/**
 * The link the reader connects with (null: none). Another link than the reader's: its credentials
 * are cleared and it is disconnected, the next preparation connects anew.
 */
export async function setTerminalLink(next: TerminalLink | null): Promise<void> {
  const changed = (current ? linkId(current) : null) !== (next ? linkId(next) : null);
  current = next;
  if (!changed) return;
  preparing = null;
  setReader({ status: "idle" });
  const terminal = sdk;
  if (terminal && connectedWith !== null) {
    connectedWith = null;
    await terminal.disconnectReader().catch(() => undefined);
    await terminal.clearCachedCredentials().catch(() => undefined);
  }
}

export function readerState(): ReaderState {
  return reader;
}

export function watchReader(listener: (state: ReaderState) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The SDK's token provider: a connection token at the device's location, asked of Stripe with the
 * device's key. Rejects (the SDK then fails with CONNECTION_TOKEN_PROVIDER_ERROR) without a link.
 */
export async function fetchConnectionToken(): Promise<string> {
  const held = current;
  if (!held) throw new Error("No Stripe link on this device");
  try {
    return await createConnectionToken({ key: held.link.key }, held.link.locationId);
  } catch (error) {
    lastTokenError = error instanceof StripeApiError ? error.code : "network";
    throw error;
  }
}

/** Most of a Stripe decline's message kept for the screen. */
const MAX_DECLINE_LENGTH = 200;

/**
 * Apple's terms of Tap to Pay on iPhone not accepted, as Stripe's iOS SDK says it (its SCPError
 * codes, which the React Native bridge gives as `nativeErrorCode`, under a generic `code`): not
 * accepted yet (3930), their acceptance failed (3940), cancelled (2970), or an iCloud sign-in
 * needed first (2960).
 */
const APPLE_TERMS_ERRORS: ReadonlySet<string> = new Set(["3930", "3940", "2970", "2960"]);

/**
 * A refusal of the phone itself, for good: Stripe's requirements of the device, the same for its
 * simulated reader, which no retry nor setting of the app changes.
 */
export function isDeviceRefusal(failure: BankCardFailure): failure is DeviceRefusal {
  return failure === "unsupportedDevice" || failure === "modifiedSystem";
}

/** What the merchant can do about an SDK error (BankCardFailure). */
export function failureOf(error: StripeError): BankCardFailure {
  // Stripe's API tells an outdated security update under a generic SDK code.
  if (error.apiError?.code === "terminal_unsupported_android_patch") return "securityUpdate";
  switch (error.code) {
    case "TAP_TO_PAY_UNSUPPORTED_DEVICE":
    case "TAP_TO_PAY_UNSUPPORTED_ANDROID_VERSION":
    case "TAP_TO_PAY_UNSUPPORTED_PROCESSOR":
      return "unsupportedDevice";
    case "TAP_TO_PAY_DEVICE_TAMPERED":
      return "modifiedSystem";
    case "TAP_TO_PAY_LIBRARY_NOT_INCLUDED":
    case "UNSUPPORTED_READER_VERSION":
    case "UNSUPPORTED_SDK":
      return "appOutdated";
    case "TAP_TO_PAY_NFC_DISABLED":
      return "nfcOff";
    case "LOCATION_SERVICES_DISABLED":
      return "location";
    case "TAP_TO_PAY_INSECURE_ENVIRONMENT":
    case "TAP_TO_PAY_DEBUG_NOT_SUPPORTED":
      return "insecure";
    case "TAP_TO_PAY_READER_MERCHANT_BLOCKED":
      return "accountRefused";
    case "CONNECTION_TOKEN_PROVIDER_ERROR": {
      const reason = lastTokenError;
      return reason === "unknownKey"
        ? "keyRefused"
        : reason === "permission"
          ? "permission"
          : reason === "locationUnknown"
            ? "locationUnknown"
            : "network";
    }
    case "STRIPE_API_CONNECTION_ERROR":
    case "REQUEST_TIMED_OUT":
    case "NOT_CONNECTED_TO_INTERNET_AND_REQUIRE_ONLINE_SET":
      return "network";
    default:
      break;
  }
  // iOS tells Apple's terms not accepted under a generic code, by its native one.
  if (Platform.OS === "ios" && APPLE_TERMS_ERRORS.has(error.nativeErrorCode ?? "")) {
    return "appleTerms";
  }
  const apiCode = error.apiError?.code;
  if (apiCode === "amount_too_small") return "amountTooSmall";
  if (apiCode === "resource_missing") return "locationUnknown";
  if (apiCode === "account_invalid" || apiCode === "terminal_location_country_unsupported") {
    return "accountRefused";
  }
  return "other";
}

/**
 * Prepares the reader: the SDK initialized, then connected at the device's location (Apple's terms
 * shown on the owner's iPhone the first time; a test key's reader is simulated). At most one at a
 * time; "ready" at once when it already is.
 */
export function prepareReader(): Promise<ReaderState> {
  if (reader.status === "ready") return Promise.resolve(reader);
  preparing ??= (async (): Promise<ReaderState> => {
    const held = current;
    const terminal = sdk;
    if (!held || !terminal) return { status: "idle" };
    setReader({ status: "preparing" });
    try {
      if (!initialized) {
        const { error } = await terminal.initialize();
        if (error) throw error;
        initialized = true;
      }
      const id = linkId(held);
      if (connectedWith !== id) {
        lastTokenError = null;
        const { error } = await terminal.easyConnect({
          discoveryMethod: "tapToPay",
          simulated: isTestKey(held.link.key),
          locationId: held.link.locationId,
          autoReconnectOnUnexpectedDisconnect: true,
          merchantDisplayName: held.merchantName,
          tosAcceptancePermitted: held.owner
        });
        if (error) throw error;
        connectedWith = id;
      }
      const ready: ReaderState = { status: "ready" };
      // Another link set meanwhile: this preparation is not its.
      if (current === held) setReader(ready);
      return ready;
    } catch (error) {
      const reason = isStripeError(error) ? failureOf(error) : "other";
      logFailure("Preparing the Tap to Pay reader failed", error, false);
      const failed: ReaderState = { status: "failed", reason };
      if (current === held) setReader(failed);
      return failed;
    } finally {
      preparing = null;
    }
  })();
  return preparing;
}

function isStripeError(error: unknown): error is StripeError {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string"
  );
}

/**
 * How far the reader's configuration is installed, as the SDK reports it (0 to 1): told only while
 * the reader is being prepared, a value out of range brought back to it.
 */
export function readerConfigurationProgress(progress: number): void {
  if (reader.status !== "preparing" || !Number.isFinite(progress)) return;
  setReader({ status: "preparing", progress: Math.min(1, Math.max(0, progress)) });
}

/** The reader dropped (the app in the background on iPhone): the next payment prepares it again. */
export function readerDisconnected(): void {
  connectedWith = null;
  if (reader.status === "ready") setReader({ status: "idle" });
}

/**
 * The amount as Stripe takes it, in its minor units (stripeCurrencyDigits), exactly, and a multiple
 * of stripeAmountMultiple; null when no such integer is the sale's amount, or for a code of no
 * known currency.
 */
export function stripeAmountOf(minor: number, digits: number, currency: string): number | null {
  const multiple = stripeAmountMultiple(currency);
  if (multiple === null) return null;
  const amount = rescaleMinor(BigInt(minor), digits, stripeCurrencyDigits(currency));
  if (amount === null || amount <= 0n || amount % BigInt(multiple) !== 0n) return null;
  if (amount > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(amount);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 64) : null;
}

/** What the SDK tells of the card and its authorization, for a receipt. */
export function receiptOf(intent: PaymentIntent.Type | undefined): BankCardReceipt {
  const charge = intent?.latestCharge as
    | {
        authorizationCode?: unknown;
        receiptUrl?: unknown;
        paymentMethodDetails?: {
          cardPresentDetails?: Record<string, unknown>;
          interacPresentDetails?: Record<string, unknown>;
        };
      }
    | undefined;
  const details =
    charge?.paymentMethodDetails?.cardPresentDetails ??
    charge?.paymentMethodDetails?.interacPresentDetails ??
    (intent?.paymentMethod?.cardPresentDetails as Record<string, unknown> | undefined) ??
    (intent?.paymentMethod?.interacPresentDetails as Record<string, unknown> | undefined);
  const receipt = (details?.receipt ?? {}) as Record<string, unknown>;
  const last4 = text(details?.last4);
  const url = text(charge?.receiptUrl);
  return {
    brand: text(details?.brand),
    last4: last4 !== null && /^\d{4}$/.test(last4) ? last4 : null,
    applicationName: text(receipt.applicationPreferredName),
    aid: text(receipt.dedicatedFileName),
    authorizationCode: text(receipt.authorizationCode) ?? text(charge?.authorizationCode),
    authorizationResponseCode: text(receipt.authorizationResponseCode),
    accountType: text(receipt.accountType),
    cvm: text(receipt.cvm),
    receiptUrl: url !== null && url.startsWith("https://") ? url : null
  };
}

function paidOf(intent: PaymentIntent.Type): BankCardOutcome {
  const receipt = receiptOf(intent);
  return {
    status: "paid",
    payment: {
      paymentIntentId: intent.id ?? "",
      brand: receipt.brand,
      last4: receipt.last4,
      livemode: intent.livemode,
      receipt
    }
  };
}

function isDecline(error: StripeError): boolean {
  return (
    error.code === "DECLINED_BY_STRIPE_API" ||
    error.code === "DECLINED_BY_READER" ||
    error.code === "OFFLINE_TRANSACTION_DECLINED" ||
    (error.apiError?.type === "card_error" && error.apiError.code !== "amount_too_small")
  );
}

function declineOf(error: StripeError, intent?: PaymentIntent.Type): BankCardOutcome {
  const reason =
    text(error.apiError?.declineCode) !== null
      ? (error.apiError?.message ?? error.message)
      : error.message;
  return {
    status: "declined",
    reason:
      typeof reason === "string" && reason.trim() !== ""
        ? reason.trim().slice(0, MAX_DECLINE_LENGTH)
        : null,
    receipt: intent ? receiptOf(intent) : null
  };
}

export type CollectHooks = {
  /** The card was read: Stripe confirms the payment now ("Card payment in progress…"). */
  onProcessing?: () => void;
  /**
   * Before the confirmation goes: the payment to keep until its outcome is known (store.ts), even
   * without its id or client secret. The confirmation waits for it.
   */
  onConfirming?: (sent: SentBankCardPayment) => Promise<void>;
};

/** The reading being collected, which cancelBankCardRead stops. */
let collecting = false;

/**
 * A payment under way, from its creation to its confirmation's answer: a payment left without an
 * answer is not read again meanwhile (resolveBankCardPayment), for that reading could cancel the
 * very payment being confirmed (its PaymentIntent still "requires confirmation" until Stripe
 * answers). The app returns to the foreground as Stripe's or Apple's screen closes, which reads
 * the payments left (TapToPayHost.tsx).
 */
let paying = false;

/**
 * A payment read again "requires confirmation" is cancelled only once its confirmation was sent
 * this long ago: by then the confirmation reached Stripe or never will.
 */
export const UNCONFIRMED_CANCEL_AFTER_MS = 2 * 60_000;

/**
 * Charges `request` to a bank card: the reader prepared, a PaymentIntent created on the device
 * (automatic capture), Stripe's or Apple's reading screen, then the confirmation. Never rejects.
 */
export async function collectBankCardPayment(
  request: BankCardRequest,
  hooks: CollectHooks = {}
): Promise<BankCardOutcome> {
  paying = true;
  try {
    return await collect(request, hooks);
  } finally {
    paying = false;
  }
}

async function collect(
  request: BankCardRequest,
  { onProcessing, onConfirming }: CollectHooks
): Promise<BankCardOutcome> {
  const amount = stripeAmountOf(request.minor, request.digits, request.currency);
  if (amount === null) return { status: "failed", reason: "other" };
  const prepared = await prepareReader();
  if (prepared.status === "failed") return { status: "failed", reason: prepared.reason };
  const terminal = sdk;
  if (prepared.status !== "ready" || !terminal) return { status: "failed", reason: "other" };
  const created = await terminal.createPaymentIntent({
    amount,
    currency: request.currency.toLowerCase(),
    ...(request.description ? { description: request.description } : {}),
    metadata: { source: "sattle.me" },
    // Captured at once in every country: Australia does not take `automatic_async`, the SDK's
    // default.
    captureMethod: "automatic",
    ...(INTERAC_COUNTRIES.includes(request.country)
      ? { paymentMethodTypes: ["cardPresent", "interacPresent"] }
      : {})
  });
  if (created.error || !created.paymentIntent) {
    if (created.error) logFailure("Creating a card payment failed", created.error, false);
    return { status: "failed", reason: created.error ? failureOf(created.error) : "other" };
  }
  collecting = true;
  let collected: Awaited<ReturnType<TerminalSdk["collectPaymentMethod"]>>;
  try {
    // Stripe's activity (Android) or Apple's sheet (iPhone) over the app: not a departure of the
    // app (its lock, src/lib/system-ui.ts).
    collected = await withSystemUi(() =>
      terminal.collectPaymentMethod({ paymentIntent: created.paymentIntent! })
    );
  } finally {
    collecting = false;
  }
  if (collected.error || !collected.paymentIntent) {
    const error = collected.error;
    // Never charged: the PaymentIntent is let go.
    void terminal.cancelPaymentIntent({ paymentIntent: created.paymentIntent }).catch(() => {});
    if (!error) return { status: "failed", reason: "other" };
    if (error.code === "CANCELED" || error.code === "CANCELED_BY_READER") {
      return { status: "cancelled" };
    }
    if (isDecline(error)) return declineOf(error, error.paymentIntent);
    // Told as such, apart from a decline (Apple's rules): no card came, nothing failed.
    if (error.code === "CARD_READ_TIMED_OUT") return { status: "failed", reason: "timedOut" };
    logFailure("Reading a bank card failed", error, false);
    return { status: "failed", reason: failureOf(error) };
  }
  const read = collected.paymentIntent;
  onProcessing?.();
  const sent = sentPaymentOf(read, created.paymentIntent);
  await onConfirming?.(sent);
  let confirmed: Awaited<ReturnType<TerminalSdk["confirmPaymentIntent"]>>;
  try {
    confirmed = await terminal.confirmPaymentIntent({ paymentIntent: read });
  } catch (error) {
    logFailure("Confirming a card payment failed", error, false);
    return { status: "unresolved", ...sent };
  }
  return confirmedOutcome(confirmed, sent);
}

/** The id and client secret of a payment read, from the SDK's copies of it. */
function sentPaymentOf(read: PaymentIntent.Type, created: PaymentIntent.Type): SentBankCardPayment {
  const secret = [read.clientSecret, created.clientSecret].find(isClientSecret) ?? null;
  const id =
    [read.id, created.id].find(isPaymentIntentId) ??
    (secret !== null ? paymentIntentIdOf(secret) : null);
  // A secret of another PaymentIntent than the one confirmed is none of its.
  return {
    paymentIntentId: id,
    clientSecret:
      secret !== null && id !== null && paymentIntentIdOf(secret) !== id ? null : secret,
    sentAt: Date.now()
  };
}

function confirmedOutcome(
  confirmed: { paymentIntent?: PaymentIntent.Type; error?: StripeError },
  sent: SentBankCardPayment
): BankCardOutcome {
  const intent = confirmed.paymentIntent ?? confirmed.error?.paymentIntent;
  if (intent?.status === "succeeded" && intent.id) return paidOf(intent);
  const error = confirmed.error;
  if (error && isDecline(error)) return declineOf(error, intent);
  // Refused for good: nothing was charged.
  if (intent?.status === "requiresPaymentMethod" || intent?.status === "canceled") {
    return error ? declineOf(error, intent) : { status: "declined", reason: null, receipt: null };
  }
  // Sent without a known answer (an error of the network or the SDK, a payment still processing):
  // never told failed, whatever the SDK gave of it, for the card may have been charged.
  if (error) logFailure("Confirming a card payment failed", error, false);
  return { status: "unresolved", ...sent };
}

/**
 * The outcome of a payment sent without a known answer, read again from Stripe with its client
 * secret: paid, declined, cancelled (its confirmation never reached Stripe, sent at least
 * UNCONFIRMED_CANCEL_AFTER_MS ago: the PaymentIntent is cancelled first, so that nothing can
 * charge it any more), or still unresolved (no answer, still processing, no client secret to read
 * it with, or a payment under way on the device meanwhile: nothing is read then).
 */
export async function resolveBankCardPayment(sent: SentBankCardPayment): Promise<BankCardOutcome> {
  const unresolved: BankCardOutcome = {
    status: "unresolved",
    paymentIntentId: sent.paymentIntentId,
    clientSecret: sent.clientSecret,
    sentAt: sent.sentAt
  };
  const { clientSecret } = sent;
  if (clientSecret === null || paying) return unresolved;
  const prepared = await prepareReader();
  const terminal = sdk;
  if (prepared.status !== "ready" || !terminal) return unresolved;
  const read = await terminal.retrievePaymentIntent(clientSecret).catch((error: unknown) => {
    logFailure("Reading a card payment again failed", error, false);
    return null;
  });
  if (!read || (read.error && !read.paymentIntent)) return unresolved;
  const intent = read.paymentIntent;
  if (intent?.status === "succeeded" && intent.id) return paidOf(intent);
  if (intent?.status === "requiresPaymentMethod" || intent?.status === "canceled") {
    return { status: "declined", reason: null, receipt: receiptOf(intent) };
  }
  if (
    intent?.status === "requiresConfirmation" &&
    Date.now() - sent.sentAt >= UNCONFIRMED_CANCEL_AFTER_MS &&
    // Not the payment under way, started while this one was read.
    !paying
  ) {
    const cancelled = await terminal
      .cancelPaymentIntent({ paymentIntent: intent })
      .catch((error: unknown) => {
        logFailure("Cancelling a card payment never confirmed failed", error, false);
        return null;
      });
    if (cancelled?.paymentIntent?.status === "canceled") return { status: "cancelled" };
  }
  return unresolved;
}

/**
 * Stops the reading under way (a Lightning payment arrived, the screen left): before the card is
 * presented, nothing is charged.
 */
export async function cancelBankCardRead(): Promise<void> {
  if (!collecting || !sdk) return;
  await sdk.cancelCollectPaymentMethod().catch(() => undefined);
}

/** Tests only: the state of a fresh launch. */
export function resetTerminalForTests(): void {
  sdk = null;
  current = null;
  reader = { status: "idle" };
  preparing = null;
  initialized = false;
  connectedWith = null;
  lastTokenError = null;
  collecting = false;
  paying = false;
  listeners.clear();
  sdkListeners.clear();
}
