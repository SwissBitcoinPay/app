import type { WithdrawSource } from "./types";

export type WalletErrorCode =
  /** The SDK cannot run here: web build, or native library missing from the binary. */
  | "unavailable"
  /** The build is misconfigured: no Breez API key, or an invalid network in the app config. */
  | "notConfigured"
  /** A wallet is already connected (or connecting): disconnect it first. */
  | "alreadyConnected"
  /** `connect()` of the SDK failed; the SDK error is the `cause`. */
  | "connectFailed"
  /** No wallet is connected: sign in first. */
  | "notConnected"
  /** A request to the connected wallet failed; the SDK error is the `cause`. */
  | "requestFailed";

/** Error of the wallet layer, with a code the screens can map to a message. */
export class WalletError extends Error {
  readonly code: WalletErrorCode;

  constructor(code: WalletErrorCode, message: string, options?: { cause?: unknown }) {
    super(message);
    this.name = "WalletError";
    this.code = code;
    // Set by hand rather than through the ES2022 `cause` option of Error, so that it does not
    // depend on the JS engine.
    if (options && "cause" in options) this.cause = options.cause;
  }
}

export type PasskeyErrorCode =
  /** No passkey here: web build, or the passkey module is missing from the binary. */
  | "unsupported"
  /** The password manager holding the passkey does not implement the PRF extension. */
  | "prfUnsupported"
  /** The app is not associated with the RP domain (entitlement, association files). */
  | "notAssociated"
  /** The build is misconfigured: no passkey RP ID in the app config. */
  | "notConfigured"
  /** The user dismissed the system prompt. Never retried without a new tap. */
  | "cancelled"
  /** The system prompt closed on its inactivity timeout. */
  | "timedOut"
  /**
   * No password manager offered a passkey of this app: none on the device, or its manager could
   * not answer (Android reports both the same way).
   */
  | "noCredential"
  /** An excluded passkey is already on the device: sign in with it instead. */
  | "alreadyExists"
  /**
   * The passkey was created, then deriving its wallet failed. Recover by signing in with
   * `credentialId`: creating another passkey would leave this one behind.
   */
  | "createdNotDerived"
  /**
   * The passkey was created by a password manager that does not implement the PRF extension: it
   * can never give a wallet, nothing to recover with it. The next try creates another passkey, in
   * another password manager. `passkeyName` names the one left behind, for the user to delete it.
   */
  | "createdUnusable"
  /**
   * No password manager of the device offered to save the passkey (Android: none enabled, none
   * installed, or none that answered): nothing was created, nothing to recover. The next try
   * creates a passkey again.
   */
  | "noProvider"
  /** Any other failure; the SDK or provider error is the `cause`. */
  | "failed";

/** Error of the passkey layer, with a code the screens can map to a message. */
export class PasskeyError extends Error {
  readonly code: PasskeyErrorCode;
  /** The passkey to sign in with, set with `createdNotDerived`. */
  readonly credentialId: ArrayBuffer | null;
  /**
   * With `createdNotDerived`, the user handle of that passkey in lowercase hex
   * (PasskeyWallet.userHandle): a login with it does not give it again. Null when not known.
   */
  readonly userHandle: string | null;
  /** With `createdUnusable`, the name of the passkey left behind (passkeyUserName); else null. */
  readonly passkeyName: string | null;

  constructor(
    code: PasskeyErrorCode,
    message: string,
    options?: {
      cause?: unknown;
      credentialId?: ArrayBuffer;
      userHandle?: string | null;
      passkeyName?: string | null;
    }
  ) {
    super(message);
    this.name = "PasskeyError";
    this.code = code;
    this.credentialId = options?.credentialId ?? null;
    this.userHandle = options?.userHandle ?? null;
    this.passkeyName = options?.passkeyName ?? null;
    // By hand, like WalletError.
    if (options && "cause" in options) this.cause = options.cause;
  }
}

/**
 * Whether `error` itself is a PasskeyError of a prompt the user closed, or that closed on its
 * timeout: nothing failed. `error` only, never its causes: an error over a dismissed prompt failed
 * for its own reason, and `createdNotDerived` over one still leaves a passkey without its account.
 */
export function isPasskeyDismissal(error: unknown): boolean {
  return error instanceof PasskeyError && (error.code === "cancelled" || error.code === "timedOut");
}

export type SendErrorCode =
  /** Neither a Lightning address, a Lightning invoice, an LNURL nor a Bitcoin address. */
  | "unrecognized"
  /** Recognized, but not something "Send" pays (BOLT12, Spark invoice, LNURL-auth…). */
  | "unsupported"
  /** An address or invoice of another Bitcoin network than this build's. */
  | "otherNetwork"
  /** A Lightning invoice past its expiry. */
  | "expired"
  /** A Lightning address whose server could not be reached (or that it does not know). */
  | "unreachable"
  /** An LNURL whose service could not be reached. */
  | "lnurlUnreachable"
  /** An LNURL whose service answered with an error (LUD-06): a used or empty voucher… */
  | "lnurlRefused"
  /**
   * A valid LNURL-withdraw (LUD-03): nothing to pay, something to receive. `withdraw` holds what
   * was read; "Send" of the account's wallet offers to receive it, every other form refuses it.
   */
  | "withdraw"
  /** An LNURL-withdraw whose service answered out of shape (bounds, callback, k1, URL). */
  | "withdrawInvalid";

/** Error of `parseSendInput`, with a code the send sheet maps to an instruction. */
export class SendError extends Error {
  readonly code: SendErrorCode;
  /** With `withdraw`: the LNURL-withdraw read, checked. Null otherwise. */
  readonly withdraw: WithdrawSource | null;

  constructor(
    code: SendErrorCode,
    message: string,
    options?: { cause?: unknown; withdraw?: WithdrawSource }
  ) {
    super(message);
    this.name = "SendError";
    this.code = code;
    this.withdraw = options?.withdraw ?? null;
    // By hand, like WalletError.
    if (options && "cause" in options) this.cause = options.cause;
  }
}

export type WithdrawErrorCode =
  /** The service answered the request with an error (LUD-03): `reason` is its own, cleaned. */
  | "refused"
  /** The SDK refused the service's callback before calling it (not https, a private host). */
  | "invalid"
  /** Nothing was asked of the service: the invoice could not be made, the wallet failed… */
  | "notSent"
  /**
   * The request may have reached the service, whose answer is not known (no answer, an error of
   * an unknown kind, an invoice out of shape): its payment may still come.
   */
  | "uncertain";

/** Error of `withdrawLnurl`, with a code the send sheet maps to what it says. */
export class WithdrawError extends Error {
  readonly code: WithdrawErrorCode;
  /** With `refused`: the service's reason, cleaned (cleanServiceReason); null without one. */
  readonly reason: string | null;

  constructor(
    code: WithdrawErrorCode,
    message: string,
    options?: { cause?: unknown; reason?: string | null }
  ) {
    super(message);
    this.name = "WithdrawError";
    this.code = code;
    this.reason = options?.reason ?? null;
    // By hand, like WalletError.
    if (options && "cause" in options) this.cause = options.cause;
  }
}
