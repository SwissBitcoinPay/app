import type { PasskeyClient } from "@breeztech/breez-sdk-spark/web";
import { bytesToHex } from "@noble/hashes/utils.js";

import { logFailure } from "@/lib/log/log";

import { PASSKEY_RP_NAME, WALLET_LABEL, getPasskeyRpId, passkeyUserName } from "./config";
import { PasskeyError, type PasskeyErrorCode } from "./errors";
import { signalUnknownPasskey } from "./passkey-signal";
import type { WalletSeed } from "./types";
import { WebPasskeyPrfProvider } from "./web-prf-provider";
import { isBreezWebLoaded, loadBreezWeb, type BreezWeb } from "./web-sdk";

/** Same API as passkey.ts. */
export type PasskeyWallet = {
  seed: WalletSeed;
  credentialId: ArrayBuffer | null;
  userHandle: string | null;
};

/** A copy that owns its buffer, as the app keeps credential ids as `ArrayBuffer`s. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

/**
 * Loads the web SDK (12.7 MB of WebAssembly) ahead of the first tap. Safari only allows a passkey
 * prompt shortly after a user gesture: loading the SDK after the tap could outlast that window.
 * Resolves once the load is over, even when it failed (offline): the next passkey call loads it
 * again and reports the failure.
 */
export function preparePasskeys(): Promise<void> {
  if (typeof WebAssembly === "undefined") return Promise.resolve();
  return loadBreezWeb().then(
    () => undefined,
    () => undefined
  );
}

/**
 * Whether a tap can ask for the passkey at once: the web SDK is loaded (see preparePasskeys). A
 * browser without WebAssembly has nothing to wait for: the passkey calls report it.
 */
export function passkeysReady(): boolean {
  return typeof WebAssembly === "undefined" || isBreezWebLoaded();
}

/**
 * Creates a passkey and derives its wallet, like passkey.ts: within the derivation of `signIn`,
 * which publishes nothing to Nostr (not `PasskeyClient.register()`, see passkey.ts).
 *
 * The passkeys belong to the RP ID of the build (PASSKEY_RP_ID). The browser allows it when the
 * web app is served on that host (the staging web app is), or when the RP host lists the web
 * app's origin in its `/.well-known/webauthn` (Related Origin Requests; Chrome, Safari, Firefox
 * from 152 with a consent prompt).
 */
export function createPasskeyWallet(now: Date = new Date()): Promise<PasskeyWallet> {
  return withPasskeyClient(passkeyUserName(now), async (client, provider) => {
    provider.expectCreation();
    const wallet = await signIn(client);
    return { ...wallet, userHandle: userHandleOf(provider.createdUserHandle) };
  });
}

/** Same as passkey.ts. */
export function signInWithPasskey(credentialId?: ArrayBuffer): Promise<PasskeyWallet> {
  return withPasskeyClient(undefined, (client) => signIn(client, credentialId));
}

async function signIn(client: PasskeyClient, credentialId?: ArrayBuffer): Promise<PasskeyWallet> {
  // With a label: the fast path, which neither queries nor publishes to the label store (Nostr).
  const response = await client.signIn({
    label: WALLET_LABEL,
    allowCredentials: credentialId ? [new Uint8Array(credentialId)] : undefined
  });
  return {
    seed: response.wallet.seed as unknown as WalletSeed,
    credentialId: response.credential ? toArrayBuffer(response.credential.credentialId) : null,
    userHandle: null
  };
}

/** Same as passkey.ts. */
function userHandleOf(bytes: Uint8Array | null): string | null {
  return bytes && bytes.length > 0 ? bytesToHex(bytes) : null;
}

async function withPasskeyClient<T>(
  userName: string | undefined,
  flow: (client: PasskeyClient, provider: WebPasskeyPrfProvider) => Promise<T>
): Promise<T> {
  const rpId = getPasskeyRpId();
  if (typeof WebAssembly === "undefined") {
    throw new PasskeyError("unsupported", "This browser does not run WebAssembly");
  }
  let web: BreezWeb;
  try {
    web = await loadBreezWeb();
  } catch (error) {
    throw new PasskeyError("failed", "The Breez SDK web build could not be loaded", {
      cause: error
    });
  }
  const provider = new WebPasskeyPrfProvider(
    new web.passkeys.PasskeyProvider({
      rpId,
      rpName: PASSKEY_RP_NAME,
      userName,
      userDisplayName: userName
    })
  );
  let client: PasskeyClient;
  try {
    // No Breez API key and no config: they only serve the label store, never used here.
    client = new web.sdk.PasskeyClient(provider);
  } catch (error) {
    throw toPasskeyError(web, provider, error, userName);
  }
  try {
    // "prfUnsupported" here is a browser without WebAuthn (see webAuthnAvailable).
    const availability = await client.checkAvailability();
    if (availability.type === "prfUnsupported") {
      throw new PasskeyError("unsupported", "This browser has no WebAuthn");
    }
    // "notAssociated" does not occur with the web bindings of 0.29.0 (see web-prf-provider.ts).
    if (availability.type === "notAssociated") {
      throw new PasskeyError("notAssociated", `${availability.source}: ${availability.reason}`);
    }
    return await flow(client, provider);
  } catch (error) {
    const failure = toPasskeyError(web, provider, error, userName);
    // The passkey's id is known when its pinned assertion gave no PRF; not when the provider
    // refused it at its creation (it does not give it).
    if (failure.code === "createdUnusable" && provider.createdCredentialId) {
      reportUnusable(toArrayBuffer(provider.createdCredentialId));
    }
    throw failure;
  } finally {
    client.free();
  }
}

/** Same as passkey.ts. */
function reportUnusable(credentialId: ArrayBuffer): void {
  signalUnknownPasskey(credentialId).catch((error: unknown) => {
    logFailure("Reporting an unusable passkey failed", error);
  });
}

/**
 * Errors of the web SDK to the codes of the passkey layer, from the provider's error class.
 * `userName`: the name of the passkey a creation makes (undefined at a login).
 */
function toPasskeyError(
  web: BreezWeb,
  provider: WebPasskeyPrfProvider,
  error: unknown,
  userName: string | undefined
): PasskeyError {
  if (error instanceof PasskeyError) return error;
  const message = error instanceof Error ? error.message : String(error);
  const code = passkeyErrorCode(web, provider.lastError);
  // A passkey created by a password manager that gives no PRF output: signing in with it would
  // fail the same way, nothing to finish with (as passkey.ts).
  if (code === "prfUnsupported" && (provider.createdCredentialId || createdWithoutPrf(provider))) {
    return new PasskeyError("createdUnusable", message, {
      cause: error,
      passkeyName: userName ?? null
    });
  }
  // Whatever else failed after the creation, the passkey exists: never create another one.
  if (provider.createdCredentialId) {
    return new PasskeyError("createdNotDerived", message, {
      cause: error,
      credentialId: toArrayBuffer(provider.createdCredentialId),
      userHandle: userHandleOf(provider.createdUserHandle)
    });
  }
  return new PasskeyError(code, message, { cause: error });
}

/**
 * The provider of 0.29.0 created a passkey, then refused it: its password manager does not
 * recognize PRF (`_registerCredential`). A plain Error, told by its message.
 */
const CREATED_WITHOUT_PRF = "Passkey created, but the active credential provider does not support";

function createdWithoutPrf(provider: WebPasskeyPrfProvider): boolean {
  const { lastError } = provider;
  return lastError instanceof Error && lastError.message.startsWith(CREATED_WITHOUT_PRF);
}

function passkeyErrorCode(web: BreezWeb, providerError: unknown): PasskeyErrorCode {
  const { passkeys } = web;
  if (providerError instanceof passkeys.PasskeyUserCancelledError) return "cancelled";
  if (providerError instanceof passkeys.PasskeyTimedOutError) return "timedOut";
  if (providerError instanceof passkeys.PasskeyCredentialNotFoundError) return "noCredential";
  if (providerError instanceof passkeys.PasskeyAlreadyExistsError) return "alreadyExists";
  if (!(providerError instanceof Error)) return "failed";
  // Plain Errors of the provider of 0.29.0, told apart by their message.
  const { message } = providerError;
  // No PRF output from the passkey, or from the password manager that has just created one (that
  // passkey is left unused; the provider does not give its id).
  if (message === "PRF not supported by authenticator" || message.startsWith(CREATED_WITHOUT_PRF)) {
    return "prfUnsupported";
  }
  // The browser's SecurityError: this origin may not use the RP ID, i.e. it is not listed in the
  // `/.well-known/webauthn` of the RP host, or that file could not be fetched.
  if (message.startsWith("Authentication failed: ")) return "notAssociated";
  return "failed";
}
