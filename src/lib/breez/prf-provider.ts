import type {
  CreatePasskeyOutput,
  DeriveSeedsOutput,
  DeriveSeedsRequest,
  DomainAssociation,
  PrfProvider,
  PrfProviderError
} from "@breeztech/breez-sdk-spark-react-native";
import type { PasskeyProvider } from "@breeztech/breez-sdk-spark-react-native/passkey-prf-provider";
import { Platform } from "react-native";

import { SecurityKeyError, type SecurityKeyFailure } from "@/lib/security-key/failures";
import type { SecurityKeyReason } from "@/lib/security-key/prompt";
import {
  createOnSecurityKey,
  securityKeysAvailable,
  signInOnSecurityKey,
  usbSecurityKeyPresent,
  type SecurityKeyAccount
} from "@/lib/security-key/security-key";

import { createDevicePasskey, DevicePasskeyError } from "./passkey-create";

type BreezSdk = typeof import("@breeztech/breez-sdk-spark-react-native");
type PasskeyModule = typeof import("@breeztech/breez-sdk-spark-react-native/passkey-prf-provider");

/**
 * Whether the system offers the passkeys of this device only (`undefined`: the native module's
 * default, `true`). Not on Android: Credential Manager also offers a security key (USB, NFC) and
 * the passkey of another device (QR code). The system reads a security key's PRF and asks for its
 * PIN or fingerprint itself. On iOS, the SDK only asks for the platform's passkeys: no security key
 * to offer.
 */
function preferImmediatelyAvailable(): boolean | undefined {
  return Platform.OS === "android" ? false : undefined;
}

/**
 * Failures of a sign-in on a key plugged as the user tapped after which the system's prompt opens:
 * the key has no passkey of the app, its panel was cancelled, or it failed without a message of
 * its own (its panel told it first), which the system's prompt may not.
 */
const SYSTEM_AFTER_PLUGGED: readonly SecurityKeyFailure[] = [
  "noCredential",
  "cancelled",
  "failed",
  "connectionLost",
  "uvInvalid"
];

/**
 * The first Android API level (14) where a creation without any password manager able to save the
 * passkey is told apart (`noProvider`, the framework's TYPE_NO_CREATE_OPTIONS) and a sign-in on the
 * same phone fails as `noCredential`: the key's panel follows both. Below, without Play services,
 * the sign-in fails without saying so (the SDK's `unknown`): a passkey made on a key held against
 * the phone could not be signed in with that way. The message alone then.
 */
export const NO_PROVIDER_KEY_MIN_API = 34;

/**
 * Whether the security key's panel opens after a creation that found no password manager to save
 * the passkey: Android from NO_PROVIDER_KEY_MIN_API, with a binary that talks to a key itself.
 */
export function securityKeyAfterNoProvider(): boolean {
  return (
    Platform.OS === "android" &&
    securityKeysAvailable() &&
    typeof Platform.Version === "number" &&
    Platform.Version >= NO_PROVIDER_KEY_MIN_API
  );
}

/** The RP of the passkeys, and the name of the one created, if any (as given to the native module). */
export type PasskeyAccount = SecurityKeyAccount & { userName: string | undefined };

/*
 * The grace after a creation the SDK does not arm when the app's module created the passkey
 * (passkey-create.ts): its `PostCreateGraceTracker` (Breez SDK 0.32.0), armed by its own creation
 * only, for the assertion that follows when the creation gave no PRF output. A passkey just
 * created is briefly not ready: on iOS, the SDK waits before asserting it; on Android, it asks again
 * while Credential Manager does not list it yet, without a prompt (among this device's passkeys).
 */
/** iOS: how long after the creation its assertion waits (`PostCreateGraceTracker.defaultTotal`). */
export const IOS_POST_CREATE_GRACE_MS = 800;
/** Android: until when after the creation its assertion asks again (`DEFAULT_DURATION_MS`). */
export const ANDROID_POST_CREATE_GRACE_MS = 5_000;
/** Android: the gap between those asks (`RETRY_INTERVAL_MS`). */
export const ANDROID_POST_CREATE_RETRY_MS = 100;

/** The passkey made by the system's prompt, by the app's module or the SDK's. */
type SystemCreation = {
  credentialId: ArrayBuffer;
  userHandle: ArrayBuffer | null;
  /** "unsupported": its password manager did not recognize PRF (known from the app's module only). */
  prf: "enabled" | "unsupported";
  seeds: ArrayBuffer[] | null;
  /** When the app's module created it, for the grace; null when the SDK did (it waits itself). */
  createdAt: number | null;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

/** A copy that owns its buffer, as the SDK bindings take `ArrayBuffer`s. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

/**
 * The SDK's `PrfProvider` over its built-in React Native `PasskeyProvider`, which cannot be given
 * to `PasskeyClient` as is in Breez SDK 0.32.0 (checked in the SDK and uniffi sources):
 * - it throws `PasskeyPrfException`, not `PrfProviderError`. uniffi hands any other error to Rust
 *   as an unexpected callback error, which the SDK reads as `PrfProviderError.Generic`
 *   (`From<UnexpectedUniFFICallbackError>`, core/src/error.rs): a dismissed biometric prompt
 *   would not read as `UserCancelled`. Every method here only throws `PrfProviderError`;
 * - `createPasskey` returns `null`s where the bindings expect `undefined`: lowering them fails and
 *   the call never settles.
 *
 * Its domain check (`checkDomainAssociation`) is left out, see ours. It also creates the passkey
 * of the registration flow, see `expectCreation`: through the app's own module when the binary has
 * it (passkey-create.ts), which tells a password manager without PRF at once.
 *
 * On Android, it also talks to a security key itself (src/lib/security-key/): at once when one is
 * plugged as the user taps, and after the system's prompt when it gave no PRF (microG answers a
 * security key's ceremony without it), found no password manager to save the account's passkey
 * (a phone without any, `noProvider`), or offered no passkey of the app at a sign-in (the same
 * phone, whose account's passkey may be on a key held against it: the system offers none).
 */
export class PasskeyPrfProvider implements PrfProvider {
  /** Set by `expectCreation`, for the next `deriveSeeds` only. */
  private creation: { excludeCredentials: Uint8Array[] } | null = null;

  /** The passkey created through this provider, once the create ceremony succeeded. */
  createdCredentialId: ArrayBuffer | null = null;

  /**
   * The user handle (`user.id`) of that passkey, drawn by the SDK's provider; null when it gave
   * none.
   */
  createdUserHandle: ArrayBuffer | null = null;

  /**
   * The passkey just created that can never give a wallet, its password manager without PRF: to
   * report as unknown (passkey.ts). Null once a security key's passkey replaced it.
   */
  unusableCredentialId: ArrayBuffer | null = null;

  /**
   * The creation failed because no password manager of the device offered to save the passkey
   * (Android): nothing was created (passkey.ts). False once a security key's passkey replaced it.
   */
  noProvider = false;

  constructor(
    private readonly sdk: BreezSdk,
    private readonly passkeys: PasskeyModule,
    private readonly provider: PasskeyProvider,
    private readonly account: PasskeyAccount
  ) {}

  /**
   * Makes the next `deriveSeeds` a registration: it creates the passkey with PRF evaluated for
   * the requested salts in the create ceremony, and asserts the new passkey only when the
   * platform did not evaluate it (the fallback of the SDK's `register()` too).
   */
  expectCreation(excludeCredentials: ArrayBuffer[] = []): void {
    this.creation = { excludeCredentials: excludeCredentials.map((id) => new Uint8Array(id)) };
  }

  deriveSeeds = async (request: DeriveSeedsRequest): Promise<DeriveSeedsOutput> => {
    const creation = this.creation;
    this.creation = null;
    try {
      const plugged = securityKeysAvailable() && (await usbSecurityKeyPresent());
      if (creation) {
        if (plugged) {
          const created = await this.createOnPluggedKey(request.salts, creation);
          if (created) return created;
        }
        // The plugged key's panel was cancelled: not opened again for the same tap.
        return await this.create(request.salts, creation, !plugged);
      }
      if (plugged) {
        const derived = await this.signInOnPluggedKey(request);
        if (derived) return derived;
      }
      try {
        return await this.assert(
          request.salts,
          request.allowCredentials,
          request.preferImmediatelyAvailableCredentials ?? preferImmediatelyAvailable()
        );
      } catch (error) {
        if (this.noPrfFromSystem(error)) {
          return await this.onKeyAfter(error, () =>
            this.signInOnKey(request.salts, request.allowCredentials, "fallback")
          );
        }
        // The plugged key was asked already: no second panel for the same tap.
        if (!plugged && this.noPasskeyFromSystem(error)) {
          return await this.onKeyAfter(error, () =>
            this.signInOnKey(request.salts, request.allowCredentials, "noPasskey")
          );
        }
        throw error;
      }
    } catch (error) {
      throw this.toPrfProviderError(error);
    }
  };

  /**
   * Through the system's prompt, then the security key itself when the system gave no PRF. A
   * password manager that does not recognize PRF at creation is told at once, without asserting
   * the passkey it made: it never gives a PRF output. No password manager to save the passkey
   * (`noProvider`): the key's panel opens, unless `offerKey` is false (a plugged key's panel was
   * cancelled for this tap).
   */
  private async create(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] },
    offerKey: boolean
  ): Promise<DeriveSeedsOutput> {
    let created: SystemCreation;
    try {
      created = await this.createThroughSystem(salts, creation);
    } catch (error) {
      if (!this.isNoProvider(error)) throw error;
      this.noProvider = true;
      if (!offerKey || !securityKeyAfterNoProvider()) throw error;
      return await this.onKeyAfter(error, () =>
        this.createOnKey(salts, creation, null, "noProvider")
      );
    }
    const { credentialId } = created;
    this.createdCredentialId = credentialId;
    this.createdUserHandle = created.userHandle;
    // Only a complete set is usable: some authenticators drop the second PRF output.
    if (created.seeds && created.seeds.length === salts.length) {
      return { seeds: created.seeds, credentialId, userId: created.userHandle ?? undefined };
    }
    try {
      if (created.prf === "unsupported") {
        throw new this.passkeys.PasskeyPrfException(
          "prfNotSupported",
          "Passkey created, but its password manager does not support the WebAuthn PRF extension"
        );
      }
      return await this.assertCreated(salts, credentialId, created.createdAt);
    } catch (error) {
      if (this.prfNotSupported(error)) this.unusableCredentialId = credentialId;
      if (!this.noPrfFromSystem(error)) throw error;
      // The passkey just made can never give its PRF here: another one, made on the key itself,
      // replaces it (deleted from the key when it is there).
      return await this.onKeyAfter(error, () =>
        this.createOnKey(salts, creation, credentialId, "fallback")
      );
    }
  }

  /**
   * The system's prompt: the app's module, which reads whether the password manager recognized
   * PRF, or the SDK's own creation in a binary without it (which reads nothing of it).
   */
  private async createThroughSystem(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] }
  ): Promise<SystemCreation> {
    const { rpId, rpName, userName } = this.account;
    if (userName) {
      let created;
      try {
        created = await createDevicePasskey(
          { rpId, rpName, userName },
          creation.excludeCredentials,
          salts
        );
      } catch (error) {
        throw error instanceof DevicePasskeyError
          ? new this.passkeys.PasskeyPrfException(error.code, error.message)
          : error;
      }
      if (created) {
        return {
          credentialId: toArrayBuffer(created.credentialId),
          userHandle: toArrayBuffer(created.userId),
          prf: created.prf,
          seeds: created.seeds?.map(toArrayBuffer) ?? null,
          createdAt: Date.now()
        };
      }
    }
    const created = await this.provider.createPasskey(creation.excludeCredentials, salts);
    const { userId } = created.credential;
    return {
      credentialId: toArrayBuffer(created.credential.credentialId),
      userHandle: userId ? toArrayBuffer(userId) : null,
      prf: "enabled",
      seeds: created.seeds?.map(toArrayBuffer) ?? null,
      createdAt: null
    };
  }

  /**
   * A plugged key's passkey; null when the key has none of the RP's (or not the one asked), or
   * the user cancelled the key's panel (the device plugged may be no security key: a headset):
   * the passkey may be in the phone's password manager, its prompt follows. Null too once the
   * panel told an unexpected failure (SYSTEM_AFTER_PLUGGED): the system's prompt talks to the key
   * its own way. No loop: the key's panel after the system's prompt (`fallback`) ends the sign-in
   * on its failure.
   */
  private async signInOnPluggedKey(request: DeriveSeedsRequest): Promise<DeriveSeedsOutput | null> {
    try {
      return await this.signInOnKey(request.salts, request.allowCredentials, "plugged");
    } catch (error) {
      if (error instanceof SecurityKeyError && SYSTEM_AFTER_PLUGGED.includes(error.failure)) {
        return null;
      }
      throw error;
    }
  }

  /** A passkey created on a plugged key; null when its panel was cancelled: the system's prompt. */
  private async createOnPluggedKey(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] }
  ): Promise<DeriveSeedsOutput | null> {
    try {
      return await this.createOnKey(salts, creation, null, "plugged");
    } catch (error) {
      if (error instanceof SecurityKeyError && error.failure === "cancelled") return null;
      throw error;
    }
  }

  private async signInOnKey(
    salts: string[],
    allowCredentials: ArrayBuffer[],
    reason: SecurityKeyReason
  ): Promise<DeriveSeedsOutput> {
    const { seeds, credentialId } = await signInOnSecurityKey(
      this.account,
      { salts, allowCredentials },
      { reason, quiet: reason === "plugged" ? ["noCredential"] : [] }
    );
    // The key's assertion is read without its user handle (security-key.ts).
    return { seeds, credentialId, userId: undefined };
  }

  private async createOnKey(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] },
    replaced: ArrayBuffer | null,
    reason: SecurityKeyReason
  ): Promise<DeriveSeedsOutput> {
    const { userName } = this.account;
    if (!userName) throw new SecurityKeyError("failed", "No user name for the passkey created");
    const created = await createOnSecurityKey(
      { ...this.account, userName },
      {
        salts,
        excludeCredentials: creation.excludeCredentials.map(toArrayBuffer),
        replaced
      },
      { reason }
    );
    // The key's passkey is the account's now, derived or not: never created again
    // (`createdNotDerived` in passkey.ts). Its user handle too, the one the key's passkey keeps.
    // The system's passkey it replaces is no longer one to report, nor its missing password manager
    // one to tell.
    this.createdCredentialId = created.credentialId;
    this.createdUserHandle = created.userId;
    this.unusableCredentialId = null;
    this.noProvider = false;
    if (!created.seeds) {
      throw new this.sdk.PrfProviderError.PrfEvaluationFailed(
        "The security key's passkey gave no PRF"
      );
    }
    return { seeds: created.seeds, credentialId: created.credentialId, userId: created.userId };
  }

  /** The system's prompt answered without the PRF, and this binary can ask a key itself. */
  private noPrfFromSystem(error: unknown): boolean {
    return Platform.OS === "android" && securityKeysAvailable() && this.prfNotSupported(error);
  }

  private prfNotSupported(error: unknown): boolean {
    return error instanceof this.passkeys.PasskeyPrfException && error.code === "prfNotSupported";
  }

  private noCredential(error: unknown): boolean {
    return error instanceof this.passkeys.PasskeyPrfException && error.code === "noCredential";
  }

  /**
   * The system's prompt offered no passkey of the app at a sign-in, and this binary can ask a key
   * itself: the passkey may be on a key held against the phone, which the system offers on no
   * phone without a password manager.
   */
  private noPasskeyFromSystem(error: unknown): boolean {
    return Platform.OS === "android" && securityKeysAvailable() && this.noCredential(error);
  }

  /** No password manager of the device offered to save the passkey (passkey-create.ts). */
  private isNoProvider(error: unknown): boolean {
    return error instanceof this.passkeys.PasskeyPrfException && error.code === "noProvider";
  }

  /**
   * Runs `onKey` after the system's prompt failed with `systemError`. When the key gives no seeds
   * (the panel cancelled, or its failure shown there), the system's failure stands: its message
   * tells what to do on the phone instead.
   */
  private async onKeyAfter(
    systemError: unknown,
    onKey: () => Promise<DeriveSeedsOutput>
  ): Promise<DeriveSeedsOutput> {
    try {
      return await onKey();
    } catch (error) {
      throw error instanceof SecurityKeyError ? systemError : error;
    }
  }

  isSupported = async (): Promise<boolean> => {
    try {
      return await this.provider.isSupported();
    } catch (error) {
      throw this.toPrfProviderError(error);
    }
  };

  /** Part of the interface; the flows of this app create passkeys through `expectCreation`. */
  createPasskey = async (
    excludeCredentials: ArrayBuffer[],
    salts: string[]
  ): Promise<CreatePasskeyOutput> => {
    try {
      const { credential, seeds } = await this.provider.createPasskey(
        excludeCredentials.map((id) => new Uint8Array(id)),
        salts
      );
      return {
        credential: {
          credentialId: toArrayBuffer(credential.credentialId),
          userId: credential.userId ? toArrayBuffer(credential.userId) : undefined,
          aaguid: credential.aaguid ? toArrayBuffer(credential.aaguid) : undefined,
          backupEligible: credential.backupEligible ?? undefined
        },
        seeds: seeds ? seeds.map(toArrayBuffer) : undefined
      };
    } catch (error) {
      throw this.toPrfProviderError(error);
    }
  };

  /**
   * Never asks the native module (Breez SDK 0.32.0, checked in its sources and React Native's):
   * - on iOS, its JavaScript passes `rpId` alone where the native method takes `rpId` and
   *   `teamId` before the promise's blocks. React Native's interop layer does not refuse too few
   *   arguments: the `resolve` block lands in `teamId`, bridging it to a Swift `String` raises an
   *   Objective-C exception, rethrown on the module's queue: the app aborted (SIGABRT) at each
   *   "Create my account" and "Log in";
   * - on Android, a `NotAssociated` answer is turned into `Skipped`: its answer never changes the
   *   outcome, only costs a request to Google (Digital Asset Links, up to 3 s).
   * The system checks the association during the ceremony anyway, as on the web
   * (web-prf-provider.ts): a domain not associated fails there.
   */
  checkDomainAssociation = async (): Promise<DomainAssociation> =>
    new this.sdk.DomainAssociation.Skipped({ reason: "Checked by the system's ceremony" });

  /**
   * The assertion of the passkey just created, pinned to it so that the seed comes from it and
   * not from another one. Its password manager may not list it yet: on Android, it is asked again
   * for a few seconds, among the passkeys of this device only (by the SDK's native module after
   * its own creation, here after the app's module's, `createdAt`). A security key is never one of
   * them: on Android, it is offered once that fails.
   */
  private async assertCreated(
    salts: string[],
    credentialId: ArrayBuffer,
    createdAt: number | null
  ) {
    if (createdAt !== null && Platform.OS === "ios") {
      await sleep(createdAt + IOS_POST_CREATE_GRACE_MS - Date.now());
    }
    try {
      return await this.assertListed(salts, credentialId, createdAt);
    } catch (error) {
      if (!this.noCredential(error) || Platform.OS !== "android") throw error;
      return await this.assert(salts, [credentialId], false);
    }
  }

  /**
   * Android, after the app's module's creation: asks again while the passkey is not listed, until
   * ANDROID_POST_CREATE_GRACE_MS after it. Each miss is a failure without a prompt, among this
   * device's passkeys (the native module's default).
   */
  private async assertListed(
    salts: string[],
    credentialId: ArrayBuffer,
    createdAt: number | null
  ): Promise<DeriveSeedsOutput> {
    for (;;) {
      try {
        return await this.assert(salts, [credentialId], undefined);
      } catch (error) {
        const graced =
          createdAt !== null &&
          Platform.OS === "android" &&
          this.noCredential(error) &&
          Date.now() < createdAt + ANDROID_POST_CREATE_GRACE_MS;
        if (!graced) throw error;
        await sleep(ANDROID_POST_CREATE_RETRY_MS);
      }
    }
  }

  private async assert(
    salts: string[],
    allowCredentials: ArrayBuffer[],
    preferImmediatelyAvailableCredentials: boolean | undefined
  ): Promise<DeriveSeedsOutput> {
    const { seeds, credentialId, userId } = await this.provider.deriveSeeds({
      salts,
      allowCredentials: allowCredentials.map((id) => new Uint8Array(id)),
      preferImmediatelyAvailableCredentials: preferImmediatelyAvailableCredentials ?? null
    });
    return {
      seeds: seeds.map(toArrayBuffer),
      credentialId: credentialId ? toArrayBuffer(credentialId) : undefined,
      userId: userId ? toArrayBuffer(userId) : undefined
    };
  }

  /**
   * A failure on a key plugged as the user tapped. Those the user can act on were shown in the
   * key's panel (security-key.ts): it ends as a cancel.
   */
  private securityKeyError(error: SecurityKeyError): PrfProviderError {
    const { PrfProviderError } = this.sdk;
    switch (error.failure) {
      case "noCredential":
        return new PrfProviderError.CredentialNotFound(error.message);
      case "excluded":
        return new PrfProviderError.CredentialAlreadyExists(error.message);
      case "timedOut":
        return new PrfProviderError.UserTimedOut();
      default:
        return new PrfProviderError.UserCancelled();
    }
  }

  /** Codes of `PasskeyPrfException` (passkey-prf-provider.ts of the SDK) to SDK errors. */
  private toPrfProviderError(error: unknown): PrfProviderError {
    const { PrfProviderError } = this.sdk;
    if (PrfProviderError.instanceOf(error)) return error;
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof SecurityKeyError) return this.securityKeyError(error);
    if (!(error instanceof this.passkeys.PasskeyPrfException)) {
      return new PrfProviderError.Generic(message);
    }
    switch (error.code) {
      case "userCancelled":
        return new PrfProviderError.UserCancelled();
      case "userTimedOut":
        return new PrfProviderError.UserTimedOut();
      case "prfNotSupported":
        return new PrfProviderError.PrfNotSupported();
      case "noCredential":
        return new PrfProviderError.CredentialNotFound(message);
      case "configuration":
        return new PrfProviderError.Configuration(message);
      case "credentialAlreadyExists":
        return new PrfProviderError.CredentialAlreadyExists(message);
      case "authenticationFailed":
        return new PrfProviderError.AuthenticationFailed(message);
      case "prfEvaluationFailed":
        return new PrfProviderError.PrfEvaluationFailed(message);
      default:
        return new PrfProviderError.Generic(message);
    }
  }
}
