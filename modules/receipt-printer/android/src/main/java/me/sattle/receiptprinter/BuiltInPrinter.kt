package me.sattle.receiptprinter

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.graphics.Bitmap
import android.os.IBinder
import android.os.RemoteException
import com.sunmi.peripheral.printer.InnerResultCallback
import com.sunmi.peripheral.printer.SunmiPrinterService
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull
import net.nyx.printerservice.print.IPrinterService

/**
 * The printer of a payment terminal, which its maker's service on the device drives. `model`: what
 * the app reads; `dots`: a line's of its paper, 384 for 58 mm, 576 for 80 mm.
 */
internal sealed class BuiltInPrinter(val model: String, private val context: Context, private val service: Intent) {
  /** The printer's paper, once it says it is ready; its failure otherwise. */
  abstract suspend fun dots(): Int

  /** Prints the image `draw` makes for the printer's paper, and feeds it. */
  abstract suspend fun print(draw: (dots: Int) -> Bitmap)

  /** Runs `use` with the service, bound for it alone. */
  protected suspend fun <T> withService(use: suspend (IBinder) -> T): T {
    val binder = CompletableDeferred<IBinder?>()
    val connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName, service: IBinder) {
        binder.complete(service)
      }

      override fun onServiceDisconnected(name: ComponentName) = Unit

      override fun onBindingDied(name: ComponentName) {
        binder.complete(null)
      }

      override fun onNullBinding(name: ComponentName) {
        binder.complete(null)
      }
    }
    try {
      val bound = context.bindService(service, connection, Context.BIND_AUTO_CREATE)
      val bounded = if (bound) withTimeoutOrNull(BIND_TIMEOUT_MS) { binder.await() } else null
      return use(bounded ?: throw PrinterFailure(PrinterFailure.UNREACHABLE))
    } catch (e: RemoteException) {
      throw PrinterFailure(PrinterFailure.UNREACHABLE, e)
    } catch (e: SecurityException) {
      throw PrinterFailure(PrinterFailure.UNREACHABLE, e)
    } finally {
      // Also when the binding failed, as Context.bindService asks.
      context.unbindService(connection)
    }
  }

  companion object {
    private const val BIND_TIMEOUT_MS = 5_000L
    const val NARROW_DOTS = 384
    const val WIDE_DOTS = 576

    /** This device's, by the service its maker installs; null without one. */
    fun of(context: Context): BuiltInPrinter? {
      fun installed(intent: Intent) = context.packageManager.queryIntentServices(intent, 0).isNotEmpty()
      SunmiPrinter.SERVICE.let { if (installed(it)) return SunmiPrinter(context) }
      // Not checked on a device with the second service's name.
      for (name in listOf("net.nyx.printerservice", "com.incar.printerservice")) {
        val intent = Intent("$name.IPrinterService").setPackage(name)
        if (installed(intent)) return NyxPrinter(context, intent)
      }
      return null
    }
  }
}

/** The Sunmi terminals' (com.sunmi:printerlibrary). Not checked on a device. */
internal class SunmiPrinter(context: Context) : BuiltInPrinter("sunmi", context, SERVICE) {
  override suspend fun dots() = withService { dotsOf(SunmiPrinterService.Stub.asInterface(it)) }

  override suspend fun print(draw: (dots: Int) -> Bitmap) = withService { binder ->
    val printer = SunmiPrinterService.Stub.asInterface(binder)
    val dots = dotsOf(printer)
    // In one transaction, whose end tells whether the paper came out.
    val printed = CompletableDeferred<Boolean>()
    printer.enterPrinterBuffer(true)
    printer.printBitmap(draw(dots), null)
    printer.lineWrap(FEED_LINES, null)
    // The 80 mm printers are the counter terminals', which have a cutter.
    if (dots == WIDE_DOTS) printer.cutPaper(null)
    printer.exitPrinterBufferWithCallback(
      true,
      object : InnerResultCallback() {
        override fun onRunResult(isSuccess: Boolean) = Unit

        override fun onReturnString(result: String?) = Unit

        override fun onRaiseException(code: Int, msg: String?) {
          printed.complete(false)
        }

        override fun onPrintResult(code: Int, msg: String?) {
          printed.complete(code == 0)
        }
      }
    )
    val result = withTimeoutOrNull(PRINT_TIMEOUT_MS) { printed.await() }
    if (result != true) {
      failureOf(printer.updatePrinterState())?.let { throw PrinterFailure(it) }
      // An older service tells no result: its state alone says that nothing stopped it.
      if (result == false) throw PrinterFailure(PrinterFailure.UNKNOWN)
    }
  }

  private fun dotsOf(printer: SunmiPrinterService): Int {
    failureOf(printer.updatePrinterState())?.let { throw PrinterFailure(it) }
    // 1: 58 mm. A model that does not tell has the handhelds' paper.
    val paper = try {
      printer.printerPaper
    } catch (_: RemoteException) {
      1
    }
    return if (paper == 1) NARROW_DOTS else WIDE_DOTS
  }

  companion object {
    private const val PACKAGE = "woyou.aidlservice.jiuiv5"
    private const val FEED_LINES = 3
    private const val PRINT_TIMEOUT_MS = 20_000L
    val SERVICE: Intent = Intent("$PACKAGE.IWoyouService").setPackage(PACKAGE)

    /** updatePrinterState's codes; null when it can print. */
    private fun failureOf(state: Int): String? = when (state) {
      1 -> null
      2 -> PrinterFailure.BUSY
      3, 505 -> PrinterFailure.UNREACHABLE
      4 -> PrinterFailure.PAPER
      5 -> PrinterFailure.OVERHEATED
      6 -> PrinterFailure.COVER
      else -> PrinterFailure.UNKNOWN
    }
  }
}

/** The Bitcoinize terminals' (the Nyx service, IPrinterService.aidl): 58 mm paper. */
internal class NyxPrinter(context: Context, service: Intent) : BuiltInPrinter("nyx", context, service) {
  override suspend fun dots() = withService {
    check(IPrinterService.Stub.asInterface(it).printerStatus)
    NARROW_DOTS
  }

  override suspend fun print(draw: (dots: Int) -> Bitmap) = withService {
    val printer = IPrinterService.Stub.asInterface(it)
    check(printer.printerStatus)
    check(printer.printBitmap(draw(NARROW_DOTS), 0, 0))
    check(printer.paperOut(FEED_DOTS))
  }

  private fun check(result: Int) {
    val code = when (result) {
      0 -> return
      -1203 -> PrinterFailure.PAPER
      -1201 -> PrinterFailure.COVER
      -1204 -> PrinterFailure.OVERHEATED
      -1206 -> PrinterFailure.BUSY
      in -1107..-1100 -> PrinterFailure.UNREACHABLE
      else -> PrinterFailure.UNKNOWN
    }
    throw PrinterFailure(code)
  }

  private companion object {
    const val FEED_DOTS = 80
  }
}
