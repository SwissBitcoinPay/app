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

private final class InvalidHexException: Exception {
  override var reason: String {
    "A user handle, credential id or challenge is not lowercase hex of the expected length"
  }
}

private final class PasskeyCancelledException: Exception {
  override var code: String { "ERR_PASSKEY_CANCELLED" }
  override var reason: String { "The passkey prompt was dismissed" }
}

private final class PasskeyFailedException: Exception {
  override var code: String { "ERR_PASSKEY_FAILED" }
  override var reason: String { "The passkey prompt failed" }
}
