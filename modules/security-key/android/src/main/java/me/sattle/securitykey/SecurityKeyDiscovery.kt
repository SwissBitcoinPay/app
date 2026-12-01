package me.sattle.securitykey

import android.app.Activity
import android.content.Context
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Handler
import android.os.Looper
import com.yubico.yubikit.android.YubiKitManager
import com.yubico.yubikit.android.transport.nfc.NfcConfiguration
import com.yubico.yubikit.android.transport.nfc.NfcNotAvailable
import com.yubico.yubikit.android.transport.usb.DeviceFilter
import com.yubico.yubikit.android.transport.usb.UsbConfiguration
import com.yubico.yubikit.core.YubiKeyDevice

/**
 * Waits for a FIDO2 security key, of any maker: plugged over USB (already or meanwhile) or held
 * against the phone (NFC). yubikit's own USB filter keeps Yubico's devices only: FidoHidFilter
 * replaces it. Android asks the user, once per key, whether the app may use it.
 */
internal class SecurityKeyDiscovery(context: Context) {
  private val appContext = context.applicationContext
  private val usbManager = appContext.getSystemService(Context.USB_SERVICE) as UsbManager
  private val manager = YubiKitManager(appContext)
  private val main = Handler(Looper.getMainLooper())
  private var nfcActivity: Activity? = null

  /** Whether a USB device that may be a FIDO2 security key is plugged now. */
  fun usbKeyPresent(): Boolean = usbManager.deviceList.values.any(::isFidoCandidate)

  /**
   * Calls `found` with the first key plugged or held, until `stop`. NFC only where the phone has
   * it, switched on, and the app is in front (`activity`).
   */
  fun start(activity: Activity?, found: (YubiKeyDevice, String) -> Unit) {
    main.post {
      manager.startUsbDiscovery(
        UsbConfiguration().setDeviceFilter(FidoHidFilter(usbManager)).handlePermissions(true)
      ) { device -> found(device, "usb") }
      if (activity != null) {
        try {
          manager.startNfcDiscovery(NfcConfiguration(), activity) { device -> found(device, "nfc") }
          nfcActivity = activity
        } catch (_: NfcNotAvailable) {
          // No NFC, or switched off: USB only.
        }
      }
    }
  }

  fun stop() {
    main.post {
      manager.stopUsbDiscovery()
      nfcActivity?.let { manager.stopNfcDiscovery(it) }
      nfcActivity = null
    }
  }

  /**
   * A USB device with a HID interface outside the boot protocols (keyboard, mouse), with an
   * interrupt endpoint each way: the interface FIDO uses (CTAPHID). A headset's buttons have an
   * IN endpoint only. Its report descriptor (usage page 0xF1D0) can only be read once the user
   * allowed the device: yubikit checks it as it opens the connection, and a device that is not a
   * security key is then left aside (SecurityKeyModule).
   */
  private class FidoHidFilter(private val usbManager: UsbManager) : DeviceFilter() {
    override fun checkVendorProductIds(vendorId: Int, productId: Int): Boolean =
      usbManager.deviceList.values.any {
        it.vendorId == vendorId && it.productId == productId && isFidoCandidate(it)
      }
  }

  private companion object {
    fun isFidoCandidate(device: UsbDevice): Boolean =
      (0 until device.interfaceCount).any {
        val usbInterface = device.getInterface(it)
        val endpoints = (0 until usbInterface.endpointCount).map(usbInterface::getEndpoint)
        val interrupt = endpoints.filter { endpoint ->
          endpoint.type == UsbConstants.USB_ENDPOINT_XFER_INT
        }
        usbInterface.interfaceClass == UsbConstants.USB_CLASS_HID &&
          usbInterface.interfaceSubclass == 0 &&
          usbInterface.interfaceProtocol == 0 &&
          interrupt.any { endpoint -> endpoint.direction == UsbConstants.USB_DIR_IN } &&
          interrupt.any { endpoint -> endpoint.direction == UsbConstants.USB_DIR_OUT }
      }
  }
}
