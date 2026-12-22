package me.sattle.invoicetag

/**
 * The tag the phone presents while an invoice is offered: a read-only NFC Forum Type 4 tag, its
 * capability container and its NDEF file built by the app (src/lib/nfc/invoice-tag.ts). Answers a
 * reader's commands (ISO 7816-4), none of them trusted: every length and offset is checked. With
 * nothing offered, or the app out of the foreground (`suspended`), every command gets "not found".
 */
object InvoiceTag {
  private class Files(val cc: ByteArray, val ndef: ByteArray)

  /** The NDEF tag application's AID (NFC Forum Type 4 Tag). */
  const val NDEF_AID = "D2760000850101"
  const val CC_SIZE = 15
  /** The NDEF file: its length on 2 bytes, then at least a record's header, 7FFF at most. */
  val NDEF_SIZES = 5..0x7FFF

  private val NDEF_AID_BYTES = NDEF_AID.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
  private const val CC_FILE = 0xE103
  private const val NDEF_FILE = 0xE104

  private val OK = status(0x9000)
  private val WRONG_LENGTH = status(0x6700)
  private val WRITE_REFUSED = status(0x6982)
  private val NO_FILE_SELECTED = status(0x6986)
  private val NOT_FOUND = status(0x6A82)
  private val WRONG_PARAMETERS = status(0x6A86)
  private val WRONG_OFFSET = status(0x6B00)
  private val UNKNOWN_INSTRUCTION = status(0x6D00)
  private val UNKNOWN_CLASS = status(0x6E00)
  private val FAILED = status(0x6F00)

  @Volatile private var files: Files? = null
  private var suspended = false
  private var applicationSelected = false
  private var selected: ByteArray? = null
  private var readTold = false

  /** Told each time a reader has read the NDEF file to its end, once per selection of the tag. */
  @Volatile var onRead: (() -> Unit)? = null

  val offered: Boolean
    get() = files != null

  /** A reader in the middle of an earlier invoice's file starts over: never a mix of the two. */
  @Synchronized
  fun offer(cc: ByteArray, ndef: ByteArray) {
    deselect()
    files = Files(cc, ndef)
  }

  @Synchronized
  fun withdraw() {
    files = null
    deselect()
  }

  @Synchronized
  fun suspend(value: Boolean) {
    suspended = value
    deselect()
  }

  /** The reader went away, or selected something else. */
  @Synchronized
  fun deselect() {
    applicationSelected = false
    selected = null
    readTold = false
  }

  @Synchronized
  fun answer(apdu: ByteArray): ByteArray =
    try {
      val offer = files
      if (offer == null || suspended) NOT_FOUND else answer(offer, apdu)
    } catch (_: Exception) {
      FAILED
    }

  private fun answer(offer: Files, apdu: ByteArray): ByteArray {
    if (apdu.size < 4) return WRONG_LENGTH
    if (apdu.byte(0) != 0x00) return UNKNOWN_CLASS
    return when (apdu.byte(1)) {
      0xA4 -> select(offer, apdu)
      0xB0 -> read(offer, apdu)
      0xD6 -> WRITE_REFUSED
      else -> UNKNOWN_INSTRUCTION
    }
  }

  private fun select(offer: Files, apdu: ByteArray): ByteArray {
    val length = if (apdu.size > 4) apdu.byte(4) else 0
    if (apdu.size < 5 + length) return WRONG_LENGTH
    val name = apdu.copyOfRange(5, 5 + length)
    if (apdu.byte(2) == 0x04) {
      deselect()
      if (!name.contentEquals(NDEF_AID_BYTES)) return NOT_FOUND
      applicationSelected = true
      return OK
    }
    if (apdu.byte(2) != 0x00 || apdu.byte(3) != 0x0C) return WRONG_PARAMETERS
    selected = null
    if (!applicationSelected || name.size != 2) return NOT_FOUND
    selected =
      when (name.short(0)) {
        CC_FILE -> offer.cc
        NDEF_FILE -> offer.ndef
        else -> return NOT_FOUND
      }
    return OK
  }

  private fun read(offer: Files, apdu: ByteArray): ByteArray {
    val file = selected ?: return NO_FILE_SELECTED
    if (apdu.size < 5) return WRONG_LENGTH
    val offset = apdu.short(2)
    if (offset >= file.size) return WRONG_OFFSET
    val asked = apdu.byte(4).let { if (it == 0) 256 else it }
    val end = minOf(offset + asked, file.size)
    if (file === offer.ndef && end == file.size && !readTold) {
      readTold = true
      onRead?.invoke()
    }
    return file.copyOfRange(offset, end) + OK
  }

  private fun status(word: Int) = byteArrayOf((word shr 8).toByte(), word.toByte())

  private fun ByteArray.byte(index: Int) = this[index].toInt() and 0xFF

  private fun ByteArray.short(index: Int) = (byte(index) shl 8) or byte(index + 1)
}
