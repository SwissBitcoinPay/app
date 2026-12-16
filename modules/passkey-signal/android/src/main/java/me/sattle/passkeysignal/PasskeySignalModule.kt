package me.sattle.passkeysignal

import android.os.CancellationSignal
import android.util.Base64
import androidx.credentials.CreateCredentialResponse
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.CredentialManagerCallback
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.SignalCredentialStateRequest
import androidx.credentials.SignalCredentialStateResponse
import androidx.credentials.SignalCurrentUserDetailsRequest
import androidx.credentials.SignalUnknownCredentialRequest
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.CreateCredentialNoCreateOptionException
import androidx.credentials.exceptions.CreateCredentialProviderConfigurationException
import androidx.credentials.exceptions.CreateCredentialUnsupportedException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.domerrors.InvalidStateError
import androidx.credentials.exceptions.publickeycredential.CreatePublicKeyCredentialDomException
import androidx.credentials.exceptions.publickeycredential.SignalCredentialStateException
import androidx.credentials.exceptions.publickeycredential.SignalCredentialStateProviderConfigurationException
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.Executor
import org.json.JSONArray
import org.json.JSONObject

class PasskeySignalModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PasskeySignal")

    // Whether the OS has the Signal API: androidx.credentials carries it on every version, through
    // the framework's Credential Manager or Play services' (a device without a provider for it
    // answers each signal with false).
    Function("isSupported") { true }

    // Reports `name` as the new name of the passkey of `userHandle` (lowercase hex) for the RP
    // `rpId` to every credential provider of the device (WebAuthn's signalCurrentUserDetails,
    // androidx.credentials' SignalCurrentUserDetailsRequest): through the framework's Credential
    // Manager or Play services', whichever androidx.credentials picks. True once a provider took
    // the request: it only tells that the request was well formed and passed on, never whether a
    // password manager renamed a passkey. False when the device has no provider for it.
    AsyncFunction("signalCurrentUserDetails") {
      rpId: String, userHandle: String, name: String, promise: Promise ->
      val handle = bytesOf(userHandle, 64) ?: throw InvalidHexException()
      // The JSON of WebAuthn's CurrentUserDetailsOptions: the user handle in base64url.
      val request = SignalCurrentUserDetailsRequest(
        JSONObject()
          .put("rpId", rpId)
          .put("userId", base64Url(handle))
          .put("name", name)
          .put("displayName", name)
          .toString()
      )
      signal(request, promise)
    }

    // Reports the passkey `credentialId` (lowercase hex) of the RP `rpId` as unknown to every
    // credential provider of the device (WebAuthn's signalUnknownCredential, androidx.credentials'
    // SignalUnknownCredentialRequest): a passkey the app made but can never use, which a password
    // manager may then remove. Same answers as signalCurrentUserDetails.
    AsyncFunction("signalUnknownCredential") { rpId: String, credentialId: String, promise: Promise ->
      val id = bytesOf(credentialId, 1023) ?: throw InvalidHexException()
      // The JSON of WebAuthn's UnknownCredentialOptions: the credential id in base64url.
      val request = SignalUnknownCredentialRequest(
        JSONObject().put("rpId", rpId).put("credentialId", base64Url(id)).toString()
      )
      signal(request, promise)
    }

    // Creates a passkey through the system's prompt from `requestJson`, WebAuthn's
    // PublicKeyCredentialCreationOptions as JSON (written by src/lib/breez/passkey-create.ts), and
    // returns the registration's JSON as the provider gave it: the app reads the passkey's id and
    // its PRF answer there (`clientExtensionResults.prf`), which the Breez SDK's own creation does
    // not hand over. A dismissed prompt rejects with ERR_PASSKEY_CANCELLED, a passkey of the
    // request's `excludeCredentials` already there with ERR_PASSKEY_EXISTS, no credential provider
    // able to save it with ERR_PASSKEY_NO_PROVIDER, any other failure with ERR_PASSKEY_FAILED. On
    // the main thread, as the Breez SDK's own prompts.
    AsyncFunction("createPasskeyFromJson") { requestJson: String, promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      CredentialManager.create(activity).createCredentialAsync(
        activity,
        CreatePublicKeyCredentialRequest(requestJson),
        CancellationSignal(),
        Executor { it.run() },
        object : CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException> {
          override fun onResult(result: CreateCredentialResponse) {
            val registration = result as? CreatePublicKeyCredentialResponse
            if (registration == null) promise.reject(PasskeyFailedException(null))
            else promise.resolve(registration.registrationResponseJson)
          }

          override fun onError(e: CreateCredentialException) {
            when {
              e is CreateCredentialCancellationException ->
                promise.reject(PasskeyCancelledException())
              // WebAuthn's InvalidStateError: a passkey of `excludeCredentials` is already there.
              e is CreatePublicKeyCredentialDomException && e.domError is InvalidStateError ->
                promise.reject(PasskeyExistsException(e))
              // No provider of the device offered to save the passkey: none enabled, or none that
              // answered (the framework's TYPE_NO_CREATE_OPTIONS, Android 14+); no provider at all
              // (Android 13 or less without Play services); Credential Manager off on the device.
              e is CreateCredentialNoCreateOptionException ||
                e is CreateCredentialProviderConfigurationException ||
                e is CreateCredentialUnsupportedException ->
                promise.reject(PasskeyNoProviderException(e))
              else -> promise.reject(PasskeyFailedException(e))
            }
          }
        }
      )
    }.runOnQueue(Queues.MAIN)

    // Asks for the passkey `credentialId` of the RP `rpId` (both lowercase hex, `challenge` too),
    // once, without PRF: the system's prompt, pinned to that passkey only and to this device's
    // passkeys (no other device's QR code). Returns the id of the passkey that answered and its
    // user handle (lowercase hex; absent when the platform gave none). The assertion's signature
    // is not checked: the handle only names the passkey in a signal. A dismissed prompt rejects
    // with ERR_PASSKEY_CANCELLED. On the main thread, as the Breez SDK's own prompts.
    AsyncFunction("readUserHandle") {
      rpId: String, credentialId: String, challenge: String, promise: Promise ->
      val id = bytesOf(credentialId, 1023) ?: throw InvalidHexException()
      val nonce = bytesOf(challenge, 64) ?: throw InvalidHexException()
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val requestJson = JSONObject()
        .put("challenge", base64Url(nonce))
        .put("rpId", rpId)
        .put(
          "allowCredentials",
          JSONArray().put(JSONObject().put("type", "public-key").put("id", base64Url(id)))
        )
        .put("userVerification", "preferred")
        .toString()
      val request = GetCredentialRequest.Builder()
        .addCredentialOption(GetPublicKeyCredentialOption(requestJson))
        .setPreferImmediatelyAvailableCredentials(true)
        .build()
      CredentialManager.create(activity).getCredentialAsync(
        activity,
        request,
        CancellationSignal(),
        Executor { it.run() },
        object : CredentialManagerCallback<GetCredentialResponse, GetCredentialException> {
          override fun onResult(result: GetCredentialResponse) {
            val answer = readAssertion(result)
            if (answer == null) promise.reject(PasskeyFailedException(null))
            else promise.resolve(answer)
          }

          override fun onError(e: GetCredentialException) {
            if (e is GetCredentialCancellationException) {
              promise.reject(PasskeyCancelledException())
            } else {
              promise.reject(PasskeyFailedException(e))
            }
          }
        }
      )
    }.runOnQueue(Queues.MAIN)
  }

  /**
   * Hands `request` to every credential provider of the device: through the framework's Credential
   * Manager or Play services', whichever androidx.credentials picks. Resolves `promise` with true
   * once a provider took it (it only tells that the request was well formed and passed on, never
   * what a password manager did with it), false when the device has no provider for it.
   */
  private fun signal(request: SignalCredentialStateRequest, promise: Promise) {
    val context =
      appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
    CredentialManager.create(context).signalCredentialStateAsync(
      request,
      // The callback only settles the promise: on whichever thread the provider answers.
      Executor { it.run() },
      object : CredentialManagerCallback<SignalCredentialStateResponse, SignalCredentialStateException> {
        override fun onResult(result: SignalCredentialStateResponse) {
          promise.resolve(true)
        }

        override fun onError(e: SignalCredentialStateException) {
          if (e is SignalCredentialStateProviderConfigurationException) {
            promise.resolve(false)
          } else {
            promise.reject(SignalFailedException(e))
          }
        }
      }
    )
  }

  /**
   * The id of the passkey that answered and its user handle, in lowercase hex, from the
   * assertion's JSON (WebAuthn's: `rawId`, `response.userHandle` in base64url); null when it holds
   * no passkey's id.
   */
  private fun readAssertion(result: GetCredentialResponse): Map<String, String>? {
    val credential = result.credential as? PublicKeyCredential ?: return null
    val json = JSONObject(credential.authenticationResponseJson)
    val answered = json.optString("rawId", "").takeIf { it.isNotEmpty() }?.let(::fromBase64Url)
      ?: return null
    val response = json.optJSONObject("response")
    // optString writes a JSON null as "null": read only a string.
    val handle = (response?.opt("userHandle") as? String)?.takeIf { it.isNotEmpty() }
      ?.let(::fromBase64Url)
    return buildMap {
      put("credentialId", hexOf(answered))
      if (handle != null && handle.isNotEmpty()) put("userHandle", hexOf(handle))
    }
  }

  private fun base64Url(bytes: ByteArray): String =
    Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)

  private fun fromBase64Url(text: String): ByteArray? =
    try {
      Base64.decode(text, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    } catch (error: IllegalArgumentException) {
      null
    }

  private fun hexOf(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it) }

  /** The bytes of `hex` (pairs of lowercase hex digits, 1 to `maxBytes` bytes), null otherwise. */
  private fun bytesOf(hex: String, maxBytes: Int): ByteArray? {
    if (hex.isEmpty() || hex.length % 2 != 0 || hex.length > maxBytes * 2) return null
    if (!hex.all { it in '0'..'9' || it in 'a'..'f' }) return null
    return ByteArray(hex.length / 2) { index ->
      hex.substring(index * 2, index * 2 + 2).toInt(16).toByte()
    }
  }
}

private class InvalidHexException :
  CodedException(
    "A user handle, credential id or challenge is not lowercase hex of the expected length"
  )

private class PasskeyCancelledException :
  CodedException("ERR_PASSKEY_CANCELLED", "The passkey prompt was dismissed", null)

private class PasskeyExistsException(cause: Throwable?) :
  CodedException("ERR_PASSKEY_EXISTS", "A passkey of the request's excluded ones is already there", cause)

private class PasskeyNoProviderException(cause: Throwable?) :
  CodedException("ERR_PASSKEY_NO_PROVIDER", "No credential provider can save the passkey", cause)

private class PasskeyFailedException(cause: Throwable?) :
  CodedException("ERR_PASSKEY_FAILED", "The passkey prompt failed", cause)

private class SignalFailedException(cause: SignalCredentialStateException) :
  CodedException("The signal was refused: ${cause.type}", cause)
