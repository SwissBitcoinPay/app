import AuthenticationServices
import ExpoModulesCore
import Foundation
import Security
import UIKit

struct AppleCreateRequest: Record {
  @Field var rpId: String = ""
  @Field var userName: String = ""
  @Field var excludeCredentials: [String] = []
  @Field var salts: [String] = []
}

struct AppleSignInRequest: Record {
  @Field var rpId: String = ""
  @Field var allowCredentials: [String] = []
  @Field var salts: [String] = []
  @Field var securityKeyOnly: Bool = false
}

/**
 * Passkeys with their PRF in one system sheet that offers the device's passkeys and a FIDO2
 * security key (USB, NFC, Lightning), from iOS 26.4 on: the security key's PRF (src/lib/security-
 * key/apple.ts). iOS asks the key's PIN or fingerprint itself. Same RP, discoverable credential,
 * user verification required and same salts (UTF-8 bytes) as the Breez SDK's ceremony, so a
 * passkey gives the same seeds whichever made it. Credential IDs and seeds are base64url; seeds are
 * never logged. A security key's seeds are only given with the UV flag set in its authenticator
 * data: hmac-secret keeps another secret without user verification.
 */
public class AppleSecurityKeyModule: Module {
  private var ceremony: AppleCeremony?

  public func definition() -> ModuleDefinition {
    Name("AppleSecurityKey")

    // Whether the system gives a security key's PRF (iOS 26.4 and later).
    Function("available") { () -> Bool in
      AppleSecurityKeyModule.securityKeysAvailable()
    }

    AsyncFunction("create") { (request: AppleCreateRequest, promise: Promise) in
      self.create(request, promise)
    }.runOnQueue(.main)

    AsyncFunction("signIn") { (request: AppleSignInRequest, promise: Promise) in
      self.signIn(request, promise)
    }.runOnQueue(.main)
  }

  static func securityKeysAvailable() -> Bool {
    guard #available(iOS 26.4, *) else { return false }
    let provider = ASAuthorizationSecurityKeyPublicKeyCredentialProvider(
      relyingPartyIdentifier: "sattle.invalid")
    let assertion = provider.createCredentialAssertionRequest(challenge: Data(count: 32))
    let registration = provider.createCredentialRegistrationRequest(
      challenge: Data(count: 32), displayName: "", name: "", userID: Data(count: 16))
    return SecurityKeyPRF.hasPRF(assertion) && SecurityKeyPRF.hasPRF(registration)
  }

  private func create(_ request: AppleCreateRequest, _ promise: Promise) {
    guard Self.securityKeysAvailable() else {
      return promise.reject("failed", "No security key PRF on this system")
    }
    guard let salts = Self.salts(request.salts),
      let excluded = Self.decodeAll(request.excludeCredentials),
      let challenge = Self.randomBytes(32), let userID = Self.randomBytes(16)
    else {
      return promise.reject("failed", "Invalid request")
    }
    let platform = ASAuthorizationPlatformPublicKeyCredentialProvider(
      relyingPartyIdentifier: request.rpId
    ).createCredentialRegistrationRequest(challenge: challenge, name: request.userName, userID: userID)
    platform.excludedCredentials = excluded.map {
      ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
    }
    let key = ASAuthorizationSecurityKeyPublicKeyCredentialProvider(
      relyingPartyIdentifier: request.rpId
    ).createCredentialRegistrationRequest(
      challenge: challenge, displayName: request.userName, name: request.userName, userID: userID)
    key.credentialParameters = [ASAuthorizationPublicKeyCredentialParameters(algorithm: .ES256)]
    key.residentKeyPreference = .required
    key.userVerificationPreference = .required
    key.excludedCredentials = excluded.map {
      ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor(
        credentialID: $0, transports: ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor.Transport.allSupported)
    }
    guard SecurityKeyPRF.setRegistrationPRF(on: platform, salt1: salts[0], salt2: salts.count > 1 ? salts[1] : nil),
      SecurityKeyPRF.setRegistrationPRF(on: key, salt1: salts[0], salt2: salts.count > 1 ? salts[1] : nil)
    else {
      return promise.reject("failed", "No PRF on the registration requests")
    }
    perform([platform, key], saltCount: salts.count, promise)
  }

  private func signIn(_ request: AppleSignInRequest, _ promise: Promise) {
    guard Self.securityKeysAvailable() else {
      return promise.reject("failed", "No security key PRF on this system")
    }
    guard let salts = Self.salts(request.salts),
      let allowed = Self.decodeAll(request.allowCredentials),
      let challenge = Self.randomBytes(32)
    else {
      return promise.reject("failed", "Invalid request")
    }
    let salt2 = salts.count > 1 ? salts[1] : nil
    var requests: [ASAuthorizationRequest] = []
    if !request.securityKeyOnly {
      let platform = ASAuthorizationPlatformPublicKeyCredentialProvider(
        relyingPartyIdentifier: request.rpId
      ).createCredentialAssertionRequest(challenge: challenge)
      if !allowed.isEmpty {
        platform.allowedCredentials = allowed.map {
          ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: $0)
        }
      }
      guard SecurityKeyPRF.setAssertionPRF(on: platform, salt1: salts[0], salt2: salt2) else {
        return promise.reject("failed", "No PRF on the assertion request")
      }
      requests.append(platform)
    }
    let key = ASAuthorizationSecurityKeyPublicKeyCredentialProvider(
      relyingPartyIdentifier: request.rpId
    ).createCredentialAssertionRequest(challenge: challenge)
    key.userVerificationPreference = .required
    if !allowed.isEmpty {
      key.allowedCredentials = allowed.map {
        ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor(
          credentialID: $0, transports: ASAuthorizationSecurityKeyPublicKeyCredentialDescriptor.Transport.allSupported)
      }
    }
    guard SecurityKeyPRF.setAssertionPRF(on: key, salt1: salts[0], salt2: salt2) else {
      return promise.reject("failed", "No PRF on the assertion request")
    }
    requests.append(key)
    perform(requests, saltCount: salts.count, promise)
  }

  /// One ceremony at a time: a new one cancels the one still shown (it answers "cancelled").
  private func perform(_ requests: [ASAuthorizationRequest], saltCount: Int, _ promise: Promise) {
    ceremony?.controller.cancel()
    let anchor = appContext?.utilities?.currentViewController()?.view.window ?? ASPresentationAnchor()
    let ceremony = AppleCeremony(
      controller: ASAuthorizationController(authorizationRequests: requests),
      saltCount: saltCount,
      anchor: anchor,
      promise: promise
    )
    ceremony.finished = { [weak self, weak ceremony] in
      if let self, self.ceremony === ceremony { self.ceremony = nil }
    }
    self.ceremony = ceremony
    ceremony.start()
  }

  /// The salts as the SDK sends them to the authenticator: their UTF-8 bytes; one or two.
  static func salts(_ salts: [String]) -> [Data]? {
    guard salts.count == 1 || salts.count == 2 else { return nil }
    return salts.map { Data($0.utf8) }
  }

  static func randomBytes(_ count: Int) -> Data? {
    var bytes = [UInt8](repeating: 0, count: count)
    guard SecRandomCopyBytes(kSecRandomDefault, count, &bytes) == errSecSuccess else { return nil }
    return Data(bytes)
  }

  /// Every ID decoded, or nil: an ID dropped would widen the passkeys allowed to another one's.
  static func decodeAll(_ texts: [String]) -> [Data]? {
    var all: [Data] = []
    for text in texts {
      guard let data = decode(text) else { return nil }
      all.append(data)
    }
    return all
  }

  static func decode(_ text: String) -> Data? {
    guard text.range(of: "^[A-Za-z0-9_-]+$", options: .regularExpression) != nil else { return nil }
    var base64 = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    while base64.count % 4 != 0 { base64 += "=" }
    return Data(base64Encoded: base64)
  }

  static func encode(_ data: Data) -> String {
    data.base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

/// One system sheet: answers its promise once, with the credential chosen or the failure's code.
private final class AppleCeremony: NSObject, ASAuthorizationControllerDelegate,
  ASAuthorizationControllerPresentationContextProviding
{
  /// CTAP2 authenticator data: the flags byte follows the 32-byte RP ID hash; UV is bit 2.
  private static let flagsOffset = 32
  private static let flagUV: UInt8 = 0x04

  let controller: ASAuthorizationController
  private let saltCount: Int
  private let anchor: ASPresentationAnchor
  private let promise: Promise
  private var answered = false
  var finished: (() -> Void)?

  init(controller: ASAuthorizationController, saltCount: Int, anchor: ASPresentationAnchor, promise: Promise) {
    self.controller = controller
    self.saltCount = saltCount
    self.anchor = anchor
    self.promise = promise
  }

  func start() {
    controller.delegate = self
    controller.presentationContextProvider = self
    controller.performRequests()
  }

  func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
    anchor
  }

  func authorizationController(
    controller: ASAuthorizationController,
    didCompleteWithAuthorization authorization: ASAuthorization
  ) {
    let credential = authorization.credential
    switch credential {
    case let registration as ASAuthorizationPlatformPublicKeyCredentialRegistration:
      answer(kind: "platform", credentialId: registration.credentialID, seeds: complete(registration))
    case let assertion as ASAuthorizationPlatformPublicKeyCredentialAssertion:
      answer(kind: "platform", credentialId: assertion.credentialID, seeds: complete(assertion))
    case let registration as ASAuthorizationSecurityKeyPublicKeyCredentialRegistration:
      let verified = registration.rawAttestationObject
        .flatMap(Self.authenticatorData(attestation:))
        .map(Self.userVerified) ?? false
      answer(
        kind: "securityKey", credentialId: registration.credentialID,
        seeds: verified ? complete(registration) : nil)
    case let assertion as ASAuthorizationSecurityKeyPublicKeyCredentialAssertion:
      let verified = assertion.rawAuthenticatorData.map(Self.userVerified) ?? false
      answer(
        kind: "securityKey", credentialId: assertion.credentialID,
        seeds: verified ? complete(assertion) : nil)
    default:
      fail("failed", "Unexpected credential type")
    }
  }

  func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
    let nsError = error as NSError
    guard nsError.domain == ASAuthorizationError.errorDomain else {
      return fail("failed", "Passkey ceremony failed")
    }
    switch ASAuthorizationError.Code(rawValue: nsError.code) {
    case .canceled:
      fail("cancelled", "Cancelled")
    case .matchedExcludedCredential:
      fail("excluded", "Credential already registered")
    case .notHandled:
      fail("noCredential", "No credential")
    default:
      fail("failed", "Passkey ceremony failed")
    }
  }

  /// The PRF outputs, only as a complete set: one per salt.
  private func complete(_ credential: Any) -> [Data]? {
    let outputs = SecurityKeyPRF.outputs(of: credential)
    guard outputs.count >= saltCount, outputs.prefix(saltCount).allSatisfy({ !$0.isEmpty }) else {
      return nil
    }
    return Array(outputs.prefix(saltCount))
  }

  private func answer(kind: String, credentialId: Data, seeds: [Data]?) {
    guard !answered else { return }
    answered = true
    var result: [String: Any] = [
      "kind": kind,
      "credentialId": AppleSecurityKeyModule.encode(credentialId),
    ]
    if let seeds { result["seeds"] = seeds.map(AppleSecurityKeyModule.encode) }
    promise.resolve(result)
    finished?()
  }

  private func fail(_ code: String, _ message: String) {
    guard !answered else { return }
    answered = true
    promise.reject(code, message)
    finished?()
  }

  private static func userVerified(_ authenticatorData: Data) -> Bool {
    guard authenticatorData.count > flagsOffset else { return false }
    let flags = authenticatorData[authenticatorData.startIndex + flagsOffset]
    return flags & flagUV != 0
  }

  /// The authenticator data of a CBOR attestation object: the byte string under "authData".
  static func authenticatorData(attestation: Data) -> Data? {
    let bytes = [UInt8](attestation)
    // CBOR text string of 8 bytes ("authData"), then a byte string.
    let key: [UInt8] = [0x68, 0x61, 0x75, 0x74, 0x68, 0x44, 0x61, 0x74, 0x61]
    guard bytes.count > key.count else { return nil }
    guard let start = (0...(bytes.count - key.count)).first(where: { Array(bytes[$0..<($0 + key.count)]) == key })
    else { return nil }
    var index = start + key.count
    guard index < bytes.count, bytes[index] >> 5 == 2 else { return nil }
    let minor = Int(bytes[index] & 0x1f)
    index += 1
    var length = 0
    switch minor {
    case 0..<24:
      length = minor
    case 24, 25, 26:
      let size = 1 << (minor - 24)
      guard index + size <= bytes.count else { return nil }
      for byte in bytes[index..<(index + size)] { length = (length << 8) | Int(byte) }
      index += size
    default:
      return nil
    }
    guard index + length <= bytes.count else { return nil }
    return Data(bytes[index..<(index + length)])
  }
}
