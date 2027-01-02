package me.sattle.receiptprinter

import expo.modules.kotlin.exception.CodedException

/** Why a receipt did not print: `code` is what the app reads (src/lib/receipt/native.ts). */
internal class PrinterFailure(code: String, cause: Throwable? = null) :
  CodedException(code, "The receipt printer failed: $code", cause) {
  companion object {
    const val PAPER = "paper"
    const val COVER = "cover"
    const val OVERHEATED = "overheated"
    const val UNREACHABLE = "unreachable"
    const val BUSY = "busy"
    const val BLUETOOTH_OFF = "bluetoothOff"
    const val BLUETOOTH_DENIED = "bluetoothDenied"
    const val UNKNOWN = "unknown"
  }
}
