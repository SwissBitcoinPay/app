import { requireOptionalNativeModule } from "expo";
import { Platform } from "react-native";

import { base64UrlToBytes, bytesToBase64Url } from "@/lib/base64";
import { logFailure } from "@/lib/log/log";

import {
  SecurityKeyError,
  failureOf,
  retriesOf,
  toSecurityKeyError,
  toldAs,
  type SecurityKeyFailure
} from "./failures";
import { openSecurityKeyPrompt, type PromptSession, type SecurityKeyReason } from "./prompt";

/*
 * Passkeys on a FIDO2 security key, of any maker, over USB or NFC (modules/security-key, Android
 * only): where the system's prompt gives no PRF of a security key (microG answers without it),
 * or when a key is plugged as the user taps. The key asks its own fingerprint, or its PIN typed in
 * the app's panel (src/features/security-key/SecurityKeySheet.tsx). The seeds are the system
 * prompt's for the same passkey: same RP, PRF over hmac-secret with user verification, which the
 * native module checks (SecurityKeyCeremonies.kt).
 */

type Derived = { credentialId: string; seeds: string[] };

type SecurityKeyModule = {
  usbKeyPresent(): Promise<boolean>;
  makeCredential(request: {
    rpId: string;
    rpName: string;
    userName: string;
    excludeCredentials: string[];
    salts: string[];
    pin: string | null;
    replaced: string | null;
  }): Promise<{ credentialId: string; userId: string; seeds: string[] | null }>;
  getAssertion(request: {
    rpId: string;
    allowCredentials: string[];
    salts: string[];
    pin: string | null;
  }): Promise<Derived | { choices: string[] }>;
  choose(index: number): Promise<Derived | null>;
  /** Whether a ceremony was running on a key: it then answers by itself, cancelled there. */
  cancel(): Promise<boolean>;
  addListener(
    event: "onKeyFound",
    listener: (event: { transport: "usb" | "nfc" }) => void
  ): { remove(): void };
};

// Absent from iOS, the web, and a binary built before the module: the system's prompt alone.
const native =
  Platform.OS === "android" ? requireOptionalNativeModule<SecurityKeyModule>("SecurityKey") : null;

/** Whether this binary can talk to a security key itself. */
export function securityKeysAvailable(): boolean {
  return native !== null;
}

/** Whether a USB device that may be a security key is plugged now (false when it cannot tell). */
export async function usbSecurityKeyPresent(): Promise<boolean> {
  if (!native) return false;
  try {
    return await native.usbKeyPresent();
  } catch (error) {
    logFailure("Looking for a plugged security key failed", error);
    return false;
  }
}

export type SecurityKeyAccount = { rpId: string; rpName: string };

/** A passkey of the key and its seeds. */
export type SecurityKeySignIn = { credentialId: ArrayBuffer; seeds: ArrayBuffer[] };

/** The passkey created; `seeds` null when it was created but its PRF could not be read. */
/** `userId`: the user handle the module drew for the passkey (WebAuthn `user.id`). */
export type SecurityKeyCreation = {
  credentialId: ArrayBuffer;
  userId: ArrayBuffer;
  seeds: ArrayBuffer[] | null;
};

/** How many times a key taken away too early, or a finger not recognised, is asked again. */
const AGAIN_AT_MOST = 3;

/** Failures told by the caller, not the panel: it has another way (the system's prompt). */
type Options = { reason: SecurityKeyReason; quiet?: readonly SecurityKeyFailure[] };

/**
 * Creates a passkey on a security key and derives its seeds. `replaced`: the passkey of the same
 * account the system's prompt just created, which gave no PRF; the native module deletes it from
 * the key, if it is there.
 */
export async function createOnSecurityKey(
  account: SecurityKeyAccount & { userName: string },
  request: { salts: string[]; excludeCredentials: ArrayBuffer[]; replaced: ArrayBuffer | null },
  options: Options
): Promise<SecurityKeyCreation> {
  const module = requireNative();
  const created = await ceremony(options, (pin) =>
    module.makeCredential({
      rpId: account.rpId,
      rpName: account.rpName,
      userName: account.userName,
      excludeCredentials: request.excludeCredentials.map(toBase64Url),
      salts: request.salts,
      pin,
      replaced: request.replaced ? toBase64Url(request.replaced) : null
    })
  );
  return {
    credentialId: fromBase64Url(created.credentialId),
    userId: fromBase64Url(created.userId),
    seeds: created.seeds ? created.seeds.map(fromBase64Url) : null
  };
}

/** Derives the seeds of a passkey of the key: one of `allowCredentials`, any of the RP's if empty. */
export async function signInOnSecurityKey(
  account: SecurityKeyAccount,
  request: { salts: string[]; allowCredentials: ArrayBuffer[] },
  options: Options
): Promise<SecurityKeySignIn> {
  const module = requireNative();
  const derived = await ceremony(options, async (pin, session) => {
    const found = await module.getAssertion({
      rpId: account.rpId,
      allowCredentials: request.allowCredentials.map(toBase64Url),
      salts: request.salts,
      pin
    });
    if (!("choices" in found)) return found;
    const answer = await session.ask({ step: "choose", names: found.choices });
    if (answer.kind !== "choice") throw new SecurityKeyError("cancelled");
    const chosen = await module.choose(answer.index);
    if (!chosen) throw new SecurityKeyError("failed", "No passkey at the index chosen");
    return chosen;
  });
  return {
    credentialId: fromBase64Url(derived.credentialId),
    seeds: derived.seeds.map(fromBase64Url)
  };
}

function requireNative(): SecurityKeyModule {
  if (!native) throw new SecurityKeyError("failed", "No security key module in this binary");
  return native;
}

/**
 * Runs `run` on a key until it succeeds, asking the PIN when the key wants it, and again when the
 * key was taken away too early or did not recognise the finger. Every other failure is shown in
 * the panel (but the `quiet` ones), then thrown as a SecurityKeyError; one the panel tells without
 * a message of its own goes to the journal, with what failed (detailOf). A cancel while the key
 * works waits for its answer: what the key already did stands (a passkey created is never lost).
 */
async function ceremony<T>(
  options: Options,
  run: (pin: string | null, session: PromptSession) => Promise<T>
): Promise<T> {
  const module = requireNative();
  const session = openSecurityKeyPrompt();
  const found = module.addListener("onKeyFound", () => session.show({ step: "touch" }));
  let userCancelled = false;
  const cancelled = session.cancelled.then(async (): Promise<never> => {
    userCancelled = true;
    const running = await module.cancel().catch((error: unknown) => {
      logFailure("Cancelling a ceremony on a security key failed", error);
      return false;
    });
    // Cancelled on the key itself: the native ceremony answers `run`.
    if (running) return new Promise<never>(() => undefined);
    throw new SecurityKeyError("cancelled");
  });
  // Settled only by a cancel: never an unhandled rejection when none comes.
  cancelled.catch(() => undefined);
  let pin: string | null = null;
  let notice: "keyMoved" | "uvInvalid" | null = null;
  // The key asked again without the user doing anything (still plugged): a few times only.
  let againLeft = AGAIN_AT_MOST;
  try {
    for (;;) {
      session.show({ step: "connect", reason: options.reason, notice });
      try {
        return await Promise.race([run(pin, session), cancelled]);
      } catch (error) {
        // Cancelled while the key worked: no PIN asked, no retry, nothing shown.
        if (userCancelled) throw new SecurityKeyError("cancelled");
        const failure = failureOf(error);
        if (failure === "pinRequired" || failure === "pinInvalid") {
          const answer = await Promise.race([
            session.ask({
              step: "pin",
              wrong: failure === "pinInvalid",
              retries: retriesOf(error)
            }),
            cancelled
          ]);
          if (answer.kind !== "pin") throw new SecurityKeyError("cancelled");
          pin = answer.pin;
          notice = null;
          continue;
        }
        if ((failure === "connectionLost" || failure === "uvInvalid") && againLeft > 0) {
          againLeft--;
          notice = failure === "connectionLost" ? "keyMoved" : "uvInvalid";
          continue;
        }
        const failed = toSecurityKeyError(error);
        if (failure !== "cancelled" && !options.quiet?.includes(failure)) {
          // Told without a message of its own: what failed goes to the journal, for support.
          if (toldAs(failure) === "failed") {
            logFailure("A ceremony on a security key failed", failed);
          }
          await Promise.race([
            session.ask({ step: "failed", failure, code: supportCode(failed) }),
            cancelled
          ]).catch(() => undefined);
        }
        throw failed;
      }
    }
  } finally {
    found.remove();
    session.close();
  }
}

/**
 * The code the panel shows for support, with the failures it tells without a message of their own
 * (SecurityKeySheet.tsx): what the native module told failed, else the failure's name
 * ("connectionLost": a binary built before the module told more), else none.
 */
function supportCode(error: SecurityKeyError): string | null {
  return error.detail ?? (error.failure === "failed" ? null : error.failure);
}

function toBase64Url(buffer: ArrayBuffer): string {
  return bytesToBase64Url(new Uint8Array(buffer));
}

function fromBase64Url(text: string): ArrayBuffer {
  const bytes = base64UrlToBytes(text);
  if (!bytes) throw new SecurityKeyError("failed", "The security key module answered no base64url");
  return new Uint8Array(bytes).buffer;
}
