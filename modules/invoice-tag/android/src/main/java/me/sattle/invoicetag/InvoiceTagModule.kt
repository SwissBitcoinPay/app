package me.sattle.invoicetag

import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Offers an invoice to a phone held to this one, as an NFC tag (InvoiceTag), as the app asks
 * (src/lib/nfc/phone-tap.ts). While it is offered, this phone reads no tag (Android 15's
 * setDiscoveryTechnology): two phones held together would otherwise read each other.
 */
class InvoiceTagModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val service: ComponentName
    get() = ComponentName(context, InvoiceTagService::class.java)

  private val adapter: NfcAdapter?
    get() = NfcAdapter.getDefaultAdapter(context)

  override fun definition() = ModuleDefinition {
    Name("InvoiceTag")

    // A reader has read the invoice to its end.
    Events("onRead")

    Function("isSupported") { isSupported() }

    // Offers these two files (src/lib/nfc/invoice-tag.ts) in place of any before. `preferred`:
    // whether Android sends a reader to this app first, when another one is a tag too.
    AsyncFunction("offer") { cc: ByteArray, ndef: ByteArray ->
      if (cc.size != InvoiceTag.CC_SIZE || ndef.size !in InvoiceTag.NDEF_SIZES) {
        throw CodedException("ERR_INVOICE_TAG_INVALID", "Not a tag's files", null)
      }
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM || !isSupported()) {
        throw CodedException("ERR_INVOICE_TAG_UNSUPPORTED", "No card emulation here", null)
      }
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val nfc = adapter
      if (nfc == null || !nfc.isEnabled) throw CodedException("ERR_INVOICE_TAG_NFC_OFF", "NFC is off", null)
      try {
        if (!CardEmulation.getInstance(nfc).registerAidsForService(service, CardEmulation.CATEGORY_OTHER, listOf(InvoiceTag.NDEF_AID))) {
          throw CodedException("ERR_INVOICE_TAG_REFUSED", "Android refused the tag's AID", null)
        }
        val preferred = present(activity, nfc)
        InvoiceTag.offer(cc, ndef)
        mapOf("preferred" to preferred)
      } catch (error: Exception) {
        stop()
        throw error as? CodedException ?: CodedException("ERR_INVOICE_TAG_FAILED", "Offering the tag failed", error)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stop") { stop() }.runOnQueue(Queues.MAIN)

    OnCreate {
      InvoiceTag.onRead = { sendEvent("onRead") }
      // Left by a process that died while it offered an invoice.
      if (isSupported()) forgetAid()
    }

    // Android forgets the preferred service and the reading turned off as the activity leaves the
    // foreground: nothing is offered meanwhile, both are asked again as it comes back.
    OnActivityEntersBackground {
      InvoiceTag.suspend(true)
      if (InvoiceTag.offered) appContext.currentActivity?.let(::release)
    }

    OnActivityEntersForeground {
      InvoiceTag.suspend(false)
      val activity = appContext.currentActivity
      val nfc = adapter
      if (InvoiceTag.offered && activity != null && nfc != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
        runCatching { present(activity, nfc) }
      }
    }

    OnDestroy {
      InvoiceTag.onRead = null
      stop()
    }
  }

  private fun isSupported(): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM &&
      context.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION) &&
      adapter != null

  /** Puts the tag first and turns this phone's reading off; whether Android put it first. */
  @RequiresApi(Build.VERSION_CODES.VANILLA_ICE_CREAM)
  private fun present(activity: Activity, nfc: NfcAdapter): Boolean {
    nfc.setDiscoveryTechnology(activity, NfcAdapter.FLAG_READER_DISABLE, NfcAdapter.FLAG_LISTEN_KEEP)
    return runCatching { CardEmulation.getInstance(nfc).setPreferredService(activity, service) }.getOrDefault(false)
  }

  /** At best: Android refuses it for an activity no longer in the foreground, where it is moot. */
  private fun release(activity: Activity) {
    val nfc = adapter ?: return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) runCatching { nfc.resetDiscoveryTechnology(activity) }
    runCatching { CardEmulation.getInstance(nfc).unsetPreferredService(activity) }
  }

  private fun forgetAid() {
    runCatching { CardEmulation.getInstance(adapter).removeAidsForService(service, CardEmulation.CATEGORY_OTHER) }
  }

  private fun stop() {
    InvoiceTag.withdraw()
    if (!isSupported()) return
    appContext.currentActivity?.let(::release)
    forgetAid()
  }
}
