package me.sattle.securitykey

import android.util.Base64
import com.yubico.yubikit.core.application.CommandState
import com.yubico.yubikit.core.fido.CtapException
import com.yubico.yubikit.fido.client.AuthInvalidClientError
import com.yubico.yubikit.fido.client.ClientError
import com.yubico.yubikit.fido.client.Ctap2Client
import com.yubico.yubikit.fido.client.MultipleAssertionsAvailable
import com.yubico.yubikit.fido.client.PinRequiredClientError
import com.yubico.yubikit.fido.client.clientdata.ClientDataProvider
import com.yubico.yubikit.fido.ctap.ClientPin
import com.yubico.yubikit.fido.ctap.CredentialManagement
import com.yubico.yubikit.fido.ctap.Ctap2Session
import com.yubico.yubikit.fido.ctap.PinUvAuthProtocolV1
import com.yubico.yubikit.fido.ctap.PinUvAuthProtocolV2
import com.yubico.yubikit.fido.webauthn.AuthenticatorAssertionResponse
import com.yubico.yubikit.fido.webauthn.AuthenticatorAttestationResponse
import com.yubico.yubikit.fido.webauthn.AuthenticatorSelectionCriteria
import com.yubico.yubikit.fido.webauthn.Extensions
import com.yubico.yubikit.fido.webauthn.PublicKeyCredential
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialCreationOptions
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialDescriptor
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialParameters
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialRequestOptions
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialRpEntity
import com.yubico.yubikit.fido.webauthn.PublicKeyCredentialUserEntity
import com.yubico.yubikit.fido.webauthn.SerializationType
import java.io.IOException
import java.security.SecureRandom
import java.util.Locale

/**
 * The ceremonies of a passkey on a security key, over CTAP2, as the system's prompt makes them
 * (the SDK's CredentialManagerPrfCore, Breez SDK 0.29.0): same RP, a discoverable credential, user
 * verification required, PRF evaluated for the same salts (UTF-8 bytes, base64url). yubikit
 * computes the PRF salts as WebAuthn does (SHA-256 of "WebAuthn PRF", 0x00, the input), so a
 * passkey gives the same seeds whichever made the ceremony.
 *
 * A seed is only taken from a ceremony whose authenticator data has the UV flag: hmac-secret keeps
 * another secret without user verification, which would open another wallet.
 */
internal object SecurityKeyCeremonies {
  private val random = SecureRandom()
  private const val PUBLIC_KEY = "public-key"
  private const val REQUIRED = "required"
  /** CTAP2 authenticator data: the flags byte follows the 32-byte RP ID hash; UV is bit 2. */
  private const val FLAGS_OFFSET = 32
  private const val FLAG_UV = 0x04

  class KeyError(val code: String, message: String) : Exception(message)

  /**
   * What a sign-in found: one passkey, or several of the app's to choose from. `pick` gives the
   * chosen one's ID and seeds (null for an index out of range), once only: yubikit's
   * MultipleAssertionsAvailable selects a single assertion.
   */
  sealed class Assertion {
    class One(val result: Map<String, Any?>) : Assertion()
    class Several(val names: List<String>, val pick: (Int) -> Map<String, Any?>?) : Assertion()
  }

  /**
   * Creates a passkey and derives its seeds. Once the passkey exists, every failure resolves with
   * its ID and no seeds: it must never be created again (`createdNotDerived` in the app). Then
   * deletes `replaced` from the key, best effort: the passkey of the same account just made by
   * the system's prompt, which cannot give its PRF (microG). `state` cancels it on the key: what
   * is left after the creation is then skipped, and the passkey still answered.
   */
  fun makeCredential(
    session: Ctap2Session,
    rpId: String,
    rpName: String,
    userName: String,
    excludeCredentials: List<String>,
    salts: List<String>,
    pin: CharArray?,
    replaced: String?,
    state: CommandState
  ): Map<String, Any?> {
    val client = Ctap2Client(session)
    val userId = randomBytes(16)
    val options =
      PublicKeyCredentialCreationOptions(
        PublicKeyCredentialRpEntity(rpName, rpId),
        PublicKeyCredentialUserEntity(userName, userId, userName),
        randomBytes(32),
        listOf(
          PublicKeyCredentialParameters(PUBLIC_KEY, -7),
          PublicKeyCredentialParameters(PUBLIC_KEY, -257)
        ),
        null,
        excludeCredentials.map { PublicKeyCredentialDescriptor(PUBLIC_KEY, decode(it)) },
        AuthenticatorSelectionCriteria(null, REQUIRED, REQUIRED),
        "none",
        prfExtensions(salts)
      )
    val credential =
      client.makeCredential(ClientDataProvider.fromHash(randomBytes(32)), options, rpId, pin, null, state)
    val credentialId = encode(credential.rawId)
    val created = mapOf("credentialId" to credentialId, "userId" to encode(userId))
    val seeds =
      try {
        val attestation = credential.response as AuthenticatorAttestationResponse
        val inline = if (attestation.authenticatorData.isUv) prfResults(credential, salts.size) else null
        inline ?: assertOne(client, rpId, listOf(credentialId), salts, pin, state)["seeds"]
      } catch (_: Exception) {
        null
      } catch (_: MultipleAssertionsAvailable) {
        null
      }
    if (seeds != null && replaced != null && replaced != credentialId) {
      deleteIfPresent(session, rpId, replaced, pin, state)
    }
    return created + ("seeds" to seeds)
  }

  /** Signs in with a passkey of `allowCredentials`, or any of the RP's on the key when empty. */
  fun getAssertion(
    session: Ctap2Session,
    rpId: String,
    allowCredentials: List<String>,
    salts: List<String>,
    pin: CharArray?,
    state: CommandState
  ): Assertion {
    val client = Ctap2Client(session)
    return try {
      Assertion.One(assertOne(client, rpId, allowCredentials, salts, pin, state))
    } catch (several: MultipleAssertionsAvailable) {
      val count = several.assertionCount
      // The users' names, if the key gives them (the panel names a passkey without one).
      val names =
        try {
          several.users.map { it.name.orEmpty() }
        } catch (_: ClientError) {
          List(count) { "" }
        } catch (_: RuntimeException) {
          // yubikit reads every user at once, and throws on one the key stored without a name or
          // a display name (NullPointerException): none is named then.
          List(count) { "" }
        }
      Assertion.Several(names) { index ->
        if (index !in 0 until count) {
          null
        } else {
          derived(several.select(index), salts.size)
            ?: throw KeyError("prfUnsupported", "The passkey chosen gave no PRF output")
        }
      }
    }
  }

  private fun assertOne(
    client: Ctap2Client,
    rpId: String,
    allowCredentials: List<String>,
    salts: List<String>,
    pin: CharArray?,
    state: CommandState
  ): Map<String, Any?> {
    val options =
      PublicKeyCredentialRequestOptions(
        randomBytes(32),
        null,
        rpId,
        allowCredentials.map { PublicKeyCredentialDescriptor(PUBLIC_KEY, decode(it)) },
        REQUIRED,
        prfExtensions(salts)
      )
    val credential =
      client.getAssertion(ClientDataProvider.fromHash(randomBytes(32)), options, rpId, pin, state)
    return derived(credential, salts.size)
      ?: throw KeyError("prfUnsupported", "The security key gave no PRF output")
  }

  /** The credential's ID and seeds, when verified (UV) and its PRF complete; null otherwise. */
  private fun derived(credential: PublicKeyCredential, count: Int): Map<String, Any?>? {
    val response = credential.response as? AuthenticatorAssertionResponse ?: return null
    val authenticatorData = response.authenticatorData
    if (authenticatorData.size <= FLAGS_OFFSET) return null
    if (authenticatorData[FLAGS_OFFSET].toInt() and FLAG_UV == 0) return null
    val seeds = prfResults(credential, count) ?: return null
    return mapOf("credentialId" to encode(credential.rawId), "seeds" to seeds)
  }

  /** `prf.eval` of the salts, as the SDK sends it: their UTF-8 bytes, base64url. */
  private fun prfExtensions(salts: List<String>): Extensions? {
    val eval = mutableMapOf<String, Any>()
    salts.getOrNull(0)?.let { eval["first"] = encode(it.toByteArray(Charsets.UTF_8)) }
    salts.getOrNull(1)?.let { eval["second"] = encode(it.toByteArray(Charsets.UTF_8)) }
    return Extensions.fromMap(mapOf("prf" to mapOf("eval" to eval)))
  }

  /** The PRF outputs (base64url), only as a complete set: one per salt. */
  private fun prfResults(credential: PublicKeyCredential, count: Int): List<String>? {
    val outputs = credential.clientExtensionResults?.toMap(SerializationType.JSON) ?: return null
    val results = ((outputs["prf"] as? Map<*, *>)?.get("results") as? Map<*, *>) ?: return null
    val seeds = listOf("first", "second").take(count).map { results[it] as? String }
    if (seeds.size != count || seeds.any { it.isNullOrEmpty() }) return null
    return seeds.filterNotNull()
  }

  /**
   * Deletes `credentialId` from the key if it is there: a silent look first (no presence, no
   * verification), then the deletion with the PIN given, or the key's own verification (its
   * fingerprint). Any failure leaves it: only a slot of the key is lost.
   */
  private fun deleteIfPresent(
    session: Ctap2Session,
    rpId: String,
    credentialId: String,
    pin: CharArray?,
    state: CommandState
  ) {
    try {
      val info = session.cachedInfo
      if (!CredentialManagement.isSupported(info)) return
      val descriptor = PublicKeyCredentialDescriptor(PUBLIC_KEY, decode(credentialId))
      try {
        session.getAssertions(
          rpId,
          randomBytes(32),
          listOf(descriptor.toMap(SerializationType.CBOR)),
          null,
          mapOf("up" to false),
          null,
          null,
          state
        )
      } catch (error: CtapException) {
        if (error.ctapError == CtapException.ERR_NO_CREDENTIALS) return
        throw error
      }
      val protocol =
        if (info.pinUvAuthProtocols.contains(2)) PinUvAuthProtocolV2() else PinUvAuthProtocolV1()
      val clientPin = ClientPin(session, protocol)
      val token =
        when {
          pin != null -> clientPin.getPinToken(pin, ClientPin.PIN_PERMISSION_CM, null)
          info.options["uv"] == true && ClientPin.isTokenSupported(info) ->
            clientPin.getUvToken(ClientPin.PIN_PERMISSION_CM, null, state)
          else -> return
        }
      CredentialManagement(session, protocol, token)
        .deleteCredential(descriptor.toMap(SerializationType.CBOR))
    } catch (_: Exception) {
      // Best effort, see above.
    }
  }

  /** The app's code for a failure of yubikit: what the user can do about it differs. */
  fun codeOf(error: Throwable): String =
    when (error) {
      is KeyError -> error.code
      is PinRequiredClientError -> "pinRequired"
      is AuthInvalidClientError ->
        if (error.authType == AuthInvalidClientError.AuthType.PIN) "pinInvalid" else "uvInvalid"
      is ClientError -> clientErrorCode(error)
      is CtapException -> ctapCode(error)
      is IOException -> "connectionLost"
      else -> "failed"
    }

  /** Retries left, for a wrong PIN or fingerprint; null otherwise. */
  fun retriesOf(error: Throwable): Int? = (error as? AuthInvalidClientError)?.retries

  /**
   * What failed, for support: the key's CTAP status (`ctap-27`), else yubikit's client error
   * (`client-OTHER_ERROR`), else the class of the exception (`io-TagLostException`,
   * `java-NullPointerException`). Letters, digits, `_` and `-` only, 40 characters at most: never
   * an exception's message nor a value of the ceremony.
   */
  fun causeOf(error: Throwable): String {
    val ctap = error as? CtapException ?: error.cause as? CtapException
    val cause =
      when {
        ctap != null -> "ctap-%02X".format(Locale.ROOT, ctap.ctapError.toInt() and 0xFF)
        error is ClientError -> "client-" + error.errorCode.name
        error is IOException -> "io-" + error.javaClass.simpleName
        else -> "java-" + error.javaClass.simpleName
      }
    return cause.filter { it.isLetterOrDigit() || it == '_' || it == '-' }.take(40)
  }

  private fun clientErrorCode(error: ClientError): String {
    val ctap = error.cause as? CtapException
    return when (error.errorCode) {
      ClientError.Code.DEVICE_INELIGIBLE ->
        if (ctap?.ctapError == CtapException.ERR_CREDENTIAL_EXCLUDED) "excluded" else "noCredential"
      // yubikit tells a ceremony cancelled on the key (CTAPHID_CANCEL) as a timeout.
      ClientError.Code.TIMEOUT ->
        if (ctap?.ctapError == CtapException.ERR_KEEPALIVE_CANCEL) "cancelled" else "timedOut"
      ClientError.Code.CONFIGURATION_UNSUPPORTED ->
        if (ctap == null) "noUserVerification" else ctapCode(ctap)
      else -> if (ctap != null) ctapCode(ctap) else "failed"
    }
  }

  private fun ctapCode(error: CtapException): String =
    when (error.ctapError) {
      CtapException.ERR_PIN_BLOCKED, CtapException.ERR_PIN_AUTH_BLOCKED -> "pinBlocked"
      CtapException.ERR_UV_BLOCKED, CtapException.ERR_PUAT_REQUIRED -> "pinRequired"
      CtapException.ERR_PIN_NOT_SET -> "noUserVerification"
      CtapException.ERR_KEY_STORE_FULL -> "keyFull"
      CtapException.ERR_NO_CREDENTIALS -> "noCredential"
      CtapException.ERR_CREDENTIAL_EXCLUDED -> "excluded"
      CtapException.ERR_KEEPALIVE_CANCEL -> "cancelled"
      CtapException.ERR_ACTION_TIMEOUT, CtapException.ERR_USER_ACTION_TIMEOUT -> "timedOut"
      else -> "failed"
    }

  private fun randomBytes(size: Int): ByteArray = ByteArray(size).also(random::nextBytes)

  private const val BASE64URL = Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING

  fun encode(bytes: ByteArray): String = Base64.encodeToString(bytes, BASE64URL)

  fun decode(value: String): ByteArray = Base64.decode(value, BASE64URL)
}
