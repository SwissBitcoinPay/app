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

export class SecurityKeyError extends Error {
  constructor(
    readonly failure: SecurityKeyFailure,
    message: string = failure
  ) {
    super(message);
    this.name = "SecurityKeyError";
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
