package me.sattle.receiptprinter

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import android.util.Base64
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min

/** Dark modules side by side on one row of a QR code. */
class RunRecord : Record {
  @Field val start: Int = 0

  @Field val length: Int = 0
}

/** A row of a receipt (ReceiptRow, src/lib/receipt/layout.ts): the fields its kind has. */
class RowRecord : Record {
  @Field val kind: String = ""

  @Field val text: String = ""

  @Field val right: String = ""

  @Field val size: Int = 24

  @Field val line: Int = 31

  @Field val bold: Boolean = false

  @Field val align: String = "left"

  @Field val boxed: Boolean = false

  @Field val count: Int = 0

  @Field val rows: List<List<RunRecord>> = emptyList()
}

/**
 * A receipt drawn in black and white, as wide as its paper's dots: every letter of every language
 * prints, in Android's own font, whatever characters the printer has. Never antialiased: a printer
 * has no grey.
 */
internal object ReceiptBitmap {
  private const val PAIR_GAP = 16
  private const val RULE_SPACE = 18
  private const val RULE_HEIGHT = 3
  private const val DASH = 9
  private const val DASH_GAP = 6
  private const val BOX_MARGIN = 12
  private const val BOX_STROKE = 3
  private const val BOX_PADDING_X = 16
  private const val BOX_PADDING_Y = 4
  private const val LOGO_HEIGHT = 120

  /** A QR code's measures (codeDots and CODE_SPACE, src/lib/receipt/layout.ts). */
  private const val CODE_TOP = 4
  private const val CODE_BOTTOM = 10
  private const val CODE_QUIET = 4
  private const val CODE_MOST_DOTS = 6

  /** The lightness (0 to 255) under which a dot prints: the drawing's, then a logo's colours. */
  private const val BLACK = 128
  private const val LOGO_BLACK = 200

  /** The widest logo decoded: a larger one is read reduced. */
  private const val LOGO_PIXELS = 1024

  /** A row measured: its height, and how it draws itself at a height of the paper. */
  private class Block(val height: Int, val draw: (Canvas, Int) -> Unit)

  fun draw(rows: List<RowRecord>, width: Int, logo: String?): Bitmap {
    val image = logo?.let { decodeLogo(it, width) }
    val blocks = rows.map { block(it, width, image) }
    val bitmap = Bitmap.createBitmap(width, max(1, blocks.sumOf { it.height }), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.WHITE)
    var top = 0
    for (block in blocks) {
      block.draw(canvas, top)
      top += block.height
    }
    // A colour emoji in a note.
    toBlackAndWhite(bitmap, BLACK)
    return bitmap
  }

  /** One bit per dot, rows from the top, the leftmost dot in the highest bit, 1 for black. */
  fun bits(bitmap: Bitmap): ByteArray {
    val rowBytes = bitmap.width / 8
    val bits = ByteArray(rowBytes * bitmap.height)
    val pixels = pixelsOf(bitmap)
    for (i in pixels.indices) {
      if (pixels[i] != Color.BLACK) continue
      val x = i % bitmap.width
      val at = i / bitmap.width * rowBytes + x / 8
      bits[at] = (bits[at].toInt() or (0x80 shr (x % 8))).toByte()
    }
    return bits
  }

  private fun block(row: RowRecord, width: Int, logo: Bitmap?): Block = when (row.kind) {
    "logo" -> if (logo != null) logoBlock(logo, width) else textBlock(row, width, bold = true, centred = true)
    "text" -> if (row.boxed) boxBlock(row, width) else textBlock(row, width, row.bold, row.align == "center")
    "pair" -> pairBlock(row, width)
    "rule" -> ruleBlock(width)
    "code" -> codeBlock(row, width)
    else -> Block(0) { _, _ -> }
  }

  private fun paintOf(row: RowRecord, bold: Boolean) = TextPaint().apply {
    isAntiAlias = false
    color = Color.BLACK
    textSize = row.size.toFloat()
    typeface = Typeface.create(Typeface.SANS_SERIF, if (bold) Typeface.BOLD else Typeface.NORMAL)
  }

  /** `text` in lines of `row.line` dots each, `width` wide. */
  private fun textLines(text: String, row: RowRecord, width: Int, bold: Boolean, centred: Boolean): Block {
    val paint = paintOf(row, bold)
    val font = paint.fontMetricsInt
    val leading = row.line - (font.descent - font.ascent)
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(if (centred) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL)
      .setIncludePad(false)
      .setLineSpacing(leading.toFloat(), 1f)
      .build()
    return Block(layout.lineCount * row.line) { canvas, top ->
      canvas.save()
      canvas.translate(0f, top + leading / 2f)
      layout.draw(canvas)
      canvas.restore()
    }
  }

  private fun textBlock(row: RowRecord, width: Int, bold: Boolean, centred: Boolean) =
    textLines(row.text, row, width, bold, centred)

  private fun pairBlock(row: RowRecord, width: Int): Block {
    val rightWidth = ceil(paintOf(row, row.bold).measureText(row.right)).toInt()
    val left = textLines(row.text, row, max(width / 3, width - rightWidth - PAIR_GAP), row.bold, centred = false)
    val right = textLines(row.right, row, rightWidth + 1, row.bold, centred = false)
    return Block(max(left.height, right.height)) { canvas, top ->
      left.draw(canvas, top)
      canvas.save()
      canvas.translate((width - rightWidth).toFloat(), 0f)
      right.draw(canvas, top)
      canvas.restore()
    }
  }

  private fun boxBlock(row: RowRecord, width: Int): Block {
    val textWidth = ceil(paintOf(row, row.bold).measureText(row.text)).toInt()
    val boxWidth = min(width, textWidth + 2 * (BOX_PADDING_X + BOX_STROKE))
    val text = textBlock(row, width, row.bold, centred = true)
    val boxHeight = text.height + 2 * (BOX_PADDING_Y + BOX_STROKE)
    return Block(BOX_MARGIN + boxHeight) { canvas, top ->
      val x = (width - boxWidth) / 2f
      val y = (top + BOX_MARGIN).toFloat()
      val outer = Paint().apply { color = Color.BLACK }
      val inner = Paint().apply { color = Color.WHITE }
      canvas.drawRect(x, y, x + boxWidth, y + boxHeight, outer)
      canvas.drawRect(x + BOX_STROKE, y + BOX_STROKE, x + boxWidth - BOX_STROKE, y + boxHeight - BOX_STROKE, inner)
      text.draw(canvas, top + BOX_MARGIN + BOX_STROKE + BOX_PADDING_Y)
    }
  }

  private fun ruleBlock(width: Int) = Block(RULE_HEIGHT + 2 * RULE_SPACE) { canvas, top ->
    val paint = Paint().apply { color = Color.BLACK }
    val y = (top + RULE_SPACE).toFloat()
    for (x in 0 until width step DASH + DASH_GAP) {
      canvas.drawRect(x.toFloat(), y, min(width, x + DASH).toFloat(), y + RULE_HEIGHT, paint)
    }
  }

  private fun codeBlock(row: RowRecord, width: Int): Block {
    val dots = min(CODE_MOST_DOTS, width / (row.count + 2 * CODE_QUIET))
    val side = row.count * dots
    return Block(CODE_TOP + side + CODE_BOTTOM) { canvas, top ->
      val paint = Paint().apply { color = Color.BLACK }
      val left = (width - side) / 2
      row.rows.forEachIndexed { index, runs ->
        val y = top + CODE_TOP + index * dots
        for (run in runs) {
          val x = left + run.start * dots
          canvas.drawRect(Rect(x, y, x + run.length * dots, y + dots), paint)
        }
      }
    }
  }

  private fun logoBlock(logo: Bitmap, width: Int) = Block(logo.height) { canvas, top ->
    canvas.drawBitmap(logo, ((width - logo.width) / 2).toFloat(), top.toFloat(), null)
  }

  /**
   * The logo of a data URI, in black on white, within two thirds of the paper and LOGO_HEIGHT; null
   * when it cannot be read, or would leave the paper blank (a logo of light colours alone).
   */
  private fun decodeLogo(uri: String, width: Int): Bitmap? {
    val bytes = try {
      Base64.decode(uri.substringAfter("base64,"), Base64.DEFAULT)
    } catch (_: IllegalArgumentException) {
      return null
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    if (options.outWidth <= 0 || options.outHeight <= 0) return null
    options.inJustDecodeBounds = false
    options.inSampleSize = max(1, max(options.outWidth, options.outHeight) / LOGO_PIXELS)
    val source = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
    val scale = min(width * 2f / 3f / source.width, LOGO_HEIGHT.toFloat() / source.height)
    val target = Rect(0, 0, max(1, (source.width * scale).toInt()), max(1, (source.height * scale).toInt()))
    val logo = Bitmap.createBitmap(target.width(), target.height(), Bitmap.Config.ARGB_8888)
    val canvas = Canvas(logo)
    canvas.drawColor(Color.WHITE)
    canvas.drawBitmap(source, null, target, Paint(Paint.FILTER_BITMAP_FLAG))
    return if (toBlackAndWhite(logo, LOGO_BLACK)) logo else null
  }

  private fun pixelsOf(bitmap: Bitmap) = IntArray(bitmap.width * bitmap.height).also {
    bitmap.getPixels(it, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
  }

  /** Each dot of `bitmap` black under the lightness `black`, white from it. Whether one is black. */
  private fun toBlackAndWhite(bitmap: Bitmap, black: Int): Boolean {
    val pixels = pixelsOf(bitmap)
    var any = false
    for (i in pixels.indices) {
      val pixel = pixels[i]
      val lightness = (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
      if (lightness < black) any = true
      pixels[i] = if (lightness < black) Color.BLACK else Color.WHITE
    }
    bitmap.setPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
    return any
  }
}
