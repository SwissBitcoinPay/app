import { decodeBolt11 } from "@/lib/lightning/bolt11";
import { cleanServiceReason } from "@/lib/text";

import { SendError, WithdrawError } from "./errors";
import type { LnurlWithdrawRequest, WalletPayment, WithdrawSource } from "./types";

/**
 * What both wallet layers (wallet.ts, wallet.web.ts) do the same around the SDK's LNURL-withdraw
 * (LUD-03, `parse` then `lnurlWithdraw` of spark-sdk 0.32.0): check what the service answered,
 * read the SDK's failures, check the invoice the SDK gave the service. The SDK makes the invoice,
 * calls the service's callback with it, then waits for its payment.
 */

/**
 * How long `withdrawLnurl` lets the SDK wait for the service to pay the invoice before it returns
 * without the payment (`completionTimeoutSecs`): "Send" then follows it (useWithdraw).
 */
export const WITHDRAW_COMPLETION_TIMEOUT_SECS = 20;

const MSAT_PER_SAT = 1000n;

/**
 * The text before an LNURL service's own error in the SDK's errors (spark-sdk 0.32.0,
 * `LnurlError::EndpointError`'s Display): the service answered `{"status": "ERROR"}` (LUD-06).
 */
const ENDPOINT_ERROR = "endpoint error: ";

/** `LnurlError::InvalidUri`'s Display (0.32.0): the SDK refused the callback before calling it. */
const INVALID_URI = "lnurl has invalid uri";

/** An https URL with a host, else null. LNURL services must be served over TLS (LUD-01). */
function httpsUrl(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname !== "" ? url : null;
  } catch {
    return null;
  }
}

/**
 * What `parse` read of an LNURL-withdraw (its `LnurlWithdrawRequestDetails`, millisats as bigints)
 * as "Send" receives it, checked: the SDK's parser checks neither its bounds, nor its `k1`, nor its
 * callback's scheme (0.32.0). `url` is the service's URL, set by the parser (never the service's
 * answer): its host is the domain shown. The bounds become whole sats rounded inwards, the
 * minimum 1 sat at least: whatever amount is asked then fits the service's own bounds. Throws
 * `withdrawInvalid` for an answer out of shape.
 */
export function withdrawSourceOf(
  details: {
    callback: string;
    k1: string;
    defaultDescription: string;
    minWithdrawableMsat: bigint;
    maxWithdrawableMsat: bigint;
    url: string;
  },
  input: string,
  withdrawRequest: LnurlWithdrawRequest
): WithdrawSource {
  const url = httpsUrl(details.url);
  if (url === null) {
    throw new SendError("withdrawInvalid", "The LNURL-withdraw service's URL is not https");
  }
  if (httpsUrl(details.callback) === null) {
    throw new SendError("withdrawInvalid", "The LNURL-withdraw callback is not an https URL");
  }
  if (typeof details.k1 !== "string" || details.k1.trim() === "") {
    throw new SendError("withdrawInvalid", "The LNURL-withdraw has no k1");
  }
  const min = details.minWithdrawableMsat;
  const max = details.maxWithdrawableMsat;
  if (min < 0n || max < min) {
    throw new SendError("withdrawInvalid", "The LNURL-withdraw bounds are out of order");
  }
  const roundedUp = (min + MSAT_PER_SAT - 1n) / MSAT_PER_SAT;
  const minSats = roundedUp < 1n ? 1n : roundedUp;
  const maxSats = max / MSAT_PER_SAT;
  if (minSats > maxSats) {
    throw new SendError("withdrawInvalid", "The LNURL-withdraw bounds hold no whole sat");
  }
  return {
    request: input,
    domain: url.hostname.toLowerCase(),
    description: cleanServiceReason(
      typeof details.defaultDescription === "string" ? details.defaultDescription : ""
    ),
    minSats,
    maxSats,
    withdrawRequest
  };
}

/**
 * The text of an error the SDK threw: on iOS and Android, a uniffi `SdkError`'s `inner[0]` (its
 * message is its type and variant only); on the web, its message. Empty when it has none. Never
 * throws: `inner` may be a getter that does (src/lib/log/entry.ts).
 */
export function sdkErrorText(error: unknown): string {
  if (error === null || typeof error !== "object") return "";
  try {
    const { inner, message } = error as { inner?: unknown; message?: unknown };
    if (Array.isArray(inner) && typeof inner[0] === "string") return inner[0];
    return typeof message === "string" ? message : "";
  } catch {
    return "";
  }
}

/** Whether an error of the SDK's `parse` says that the LNURL service answered with an error. */
export function isLnurlRefusal(error: unknown): boolean {
  return sdkErrorText(error).includes(ENDPOINT_ERROR);
}

/**
 * The `SdkError` variants of spark-sdk 0.32.0 (`SdkError_Tags`) and, for the web build, the start
 * of their Display, which is the message of the plain Error it throws
 * (crates/breez-sdk/wasm/src/error.rs). `lnurlWithdraw` throws every variant but `LnurlError`
 * before it calls the service's callback (sdk/lnurl/mod.rs): the invoice, its metadata, the
 * amount. Null: a variant `lnurlWithdraw` never throws, or one without a text of its own.
 * Re-check on every Breez upgrade.
 */
const SDK_VARIANTS: Readonly<Record<string, string | null>> = {
  SparkError: "SparkSdkError: ",
  InsufficientFunds: null,
  InvalidUuid: "Invalid UUID: ",
  InvalidInput: "Invalid input: ",
  ConversionAmountOutOfRange: null,
  CrossChainAmountOutOfRange: null,
  CrossChainRouteUnavailable: null,
  CrossChainDisabled: null,
  NetworkError: "Network error: ",
  StorageError: "Storage error: ",
  ChainServiceError: "Chain service error: ",
  MaxDepositClaimFeeExceeded: null,
  MissingUtxo: null,
  DepositTooSmall: null,
  DepositClaimInProgress: null,
  RefundReplacementFeeTooLow: null,
  LnurlError: "Lnurl error: ",
  Signer: "Signer error: ",
  OptimizationAlreadyRunning: null,
  OptimizationCancelled: null,
  InsufficientCpfpFunds: null,
  TokenAllowance: null,
  Generic: "Error: "
};

/** An error of the SDK as withdrawFailure reads it: its variant (null: none known) and text. */
export type SdkFailure = { variant: string | null; text: string };

/** An error the native SDK threw: a uniffi `SdkError` names its variant in `tag`. */
export function nativeSdkFailure(error: unknown): SdkFailure {
  if (error === null || typeof error !== "object") return { variant: null, text: "" };
  let tag: unknown;
  try {
    tag = (error as { tag?: unknown }).tag;
  } catch {
    return { variant: null, text: "" };
  }
  const variant =
    typeof tag === "string" && Object.prototype.hasOwnProperty.call(SDK_VARIANTS, tag) ? tag : null;
  return { variant, text: sdkErrorText(error) };
}

/** An error the web SDK threw: a plain Error, its variant told by the start of its message. */
export function webSdkFailure(error: unknown): SdkFailure {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  for (const [variant, prefix] of Object.entries(SDK_VARIANTS)) {
    if (prefix !== null && message.startsWith(prefix)) {
      return { variant, text: message.slice(prefix.length) };
    }
  }
  return { variant: null, text: message };
}

/**
 * The reason an LNURL service gave in an SDK error's text, after ENDPOINT_ERROR, cleaned
 * (cleanServiceReason): null without that marker, or when nothing visible is left.
 */
export function lnurlRefusalReason(text: string): string | null {
  const at = text.indexOf(ENDPOINT_ERROR);
  if (at === -1) return null;
  const reason = cleanServiceReason(text.slice(at + ENDPOINT_ERROR.length));
  return reason === "" ? null : reason;
}

/**
 * What a failed `lnurlWithdraw` tells (spark-sdk 0.32.0, sdk/lnurl/mod.rs and
 * common/src/lnurl/withdraw.rs): an `LnurlError` whose text starts with ENDPOINT_ERROR, the
 * service refused (`refused`, its reason); with INVALID_URI, the SDK refused the callback before
 * calling it (`invalid`); any other `LnurlError` came from the call (no answer: `uncertain`).
 * Every other variant is thrown before the call (`notSent`). An error that is not the SDK's, or
 * of an unknown variant: `uncertain`, never an outcome claimed. Re-check on every Breez upgrade.
 */
export function withdrawFailure(
  variant: string | null,
  text: string,
  cause: unknown
): WithdrawError {
  if (variant === "LnurlError") {
    if (text.startsWith(ENDPOINT_ERROR)) {
      return new WithdrawError("refused", "The LNURL-withdraw service refused the request", {
        cause,
        reason: lnurlRefusalReason(text)
      });
    }
    if (text.startsWith(INVALID_URI)) {
      return new WithdrawError("invalid", "The SDK refused the LNURL-withdraw callback", { cause });
    }
    return new WithdrawError("uncertain", "The LNURL-withdraw service did not answer", { cause });
  }
  if (variant === null) {
    return new WithdrawError("uncertain", "The LNURL-withdraw request failed", { cause });
  }
  return new WithdrawError("notSent", "The LNURL-withdraw request could not be made", { cause });
}

/**
 * The payment hash of `invoice`, the one the SDK made and gave the service, once checked: this
 * network's (`networkHrp`, addressHrp), for exactly `amountSats` (hard rule 3). Otherwise
 * `uncertain`: the service has it already, whatever it pays is not known.
 */
export function checkWithdrawInvoice(
  invoice: string,
  amountSats: bigint,
  networkHrp: string
): string {
  const decoded = decodeBolt11(invoice);
  if (
    !decoded ||
    decoded.network !== networkHrp ||
    decoded.amountMsat !== amountSats * MSAT_PER_SAT
  ) {
    throw new WithdrawError("uncertain", "The SDK gave the service an unexpected invoice");
  }
  return decoded.paymentHash.toLowerCase();
}

/**
 * Whether `payment` is the payment of a withdrawal's invoice: a Lightning payment received,
 * completed, of that very payment hash. Nothing less tells that it came.
 */
export function isWithdrawReceipt(payment: WalletPayment | null, paymentHash: string): boolean {
  return (
    payment !== null &&
    payment.direction === "receive" &&
    payment.status === "completed" &&
    payment.network === "lightning" &&
    payment.paymentHash?.toLowerCase() === paymentHash.toLowerCase()
  );
}
