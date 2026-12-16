package me.sattle.securitykey

import com.yubico.yubikit.android.transport.nfc.NfcYubiKeyDevice
import com.yubico.yubikit.android.transport.usb.UsbYubiKeyDevice
import com.yubico.yubikit.core.application.CommandState
import com.yubico.yubikit.core.YubiKeyDevice
import com.yubico.yubikit.core.fido.FidoConnection
import com.yubico.yubikit.core.smartcard.SmartCardConnection
import com.yubico.yubikit.fido.ctap.Ctap2Session
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import java.util.concurrent.Executors

class MakeCredentialRequest : Record {
  @Field val rpId: String = ""
  @Field val rpName: String = ""
  @Field val userName: String = ""
  @Field val excludeCredentials: List<String> = emptyList()
  @Field val salts: List<String> = emptyList()
  @Field val pin: String? = null
  @Field val replaced: String? = null
}

class GetAssertionRequest : Record {
  @Field val rpId: String = ""
  @Field val allowCredentials: List<String> = emptyList()
  @Field val salts: List<String> = emptyList()
  @Field val pin: String? = null
}

/**
 * Passkeys on a FIDO2 security key, with their PRF (src/lib/security-key/): what the system's
 * prompt cannot give on some phones (microG gives no PRF of a security key). One ceremony at a
 * time: it waits for a key (USB or NFC), runs on it, then stops listening. Credential IDs and
 * seeds are base64url; the seeds are never logged.
 */
class SecurityKeyModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()
  private val lock = Any()
  private var discovery: SecurityKeyDiscovery? = null
  /** The ceremony waiting or running; null once settled. */
  private var current: Ceremony? = null
  /** The sign-in's passkey chosen among several of the app's on the key, until chosen. */
  private var choices: ((Int) -> Map<String, Any?>?)? = null

  private class Ceremony(val promise: Promise, val run: (Ctap2Session, CommandState) -> Any?) {
    /** A key was found: the ceremony runs on it, and ends by itself (or cancelled on the key). */
    var started = false
    var settled = false
    /** Cancels the ceremony on the key (USB); a key over NFC answers before anyone could. */
    val state = CommandState()
  }

  override fun definition() = ModuleDefinition {
    Name("SecurityKey")

    Events("onKeyFound")

    AsyncFunction("usbKeyPresent") { discovery().usbKeyPresent() }

    AsyncFunction("makeCredential") { request: MakeCredentialRequest, promise: Promise ->
      begin(promise) { session, state ->
        withPin(request.pin) { pin ->
          SecurityKeyCeremonies.makeCredential(
            session,
            request.rpId,
            request.rpName,
            request.userName,
            request.excludeCredentials,
            request.salts,
            pin,
            request.replaced,
            state
          )
        }
      }
    }

    AsyncFunction("getAssertion") { request: GetAssertionRequest, promise: Promise ->
      begin(promise) { session, state ->
        val assertion =
          withPin(request.pin) { pin ->
            SecurityKeyCeremonies.getAssertion(
              session,
              request.rpId,
              request.allowCredentials,
              request.salts,
              pin,
              state
            )
          }
        when (assertion) {
          is SecurityKeyCeremonies.Assertion.One -> assertion.result
          is SecurityKeyCeremonies.Assertion.Several -> {
            synchronized(lock) { choices = assertion.pick }
            mapOf("choices" to assertion.names)
          }
        }
      }
    }

    // The passkey chosen among `choices`; the others' seeds are dropped.
    AsyncFunction("choose") { index: Int, promise: Promise ->
      val pick = synchronized(lock) { choices.also { choices = null } }
      try {
        promise.resolve(pick?.invoke(index))
      } catch (error: Throwable) {
        val code = SecurityKeyCeremonies.codeOf(error)
        // The code and what failed (causeOf) only: never a value of the ceremony.
        promise.reject(code, SecurityKeyCeremonies.causeOf(error), null)
      }
    }

    // Whether a ceremony was running on a key: it then answers by itself, cancelled there.
    AsyncFunction("cancel") { cancel() }

    OnDestroy {
      cancel()
      worker.shutdown()
    }
  }

  private fun discovery(): SecurityKeyDiscovery =
    discovery
      ?: SecurityKeyDiscovery(requireNotNull(appContext.reactContext) { "No React context" })
        .also { discovery = it }

  /** Waits for a key, then runs `run` on its CTAP2 session; a ceremony still waiting is cancelled. */
  private fun begin(promise: Promise, run: (Ctap2Session, CommandState) -> Any?) {
    val ceremony = Ceremony(promise, run)
    val previous =
      synchronized(lock) {
        choices = null
        current.also { current = ceremony }
      }
    // One still waiting for a key is cancelled; one running on a key ends by itself.
    if (previous != null && !previous.started) {
      settle(previous) { it.reject("cancelled", "Replaced", null) }
    }
    discovery().start(appContext.currentActivity) { device, transport ->
      // A USB device the user allowed that turns out not to be a security key: still waiting.
      if (device is UsbYubiKeyDevice && !device.supportsConnection(FidoConnection::class.java)) {
        return@start
      }
      val claimed =
        synchronized(lock) {
          (current === ceremony && !ceremony.started).also { if (it) ceremony.started = true }
        }
      if (claimed) {
        sendEvent("onKeyFound", mapOf("transport" to transport))
        worker.execute { runOn(ceremony, device) }
      }
    }
  }

  private fun runOn(ceremony: Ceremony, device: YubiKeyDevice) {
    try {
      val result =
        when (device) {
          is NfcYubiKeyDevice ->
            device.openConnection(SmartCardConnection::class.java).use {
              ceremony.run(Ctap2Session(it), ceremony.state)
            }
          is UsbYubiKeyDevice ->
            device.openConnection(FidoConnection::class.java).use {
              ceremony.run(Ctap2Session(it), ceremony.state)
            }
          else -> throw SecurityKeyCeremonies.KeyError("failed", "Unknown transport")
        }
      settle(ceremony) { it.resolve(result) }
    } catch (error: Throwable) {
      val code = SecurityKeyCeremonies.codeOf(error)
      val retries = SecurityKeyCeremonies.retriesOf(error)
      // The code, and the retries left or what failed (causeOf): never a value of the ceremony.
      val message = retries?.toString() ?: SecurityKeyCeremonies.causeOf(error)
      settle(ceremony) { it.reject(code, message, null) }
    }
  }

  /** Settles `ceremony` once, and stops listening if it is the current one. */
  private fun settle(ceremony: Ceremony, answer: (Promise) -> Unit) {
    val (first, wasCurrent) =
      synchronized(lock) {
        val first = !ceremony.settled
        ceremony.settled = true
        val wasCurrent = current === ceremony
        if (wasCurrent) current = null
        first to wasCurrent
      }
    if (wasCurrent) discovery?.stop()
    if (first) answer(ceremony.promise)
  }

  /**
   * Cancels the ceremony: one waiting for a key at once, one running on a key on the key itself
   * (it then answers: cancelled, or what the key had already done, such as a passkey created).
   * True when one was running.
   */
  private fun cancel(): Boolean {
    val (waiting, running) =
      synchronized(lock) {
        choices = null
        val ceremony = current
        // Detached under the lock: a key found meanwhile can no longer start it.
        if (ceremony != null && !ceremony.started) current = null
        ceremony?.takeUnless { it.started } to ceremony?.takeIf { it.started }
      }
    if (waiting != null) {
      discovery?.stop()
      settle(waiting) { it.reject("cancelled", "Cancelled", null) }
    }
    running?.state?.cancel()
    return running != null
  }

  private inline fun <T> withPin(pin: String?, use: (CharArray?) -> T): T {
    val chars = pin?.toCharArray()
    try {
      return use(chars)
    } finally {
      chars?.fill('\u0000')
    }
  }
}
