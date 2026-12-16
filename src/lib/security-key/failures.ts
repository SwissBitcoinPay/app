import { isName } from "@/lib/log/entry";

/** Why a ceremony on a security key failed (modules/security-key, SecurityKeyCeremonies.kt). */
export const SECURITY_KEY_FAILURES = [
  "cancelled",
  "pinRequired",
  "pinInvalid",
  "uvInvalid",
  "pinBlocked",
  "noUserVerification",
  "keyFull",
  "noCredential",
  "excluded",
  "timedOut",
  "prfUnsupported",
  "connectionLost",
  "failed"
] as const;

export type SecurityKeyFailure = (typeof SECURITY_KEY_FAILURES)[number];

/** The failures the key's panel tells by name (SecurityKeySheet.tsx). */
const TOLD = [
  "pinBlocked",
  "noUserVerification",
  "keyFull",
  "noCredential",
  "excluded",
  "timedOut",
  "prfUnsupported"
] as const;

export type ToldFailure = (typeof TOLD)[number] | "failed";

/** How the panel tells `failure`: by its name, or as "failed" when it has no message of its own. */
export function toldAs(failure: SecurityKeyFailure): ToldFailure {
  return (TOLD as readonly SecurityKeyFailure[]).includes(failure)
    ? (failure as ToldFailure)
    : "failed";
}

/** The kind of the cause of a SecurityKeyError, as the journal reads it (src/lib/log/entry.ts). */
const CAUSE_KIND = "SecurityKeyCause";

export class SecurityKeyError extends Error {
  /** Its failure, as the journal reads an error's code (src/lib/log/entry.ts). */
  readonly code: SecurityKeyFailure;

  /**
   * `detail`: what the native module told failed (detailOf), for support; it is also its cause,
   * which the journal keeps.
   */
  constructor(
    readonly failure: SecurityKeyFailure,
    message: string = failure,
    readonly detail: string | null = null
  ) {
    super(message);
    this.name = "SecurityKeyError";
    this.code = failure;
    // By hand, not through the ES2022 option of Error: no reliance on the JS engine (as WalletError).
    if (detail !== null) this.cause = { name: CAUSE_KIND, code: detail };
  }
}

/** The failure of an error of the native module: its code, when it is one of ours. */
export function failureOf(error: unknown): SecurityKeyFailure {
  if (error instanceof SecurityKeyError) return error.failure;
  const code = (error as { code?: unknown } | null)?.code;
  return (SECURITY_KEY_FAILURES as readonly unknown[]).includes(code)
    ? (code as SecurityKeyFailure)
    : "failed";
}

/** Retries left the native module tells with a wrong PIN or fingerprint (its message). */
export function retriesOf(error: unknown): number | null {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message !== "string" || !/^\d{1,3}$/.test(message)) return null;
  return Number(message);
}

/**
 * What failed, as the native module tells it in its message (SecurityKeyCeremonies.kt's causeOf:
 * `ctap-27`, `io-TagLostException`), null when it tells nothing more than its code. Untrusted:
 * kept only as a name the journal keeps (isName: a letter first, then letters, digits, `_` and
 * `-`, 40 characters and 3 digits at most), so never retries left, a value nor a sentence; and
 * not the code itself, which a binary built before causeOf repeats there.
 */
export function detailOf(error: unknown): string | null {
  if (error instanceof SecurityKeyError) return error.detail;
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  if (!isName(message) || message === code) return null;
  return message;
}

/**
 * `error`, of the native module or not, as a SecurityKeyError: its failure (failureOf), what
 * failed (detailOf), and `error` itself as its cause when it tells nothing more, as the journal
 * kept it.
 */
export function toSecurityKeyError(error: unknown): SecurityKeyError {
  if (error instanceof SecurityKeyError) return error;
  const failure = failureOf(error);
  const keyError = new SecurityKeyError(failure, failure, detailOf(error));
  if (keyError.detail === null && error !== undefined && error !== null) keyError.cause = error;
  return keyError;
}
