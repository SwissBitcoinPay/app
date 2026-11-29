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

import {
  appleSecurityKeysAvailable,
  createOnApple,
  sameSeeds,
  signInOnApple
} from "@/lib/security-key/apple";
import { SecurityKeyError, type SecurityKeyFailure } from "@/lib/security-key/failures";
import {
  createOnSecurityKey,
  securityKeysAvailable,
  signInOnSecurityKey,
  usbSecurityKeyPresent,
  type SecurityKeyAccount
} from "@/lib/security-key/security-key";

type BreezSdk = typeof import("@breeztech/breez-sdk-spark-react-native");
type PasskeyModule = typeof import("@breeztech/breez-sdk-spark-react-native/passkey-prf-provider");

/**
 * Whether the system offers the passkeys of this device only (`undefined`: the native module's
 * default, `true`). Not on Android: Credential Manager also offers a security key (USB, NFC) and
 * the passkey of another device (QR code). The system reads a security key's PRF and asks for its
 * PIN or fingerprint itself. On iOS, the SDK only asks for the platform's passkeys: a security key
 * is offered by the app's own sheet (iOS 26.4 and later, `createOnAppleSheet`).
 */
function preferImmediatelyAvailable(): boolean | undefined {
  return Platform.OS === "android" ? false : undefined;
}

/**
 * After a passkey of the device is created, the wait before asserting it (the SDK's
 * PostCreateGraceTracker, iOS): Apple Passwords drops the second PRF output of a passkey this new.
 */
const POST_CREATE_GRACE_MS = 800;

/** Failures on a key plugged as the user tapped after which the system's prompt opens. */
const SYSTEM_AFTER_PLUGGED: readonly SecurityKeyFailure[] = ["noCredential", "cancelled"];

/** The RP of the passkeys, and the name of the one created, if any (as given to the native module). */
export type PasskeyAccount = SecurityKeyAccount & { userName: string | undefined };

function sameIds(a: ArrayBuffer, b: ArrayBuffer): boolean {
  return sameSeeds([a], [b]);
}

/** A copy that owns its buffer, as the SDK bindings take `ArrayBuffer`s. */
function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return new Uint8Array(bytes).buffer;
}

/**
 * The SDK's `PrfProvider` over its built-in React Native `PasskeyProvider`, which cannot be given
 * to `PasskeyClient` as is in Breez SDK 0.28.4 (checked in the SDK and uniffi sources):
 * - it throws `PasskeyPrfException`, not `PrfProviderError`. uniffi hands any other error to Rust
 *   as an unexpected callback error, on which Rust panics (`PrfProviderError` has no
 *   `From<UnexpectedUniFFICallbackError>`), and the SDK is built with `panic = "abort"`: a
 *   dismissed biometric prompt would crash the app. Every method here only throws
 *   `PrfProviderError`;
 * - `createPasskey` returns `null`s where the bindings expect `undefined`: lowering them fails and
 *   the call never settles.
 *
 * Its domain check (`checkDomainAssociation`) is left out, see ours. It also creates the passkey
 * of the registration flow, see `expectCreation`.
 *
 * On Android, it also talks to a security key itself (src/lib/security-key/): at once when one is
 * plugged as the user taps, and after the system's prompt when it gave no PRF (microG answers a
 * security key's ceremony without it). On iOS 26.4 and later, one system sheet offers the device's
 * passkeys and a security key (src/lib/security-key/apple.ts).
 */
export class PasskeyPrfProvider implements PrfProvider {
  /** Set by `expectCreation`, for the next `deriveSeeds` only. */
  private creation: { excludeCredentials: Uint8Array[] } | null = null;

  /** The passkey created through this provider, once the create ceremony succeeded. */
  createdCredentialId: ArrayBuffer | null = null;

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
      if (appleSecurityKeysAvailable()) {
        return creation
          ? await this.createOnAppleSheet(request.salts, creation)
          : await this.signInOnAppleSheet(request.salts, request.allowCredentials);
      }
      const plugged = securityKeysAvailable() && (await usbSecurityKeyPresent());
      if (creation) {
        if (plugged) {
          const created = await this.createOnPluggedKey(request.salts, creation);
          if (created) return created;
        }
        return await this.create(request.salts, creation);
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
        if (!this.noPrfFromSystem(error)) throw error;
        return await this.onKeyAfter(error, () =>
          this.signInOnKey(request.salts, request.allowCredentials, "fallback")
        );
      }
    } catch (error) {
      throw this.toPrfProviderError(error);
    }
  };

  /** Through the system's prompt, then the security key itself when the system gave no PRF. */
  private async create(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] }
  ): Promise<DeriveSeedsOutput> {
    const created = await this.provider.createPasskey(creation.excludeCredentials, salts);
    const credentialId = toArrayBuffer(created.credential.credentialId);
    this.createdCredentialId = credentialId;
    // Only a complete set is usable: some authenticators drop the second PRF output.
    if (created.seeds && created.seeds.length === salts.length) {
      return { seeds: created.seeds.map(toArrayBuffer), credentialId };
    }
    try {
      return await this.assertCreated(salts, credentialId);
    } catch (error) {
      if (!this.noPrfFromSystem(error)) throw error;
      // The passkey just made can never give its PRF here: another one, made on the key itself,
      // replaces it (deleted from the key when it is there).
      return await this.onKeyAfter(error, () =>
        this.createOnKey(salts, creation, credentialId, "fallback")
      );
    }
  }

  /**
   * A plugged key's passkey; null when the key has none of the RP's (or not the one asked), or
   * the user cancelled the key's panel (the device plugged may be no security key: a headset):
   * the passkey may be in the phone's password manager, its prompt follows.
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
    reason: "plugged" | "fallback"
  ): Promise<DeriveSeedsOutput> {
    const { seeds, credentialId } = await signInOnSecurityKey(
      this.account,
      { salts, allowCredentials },
      { reason, quiet: reason === "plugged" ? ["noCredential"] : [] }
    );
    return { seeds, credentialId };
  }

  private async createOnKey(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] },
    replaced: ArrayBuffer | null,
    reason: "plugged" | "fallback"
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
    // (`createdNotDerived` in passkey.ts).
    this.createdCredentialId = created.credentialId;
    if (!created.seeds) {
      throw new this.sdk.PrfProviderError.PrfEvaluationFailed(
        "The security key's passkey gave no PRF"
      );
    }
    return { seeds: created.seeds, credentialId: created.credentialId };
  }

  /**
   * iOS 26.4 and later: the system's sheet offers the device's passkeys and a security key. A
   * passkey of the device whose PRF came incomplete is asserted again through the SDK, pinned to
   * it. A security key's seeds count only when two of its readings agree: an output that differs
   * from one ceremony to the next would open another wallet each time. When the sheet fails
   * without saying why (a system that refuses both kinds of request together), the SDK's own
   * prompt follows: the device's passkeys only.
   */
  private async createOnAppleSheet(
    salts: string[],
    creation: { excludeCredentials: Uint8Array[] }
  ): Promise<DeriveSeedsOutput> {
    const { userName } = this.account;
    if (!userName) return await this.create(salts, creation);
    const created = await this.apple(
      () =>
        createOnApple(
          { rpId: this.account.rpId, userName },
          { salts, excludeCredentials: creation.excludeCredentials.map(toArrayBuffer) }
        ),
      () => this.create(salts, creation)
    );
    if (!("kind" in created)) return created;
    const credentialId = created.credentialId;
    // The passkey exists now, derived or not: never created again (`createdNotDerived`).
    this.createdCredentialId = credentialId;
    if (created.kind === "platform") {
      if (created.seeds?.length === salts.length) return { seeds: created.seeds, credentialId };
      // The wait the SDK keeps after its own creation: a passkey just made is briefly not ready.
      await new Promise((resolve) => setTimeout(resolve, POST_CREATE_GRACE_MS));
      return await this.assertCreated(salts, credentialId);
    }
    try {
      const first = created.seeds ?? (await this.readKey(salts, credentialId));
      const second = await this.readKey(salts, credentialId);
      if (!sameSeeds(first, second)) throw new Error("Two readings of the key gave other seeds");
      return { seeds: second, credentialId };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new this.sdk.PrfProviderError.PrfEvaluationFailed(message);
    }
  }

  private async signInOnAppleSheet(
    salts: string[],
    allowCredentials: ArrayBuffer[]
  ): Promise<DeriveSeedsOutput> {
    const found = await this.apple(
      () =>
        signInOnApple(
          { rpId: this.account.rpId },
          { salts, allowCredentials, securityKeyOnly: false }
        ),
      () => this.assert(salts, allowCredentials, undefined)
    );
    if (!("kind" in found)) return found;
    const credentialId = found.credentialId;
    if (found.kind === "platform") {
      if (found.seeds?.length === salts.length) return { seeds: found.seeds, credentialId };
      return await this.assert(salts, [credentialId], undefined);
    }
    if (!found.seeds) throw new this.sdk.PrfProviderError.PrfNotSupported();
    const again = await this.readKey(salts, credentialId);
    if (!sameSeeds(found.seeds, again)) {
      throw new this.sdk.PrfProviderError.PrfEvaluationFailed(
        "Two readings of the key gave other seeds"
      );
    }
    return { seeds: again, credentialId };
  }

  /** The seeds of the security key's passkey `credentialId`, the key alone offered. */
  private async readKey(salts: string[], credentialId: ArrayBuffer): Promise<ArrayBuffer[]> {
    const read = await this.apple(() =>
      signInOnApple(
        { rpId: this.account.rpId },
        { salts, allowCredentials: [credentialId], securityKeyOnly: true }
      )
    );
    if (read.kind !== "securityKey" || !read.seeds || !sameIds(read.credentialId, credentialId)) {
      throw new this.sdk.PrfProviderError.PrfEvaluationFailed(
        "The security key gave no PRF of its passkey"
      );
    }
    return read.seeds;
  }

  /**
   * The system's sheet: its failures as the SDK's; `otherwise`, when given, runs instead after a
   * failure the sheet did not explain.
   */
  private async apple<T>(run: () => Promise<T>): Promise<T>;
  private async apple<T, U>(run: () => Promise<T>, otherwise: () => Promise<U>): Promise<T | U>;
  private async apple<T, U>(run: () => Promise<T>, otherwise?: () => Promise<U>) {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof SecurityKeyError)) throw error;
      if (otherwise && error.failure === "failed") return await otherwise();
      const { PrfProviderError } = this.sdk;
      switch (error.failure) {
        case "cancelled":
          throw new PrfProviderError.UserCancelled();
        case "excluded":
          throw new PrfProviderError.CredentialAlreadyExists(error.message);
        case "noCredential":
          throw new PrfProviderError.CredentialNotFound(error.message);
        default:
          throw new PrfProviderError.Generic(error.message);
      }
    }
  }

  /** The system's prompt answered without the PRF, and this binary can ask a key itself. */
  private noPrfFromSystem(error: unknown): boolean {
    return (
      Platform.OS === "android" &&
      securityKeysAvailable() &&
      error instanceof this.passkeys.PasskeyPrfException &&
      error.code === "prfNotSupported"
    );
  }

  /**
   * Runs `onKey` after the system's prompt failed with `systemError`. When the key gives no seeds
   * (the panel cancelled, or its failure shown there), the system's failure stands: its message
   * tells to use another password manager.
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
   * Never asks the native module (Breez SDK 0.28.4, checked in its sources and React Native's):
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
   * not from another one. Its password manager may not list it yet: on Android, the native module
   * asks again for a few seconds, among the passkeys of this device only. A security key is never
   * one of them: on Android, it is offered once that fails.
   */
  private async assertCreated(salts: string[], credentialId: ArrayBuffer) {
    try {
      return await this.assert(salts, [credentialId], undefined);
    } catch (error) {
      const notListed =
        error instanceof this.passkeys.PasskeyPrfException && error.code === "noCredential";
      if (!notListed || Platform.OS !== "android") throw error;
      return await this.assert(salts, [credentialId], false);
    }
  }

  private async assert(
    salts: string[],
    allowCredentials: ArrayBuffer[],
    preferImmediatelyAvailableCredentials: boolean | undefined
  ): Promise<DeriveSeedsOutput> {
    const { seeds, credentialId } = await this.provider.deriveSeeds({
      salts,
      allowCredentials: allowCredentials.map((id) => new Uint8Array(id)),
      preferImmediatelyAvailableCredentials: preferImmediatelyAvailableCredentials ?? null
    });
    return {
      seeds: seeds.map(toArrayBuffer),
      credentialId: credentialId ? toArrayBuffer(credentialId) : undefined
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
