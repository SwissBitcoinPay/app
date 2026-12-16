import AuthenticationServices
import ExpoModulesCore
import Foundation
import UIKit

public class PasskeySignalModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PasskeySignal")

    // Whether the OS has the Signal API: iOS 26 and later.
    Function("isSupported") { () -> Bool in
      if #available(iOS 26.0, *) { return true }
      return false
    }

    // Reports `name` as the new name of the passkey of `userHandle` (lowercase hex) for the RP
    // `rpId` to every password manager enabled on the device (WebAuthn's signalCurrentUserDetails):
    // ASCredentialDataManager from iOS 26.2, ASCredentialUpdater (deprecated by it) on 26.0 and
    // 26.1. True once the system took the report: it only tells that the parameters were well
    // formed, never whether a password manager renamed a passkey. False before iOS 26, which has
    // no such API.
    AsyncFunction("signalCurrentUserDetails") {
      (rpId: String, userHandle: String, name: String) async throws -> Bool in
      guard let handle = Self.bytes(hex: userHandle, maxBytes: 64) else {
        throw InvalidHexException()
      }
      if #available(iOS 26.2, *) {
        try await ASCredentialDataManager().reportPublicKeyCredentialUpdate(
          relyingPartyIdentifier: rpId, userHandle: handle, newName: name)
        return true
      }
      if #available(iOS 26.0, *) {
        try await ASCredentialUpdater().reportPublicKeyCredentialUpdate(
          relyingPartyIdentifier: rpId, userHandle: handle, newName: name)
        return true
      }
      return false
    }

    // Reports the passkey `credentialId` (lowercase hex) of the RP `rpId` as unknown to every
    // password manager enabled on the device (WebAuthn's signalUnknownCredential): a passkey the
    // app made but can never use, which a password manager may then remove. ASCredentialDataManager
    // from iOS 26.2, ASCredentialUpdater on 26.0 and 26.1, as signalCurrentUserDetails; same
    // answers.
    AsyncFunction("signalUnknownCredential") {
      (rpId: String, credentialId: String) async throws -> Bool in
      guard let id = Self.bytes(hex: credentialId, maxBytes: 1023) else {
        throw InvalidHexException()
      }
      if #available(iOS 26.2, *) {
        try await ASCredentialDataManager().reportUnknownPublicKeyCredential(
          relyingPartyIdentifier: rpId, credentialID: id)
        return true
      }
      if #available(iOS 26.0, *) {
        try await ASCredentialUpdater().reportUnknownPublicKeyCredential(
          relyingPartyIdentifier: rpId, credentialID: id)
        return true
      }
      return false
    }

    // Creates a passkey of the RP `rpId` named `userName` through the system's prompt, its user
    // handle `userHandle`, asking its password manager to evaluate PRF for `salts` (1 or 2, each
    // the bytes of a salt) in the same ceremony. Bytes in lowercase hex, `challenge` and each of
    // `excludeCredentials` too. Returns the passkey's id, whether its password manager recognized
    // PRF (`prfSupported`: the registration's `prf.isSupported`, which the Breez SDK's own creation
    // does not hand over) and the outputs it evaluated (`prfFirst`, `prfSecond`; absent when it
    // gave none). A dismissed prompt rejects with ERR_PASSKEY_CANCELLED, a passkey of
    // `excludeCredentials` already there with ERR_PASSKEY_EXISTS, any other failure with
    // ERR_PASSKEY_FAILED.
    AsyncFunction("createPasskey") {
      (
        rpId: String, userName: String, userHandle: String, challenge: String,
        excludeCredentials: [String], salts: [String]
      ) async throws -> [String: Any] in
      guard let handle = Self.bytes(hex: userHandle, maxBytes: 64),
        let nonce = Self.bytes(hex: challenge, maxBytes: 64)
      else { throw InvalidHexException() }
      // WebAuthn's PRF extension evaluates two salts at most.
      guard (1...2).contains(salts.count) else { throw InvalidSaltsException() }
      var excluded: [Data] = []
      for credentialId in excludeCredentials {
        guard let id = Self.bytes(hex: credentialId, maxBytes: 1023) else {
          throw InvalidHexException()
        }
        excluded.append(id)
      }
      var inputs: [Data] = []
      for salt in salts {
        guard let input = Self.bytes(hex: salt, maxBytes: 1024) else { throw InvalidHexException() }
        inputs.append(input)
      }
      let registration = try await Self.register(
        rpId: rpId, userName: userName, userHandle: handle, challenge: nonce,
        excludeCredentials: excluded, salts: inputs)
      var result: [String: Any] = [
        "credentialId": Self.hex(registration.credentialID),
        "prfSupported": SattlePasskeyPRF.isSupported(by: registration),
      ]
      if let first = SattlePasskeyPRF.firstOutput(of: registration) {
        result["prfFirst"] = Self.hex(first)
      }
      if let second = SattlePasskeyPRF.secondOutput(of: registration) {
        result["prfSecond"] = Self.hex(second)
      }
      return result
    }

    // Asks for the passkey `credentialId` of the RP `rpId` (both lowercase hex, `challenge` too),
    // once, without PRF: the system's prompt, pinned to that passkey only. Returns the id of the
    // passkey that answered and its user handle (lowercase hex; absent when the platform gave
    // none). The assertion's signature is not checked: the handle only names the passkey in a
    // signal. A dismissed prompt rejects with ERR_PASSKEY_CANCELLED.
    AsyncFunction("readUserHandle") {
      (rpId: String, credentialId: String, challenge: String) async throws -> [String: String] in
      guard let id = Self.bytes(hex: credentialId, maxBytes: 1023),
        let nonce = Self.bytes(hex: challenge, maxBytes: 64)
      else { throw InvalidHexException() }
      let (answered, handle) = try await Self.askPasskey(
        rpId: rpId, credentialId: id, challenge: nonce)
      var result = ["credentialId": Self.hex(answered)]
      if let handle, !handle.isEmpty { result["userHandle"] = Self.hex(handle) }
      return result
    }
  }

  /**
   * One assertion of the passkey `credentialId`, without extensions: the id of the passkey that
   * answered and its user handle.
   */
  @MainActor
  private static func askPasskey(
    rpId: String, credentialId: Data, challenge: Data
  ) async throws -> (Data, Data?) {
    let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
      relyingPartyIdentifier: rpId)
    let request = provider.createCredentialAssertionRequest(challenge: challenge)
    request.allowedCredentials = [
      ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: credentialId)
    ]
    request.userVerificationPreference = .preferred
    let delegate = AssertionDelegate(anchor: presentationAnchor())
    let controller = ASAuthorizationController(authorizationRequests: [request])
    controller.delegate = delegate
    controller.presentationContextProvider = delegate
    let assertion: ASAuthorizationPlatformPublicKeyCredentialAssertion =
      try await withCheckedThrowingContinuation { continuation in
        delegate.continuation = continuation
        delegate.startedAt = Date()
        // The passkey of this device only: no QR code of another device's.
        controller.performRequests(options: .preferImmediatelyAvailableCredentials)
      }
    // The controller holds its delegate weakly: both kept until the prompt answered.
    withExtendedLifetime((controller, delegate)) {}
    return (assertion.credentialID, assertion.userID)
  }

  /**
   * One registration of a passkey through the system's prompt, PRF asked for `salts` (the PRF
   * types have no Swift initializer: SattlePasskeyPRF sets them).
   */
  @MainActor
  private static func register(
    rpId: String, userName: String, userHandle: Data, challenge: Data,
    excludeCredentials: [Data], salts: [Data]
  ) async throws -> ASAuthorizationPlatformPublicKeyCredentialRegistration {
    let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(
      relyingPartyIdentifier: rpId)
    let request = provider.createCredentialRegistrationRequest(
      challenge: challenge, name: userName, userID: userHandle)
    if !excludeCredentials.isEmpty {
      request.excludedCredentials = excludeCredentials.map {
        ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
      }
    }
    SattlePasskeyPRF.requestPRF(
      on: request, salt1: salts[0], salt2: salts.count > 1 ? salts[1] : nil)
    let delegate = RegistrationDelegate(anchor: presentationAnchor())
    let controller = ASAuthorizationController(authorizationRequests: [request])
    controller.delegate = delegate
    controller.presentationContextProvider = delegate
    let registration: ASAuthorizationPlatformPublicKeyCredentialRegistration =
      try await withCheckedThrowingContinuation { continuation in
        delegate.continuation = continuation
        delegate.startedAt = Date()
        controller.performRequests()
      }
    // The controller holds its delegate weakly: both kept until the prompt answered.
    withExtendedLifetime((controller, delegate)) {}
    return registration
  }

  /** The key window of the active scene, as the Breez SDK's own passkey prompts use. */
  @MainActor
  private static func presentationAnchor() -> ASPresentationAnchor {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    if let scene = scenes.first(where: { $0.activationState == .foregroundActive }),
      let window = scene.windows.first(where: { $0.isKeyWindow })
    {
      return window
    }
    return scenes.flatMap { $0.windows }.first ?? ASPresentationAnchor()
  }

  /** The bytes of `hex` (pairs of lowercase hex digits, 1 to `maxBytes` bytes), nil otherwise. */
  private static func bytes(hex: String, maxBytes: Int) -> Data? {
    let digits = Array(hex.utf8)
    guard !digits.isEmpty, digits.count % 2 == 0, digits.count <= maxBytes * 2 else { return nil }
    var data = Data(capacity: digits.count / 2)
    var index = 0
    while index < digits.count {
      guard let high = nibble(digits[index]), let low = nibble(digits[index + 1]) else {
        return nil
      }
      data.append(high << 4 | low)
      index += 2
    }
    return data
  }

  private static func nibble(_ digit: UInt8) -> UInt8? {
    switch digit {
    case UInt8(ascii: "0")...UInt8(ascii: "9"): return digit - UInt8(ascii: "0")
    case UInt8(ascii: "a")...UInt8(ascii: "f"): return digit - UInt8(ascii: "a") + 10
    default: return nil
    }
  }

  private static func hex(_ data: Data) -> String {
    data.map { String(format: "%02x", $0) }.joined()
  }
}

/** Settles the prompt's continuation once, with the assertion or its failure. */
private final class AssertionDelegate: NSObject, ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  let anchor: ASPresentationAnchor
  var continuation: CheckedContinuation<ASAuthorizationPlatformPublicKeyCredentialAssertion, Error>?
  /** When the prompt was asked: tells a passkey missing from the device from a dismissed prompt. */
  var startedAt: Date?

  /**
   * A `.canceled` sooner than this after the request is the passkey missing from the device,
   * failed before any prompt showed (the Breez SDK's threshold, `classifyCanceled`).
   */
  private static let notFoundWithinSeconds: TimeInterval = 0.3

  init(anchor: ASPresentationAnchor) {
    self.anchor = anchor
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    anchor
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    let pending = continuation
    continuation = nil
    if let assertion = authorization.credential
      as? ASAuthorizationPlatformPublicKeyCredentialAssertion
    {
      pending?.resume(returning: assertion)
    } else {
      pending?.resume(throwing: PasskeyFailedException())
    }
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithError error: Error
  ) {
    let pending = continuation
    continuation = nil
    let failure = error as NSError
    // The passkey missing from the device ends as `.canceled` too, at once: told apart from a
    // dismissed prompt by its timing only.
    let elapsed = startedAt.map { Date().timeIntervalSince($0) } ?? .infinity
    if failure.domain == ASAuthorizationError.errorDomain,
      failure.code == ASAuthorizationError.Code.canceled.rawValue,
      elapsed >= Self.notFoundWithinSeconds
    {
      pending?.resume(throwing: PasskeyCancelledException())
    } else {
      pending?.resume(throwing: PasskeyFailedException())
    }
  }
}

/** Settles the registration's continuation once, with the passkey created or its failure. */
private final class RegistrationDelegate: NSObject, ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  let anchor: ASPresentationAnchor
  var continuation:
    CheckedContinuation<ASAuthorizationPlatformPublicKeyCredentialRegistration, Error>?
  /** When the prompt was asked: tells a request refused before any prompt from a dismissed one. */
  var startedAt: Date?

  /**
   * A `.canceled` sooner than this after the request was refused before any prompt showed (the
   * Breez SDK's threshold, `classifyCanceled`): no prompt for the user to have dismissed.
   */
  private static let refusedWithinSeconds: TimeInterval = 0.3

  init(anchor: ASPresentationAnchor) {
    self.anchor = anchor
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    anchor
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    let pending = continuation
    continuation = nil
    if let registration = authorization.credential
      as? ASAuthorizationPlatformPublicKeyCredentialRegistration
    {
      pending?.resume(returning: registration)
    } else {
      pending?.resume(throwing: PasskeyFailedException())
    }
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithError error: Error
  ) {
    let pending = continuation
    continuation = nil
    let failure = error as NSError
    let elapsed = startedAt.map { Date().timeIntervalSince($0) } ?? .infinity
    guard failure.domain == ASAuthorizationError.errorDomain else {
      pending?.resume(throwing: PasskeyFailedException())
      return
    }
    if failure.code == ASAuthorizationError.Code.canceled.rawValue,
      elapsed >= Self.refusedWithinSeconds
    {
      pending?.resume(throwing: PasskeyCancelledException())
    } else if failure.code == ASAuthorizationError.Code.matchedExcludedCredential.rawValue {
      pending?.resume(throwing: PasskeyExistsException())
    } else {
      pending?.resume(throwing: PasskeyFailedException())
    }
  }
}

private final class InvalidHexException: Exception {
  override var reason: String {
    "A user handle, credential id or challenge is not lowercase hex of the expected length"
  }
}

private final class InvalidSaltsException: Exception {
  override var reason: String { "A passkey's creation evaluates one or two PRF salts" }
}

private final class PasskeyCancelledException: Exception {
  override var code: String { "ERR_PASSKEY_CANCELLED" }
  override var reason: String { "The passkey prompt was dismissed" }
}

private final class PasskeyExistsException: Exception {
  override var code: String { "ERR_PASSKEY_EXISTS" }
  override var reason: String { "A passkey of the request's excluded ones is already there" }
}

private final class PasskeyFailedException: Exception {
  override var code: String { "ERR_PASSKEY_FAILED" }
  override var reason: String { "The passkey prompt failed" }
}
