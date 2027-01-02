package me.sattle.receiptprinter

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothManager
import android.content.Context
import java.io.Closeable
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The receipt printers apart from the device, paired over Bluetooth or on its network: ESC/POS bytes
 * (src/lib/receipt/escpos.ts) sent over a connection of the receipt's own. Not checked on a printer.
 */
internal object PrinterLink {
  /** The Serial Port Profile's service, the receipt printers' over Bluetooth. */
  private val SERIAL_PORT = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
  private const val CONNECT_TIMEOUT_MS = 8_000
  private const val SEND_TIMEOUT_MS = 30_000L

  /** Sent in pieces with a pause: a small printer loses what comes faster than it prints. */
  private const val PIECE_BYTES = 1024
  private const val PIECE_PAUSE_MS = 15L

  /** Left open after the last byte: closed at once, the end of the receipt would be lost. */
  private const val CLOSE_DELAY_MS = 1_000L

  /** How long a printer has to tell its state; many never do. */
  private const val STATE_TIMEOUT_MS = 400L
  private const val STATE_POLL_MS = 20L

  /** DLE EOT 2: why the printer is offline. Its answer's fixed bits, then its cover's, its paper's. */
  private val STATE_REQUEST = byteArrayOf(0x10, 0x04, 0x02)
  private const val STATE_MASK = 0x93
  private const val STATE_FIXED = 0x12
  private const val COVER_OPEN = 0x04
  private const val PAPER_END = 0x20

  /** The devices paired with this one, those that say they print first. */
  @SuppressLint("MissingPermission")
  fun bonded(context: Context): List<Map<String, String>> = withBluetooth(context) { adapter ->
    adapter.bondedDevices
      .sortedByDescending { it.bluetoothClass?.majorDeviceClass == BluetoothClass.Device.Major.IMAGING }
      .map { mapOf("address" to it.address, "name" to (it.name ?: it.address)) }
  }

  @SuppressLint("MissingPermission")
  suspend fun sendBluetooth(context: Context, address: String, data: ByteArray) {
    val socket = withBluetooth(context) { adapter ->
      adapter.getRemoteDevice(address).createRfcommSocketToServiceRecord(SERIAL_PORT)
    }
    send(socket, data) {
      socket.connect()
      socket.inputStream to socket.outputStream
    }
  }

  suspend fun sendNetwork(host: String, port: Int, data: ByteArray) {
    val socket = Socket()
    send(socket, data) {
      socket.connect(InetSocketAddress(host, port), CONNECT_TIMEOUT_MS)
      socket.getInputStream() to socket.getOutputStream()
    }
  }

  private inline fun <T> withBluetooth(context: Context, use: (BluetoothAdapter) -> T): T {
    val adapter = context.getSystemService(BluetoothManager::class.java)?.adapter
    if (adapter == null || !adapter.isEnabled) throw PrinterFailure(PrinterFailure.BLUETOOTH_OFF)
    try {
      return use(adapter)
    } catch (e: SecurityException) {
      // "Nearby devices" refused (Android 12+).
      throw PrinterFailure(PrinterFailure.BLUETOOTH_DENIED, e)
    } catch (e: IllegalArgumentException) {
      throw PrinterFailure(PrinterFailure.UNREACHABLE, e)
    } catch (e: IOException) {
      throw PrinterFailure(PrinterFailure.UNREACHABLE, e)
    }
  }

  /** Connects, asks the printer's state, then sends `data`; `socket` is closed past the time it has. */
  private suspend fun send(
    socket: Closeable,
    data: ByteArray,
    connect: () -> Pair<InputStream, OutputStream>
  ) = coroutineScope {
    // A blocked read, write or Bluetooth connection ends only when its socket is closed.
    val deadline = launch {
      delay(SEND_TIMEOUT_MS)
      socket.close()
    }
    try {
      val (input, output) = connect()
      checkState(input, output)
      for (start in data.indices step PIECE_BYTES) {
        output.write(data, start, minOf(PIECE_BYTES, data.size - start))
        output.flush()
        delay(PIECE_PAUSE_MS)
      }
      delay(CLOSE_DELAY_MS)
    } catch (e: IOException) {
      throw PrinterFailure(PrinterFailure.UNREACHABLE, e)
    } catch (e: SecurityException) {
      throw PrinterFailure(PrinterFailure.BLUETOOTH_DENIED, e)
    } finally {
      deadline.cancel()
      try {
        socket.close()
      } catch (_: IOException) {
        // Closed already.
      }
    }
  }

  /** Stops on what the printer says (its cover, its paper); goes on when it says nothing. */
  private suspend fun checkState(input: InputStream, output: OutputStream) {
    output.write(STATE_REQUEST)
    output.flush()
    var waited = 0L
    while (input.available() == 0) {
      if (waited >= STATE_TIMEOUT_MS) return
      delay(STATE_POLL_MS)
      waited += STATE_POLL_MS
    }
    val state = input.read()
    if (state < 0 || state and STATE_MASK != STATE_FIXED) return
    if (state and COVER_OPEN != 0) throw PrinterFailure(PrinterFailure.COVER)
    if (state and PAPER_END != 0) throw PrinterFailure(PrinterFailure.PAPER)
  }
}
