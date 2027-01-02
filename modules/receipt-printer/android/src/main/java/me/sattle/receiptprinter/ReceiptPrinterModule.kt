package me.sattle.receiptprinter

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * The receipt printers, as the app drives them (src/lib/receipt/native.ts): the terminal's own, and
 * those paired over Bluetooth or on the network. Rejects with the codes of PrinterFailure. Android
 * only.
 */
class ReceiptPrinterModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  /** One receipt at a time. */
  private val printing = Mutex()

  override fun definition() = ModuleDefinition {
    Name("ReceiptPrinter")

    // The terminal's own printer, "sunmi" or "nyx"; null on any other device.
    Function("builtIn") {
      BuiltInPrinter.of(context)?.model
    }

    // The dots a line of its paper prints, once it says it is ready.
    AsyncFunction("builtInDots") Coroutine { ->
      print { builtIn().dots() }
    }

    AsyncFunction("printBuiltIn") Coroutine { rows: List<RowRecord>, logo: String? ->
      print { builtIn().print { dots -> ReceiptBitmap.draw(rows, dots, logo) } }
    }

    // A receipt's image, `width` dots wide, one bit per dot (ReceiptBitmap.bits).
    AsyncFunction("render") Coroutine { rows: List<RowRecord>, width: Int, logo: String? ->
      withContext(Dispatchers.Default) { ReceiptBitmap.bits(ReceiptBitmap.draw(rows, width, logo)) }
    }

    AsyncFunction("bondedDevices") Coroutine { ->
      withContext(Dispatchers.IO) { PrinterLink.bonded(context) }
    }

    AsyncFunction("sendBluetooth") Coroutine { address: String, data: ByteArray ->
      print { PrinterLink.sendBluetooth(context, address, data) }
    }

    AsyncFunction("sendNetwork") Coroutine { host: String, port: Int, data: ByteArray ->
      print { PrinterLink.sendNetwork(host, port, data) }
    }
  }

  private fun builtIn() = BuiltInPrinter.of(context) ?: throw PrinterFailure(PrinterFailure.UNREACHABLE)

  private suspend fun <T> print(job: suspend () -> T): T =
    withContext(Dispatchers.IO) { printing.withLock { job() } }
}
