package com.siddigz.replog.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import kotlin.math.ceil

// The colours and typefaces of src/ui/theme.ts.
const val TEXT = 0xFFE3E7EB.toInt()
const val ON_RED = 0xFFFBF0EE.toInt()
private const val QUIET = 0xFFA3AEB9.toInt()
private const val BACKGROUND = 0xFF1B2027.toInt()
private const val RED = 0xFFB4433F.toInt()
private const val STEEL = 0xFF7B8793.toInt()
private const val DARK_STEEL = 0xFF5D6873.toInt()

const val TITLE = "BarlowCondensed-Bold"
const val STRONG = "Barlow-SemiBold"
private const val PLAIN = "Barlow-Medium"

private const val MAX_SCALE = 1.3f

/** From this width on, the week and "1 h" are there too. */
const val LARGE = 250f
/** The row of buttons, with the space under it. */
const val BUTTONS = 62f

/** The sizes of the drawing that was approved: 328 x 188 and 156 x 188, without the buttons. */
private const val HEIGHT = 188 - BUTTONS
private const val LARGE_WIDTH = 328f
private const val SMALL_WIDTH = 156f
private const val MOST_LARGER = 1.25f

private const val EDGE = 16f
private const val ABOVE_BUTTONS = 8f
private const val HEAD_TO_BAR = 10f
private const val PLATE = 52f
private const val LOWEST_PLATE = 34f
private const val LOWEST_STACK = 80f
private const val FIRST_PLATE = 50f
private const val PLATE_STEP = 43f
private const val BETWEEN_PLATES = 5f
private const val SLEEVE_END = 14f

/** The parts of the widget that need the fonts of the app, as pictures. All measures are in dp. */
class Drawing(private val ctx: Context) {
  /** The text size of the phone, up to the same limit as in the app. The large number and the plates do not follow it. */
  private val scale = ctx.resources.configuration.fontScale.coerceIn(1f, MAX_SCALE)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
  private lateinit var canvas: Canvas

  /** The height is that of the letters without tails. `gap` is the space above it. */
  private class Line(val text: String, val face: String, val size: Float, val colour: Int = TEXT, val gap: Float = 0f)

  /** A word for a button, as high as the button, so that all of them stand level. */
  fun word(text: String, face: String, size: Float, colour: Int, room: Float): Bitmap {
    val fitted = fit(text, face, size * scale, room)
    val width = ceil(width(text, face, fitted)) + 2
    return bitmap(width, 48f) { line(Line(text, face, fitted, colour), 1f, 24f) }
  }

  /** Whether a word for a button stays about as large as it should be. */
  fun fits(text: String, face: String, size: Float, room: Float): Boolean = fit(text, face, size * scale, room) > size * scale * 0.85f

  /** Everything above the buttons. With a `sharpness` below 1 it has fewer pixels, and is shown as large. */
  fun picture(state: State, width: Float, height: Float, sharpness: Float): Bitmap = bitmap(width, height, sharpness) {
    val isLarge = width >= LARGE
    val larger = minOf(height / HEIGHT, width / if (isLarge) LARGE_WIDTH else SMALL_WIDTH).coerceIn(1f, MOST_LARGER)
    canvas.scale(larger, larger)
    if (isLarge) large(state, width / larger, height / larger) else small(state, width / larger, height / larger)
  }

  private fun large(state: State, width: Float, height: Float) {
    val head = head(state, width - EDGE - 14)
    val room = height - EDGE - head.height - HEAD_TO_BAR - ABOVE_BUTTONS
    if (state.count == null) return head.draw(EDGE, (height + EDGE - ABOVE_BUTTONS) / 2)
    if (room < LOWEST_PLATE) return low(state, width, height)
    val plate = minOf(PLATE, room)
    val top = EDGE + (room - plate) / 2
    head.draw(EDGE, top + head.height / 2)
    bar(state, width, top + head.height + HEAD_TO_BAR + plate / 2, plate)
  }

  private fun small(state: State, width: Float, height: Float) {
    val room = height - 14 - ABOVE_BUTTONS
    val wide = width - EDGE - 14
    val lines = if (state.number == null) title(state, wide) else {
      if (room < LOWEST_STACK) {
        // Beside the number the words would be too small to read, so only the first one stays.
        val size = minOf(54f, room / 0.7f)
        val number = Line("${state.number}", TITLE, fit("${state.number}", TITLE, size, wide / 2))
        line(number, EDGE, 14 + room / 2)
        val left = width(number.text, TITLE, number.size) + 8
        val word = state.words[0].substringBefore(' ')
        return line(Line(word, TITLE, fit(word, TITLE, 24 * scale, wide - left)), EDGE + left, 14 + room / 2)
      }
      val size = fitAll(state.words, TITLE, 19 * scale, wide)
      listOf(Line("${state.number}", TITLE, fit("${state.number}", TITLE, 70f, wide))) +
        state.words.mapIndexed { i, word -> Line(word, TITLE, size, gap = if (i == 0) 13f else size * 0.35f) }
    }
    stack(lines, EDGE, 14 + room / 2, room)
  }

  /** The large one without the bar, where there is no room for it. */
  private fun low(state: State, width: Float, height: Float) {
    val centre = (height + 4) / 2
    val room = height - 18
    val right = count(state, width, centre, room) + 10
    head(state, width - EDGE - 14 - right, room).draw(EDGE, centre)
  }

  private inner class Head(val height: Float, val draw: (left: Float, centre: Float) -> Unit)

  /** The number with the words beside it, on one line where they fit. */
  private fun head(state: State, room: Float, highest: Float = Float.MAX_VALUE): Head {
    if (state.number == null) {
      val whole = state.words.joinToString(" ")
      val size = fit(whole, TITLE, 27 * scale, room)
      val since = state.since?.let { Line(it, PLAIN, 15 * scale, QUIET) }
      val isOneLine = since == null || width(whole, TITLE, size) + 18 + width(since.text, PLAIN, since.size) <= room
      if (!isOneLine) {
        val lines = title(state, room)
        return Head(minOf(highest, height(lines))) { left, centre -> stack(lines, left, centre, highest) }
      }
      return Head(minOf(highest, 38f)) { left, centre ->
        line(Line(whole, TITLE, size), left, centre)
        since?.let { line(it, left + width(whole, TITLE, size) + 18, centre) }
      }
    }
    val number = Line("${state.number}", TITLE, fit("${state.number}", TITLE, minOf(54f, highest / 0.7f), room / 2))
    val numberWidth = width(number.text, TITLE, number.size) + 10
    val whole = state.words.joinToString(" ")
    val size = 22 * scale
    val fitted = fit(whole, TITLE, size, room - numberWidth)
    val lines = if (fitted >= size * 0.9f) listOf(Line(whole, TITLE, fitted)) else {
      val both = fitAll(state.words, TITLE, size, room - numberWidth)
      state.words.mapIndexed { i, word -> Line(word, TITLE, both, gap = if (i == 0) 0f else both * 0.35f) }
    }
    return Head(minOf(highest, maxOf(cap(TITLE, number.size), height(lines)))) { left, centre ->
      line(number, left, centre)
      stack(lines, left + numberWidth, centre, highest)
    }
  }

  /** What stands in place of the number, one under the other. */
  private fun title(state: State, room: Float): List<Line> {
    val size = fitAll(state.words, TITLE, 26 * scale, room)
    val words = state.words.mapIndexed { i, word -> Line(word, TITLE, size, gap = if (i == 0) 0f else size * 0.35f) }
    return words + listOfNotNull(state.since?.let { Line(it, PLAIN, fit(it, PLAIN, 15 * scale, room), QUIET, gap = 12f) })
  }

  /** "2 of 3" with "this week" under it, at the right. Gives its width. */
  private fun count(state: State, width: Float, centre: Float, room: Float): Float {
    val most = width / 4
    val lines = listOf(
      Line(state.count!!, TITLE, fit(state.count, TITLE, 22 * scale, most)),
      Line(state.countWords!!, PLAIN, fit(state.countWords, PLAIN, 14 * scale, most), QUIET, gap = 9f),
    )
    stack(lines, width - EDGE, centre, room, Paint.Align.RIGHT)
    return lines.maxOf { width(it.text, it.face, it.size) }
  }

  /** One end of a bar, from the left edge of the widget, with a plate for each workout of the week. */
  private fun bar(state: State, width: Float, centre: Float, height: Float) {
    val end = width - EDGE - count(state, width, centre, height) - 10
    val plates = state.plates
    val step = minOf(PLATE_STEP, (end - SLEEVE_END - FIRST_PLATE) / plates.size)
    val wide = step - BETWEEN_PLATES
    box(0f, 42f, centre, 8f, 0f, DARK_STEEL)
    box(40f, FIRST_PLATE + plates.size * step + SLEEVE_END, centre, 12f, 4f, DARK_STEEL)
    box(38f, 45f, centre, 24f, 2.5f, STEEL)
    val size = fitAll(plates.filterNotNull(), TITLE, 17 * scale, wide - 4)
    plates.forEachIndexed { i, day ->
      val left = FIRST_PLATE + i * step
      if (day != null) {
        box(left, left + wide, centre, height, 6f, RED)
        line(Line(day, TITLE, size, ON_RED), left + wide / 2, centre, Paint.Align.CENTER)
        return@forEachIndexed
      }
      box(left, left + wide, centre, height, 6f, BACKGROUND)
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 1.6f
      paint.pathEffect = DashPathEffect(floatArrayOf(5f, 4f), 0f)
      box(left + 0.8f, left + wide - 0.8f, centre, height - 1.6f, 5.5f, STEEL)
      paint.style = Paint.Style.FILL
      paint.pathEffect = null
    }
  }

  private fun box(left: Float, right: Float, centre: Float, height: Float, radius: Float, colour: Int) {
    paint.color = colour
    canvas.drawRoundRect(left, centre - height / 2, right, centre + height / 2, radius, radius, paint)
  }

  private fun height(lines: List<Line>): Float = lines.sumOf { (it.gap + cap(it.face, it.size)).toDouble() }.toFloat()

  /** One line under the other around `centre`, smaller where they would be higher than `room`. */
  private fun stack(lines: List<Line>, x: Float, centre: Float, room: Float, align: Paint.Align = Paint.Align.LEFT) {
    val by = minOf(1f, room / height(lines))
    var top = centre - height(lines) * by / 2
    for (one in lines) {
      val high = cap(one.face, one.size) * by
      top += one.gap * by
      line(Line(one.text, one.face, one.size * by, one.colour), x, top + high / 2, align)
      top += high
    }
  }

  private fun line(line: Line, x: Float, centre: Float, align: Paint.Align = Paint.Align.LEFT) {
    // First, since measuring uses the same paint.
    val base = centre + cap(line.face, line.size) / 2
    use(line.face, line.size)
    paint.color = line.colour
    paint.textAlign = align
    canvas.drawText(line.text, x, base, paint)
  }

  private fun fit(text: String, face: String, size: Float, room: Float): Float = fitAll(listOf(text), face, size, room)

  /** The size at which all of them are no wider than `room`, up to `size`. */
  private fun fitAll(texts: List<String>, face: String, size: Float, room: Float): Float =
    size * minOf(1f, room / (texts.maxOfOrNull { width(it, face, size) } ?: 1f))

  private fun width(text: String, face: String, size: Float): Float {
    use(face, size)
    return paint.measureText(text)
  }

  /** How high a capital is. Measured large, since the bounds are whole numbers. */
  private fun cap(face: String, size: Float): Float = size * caps.getOrPut(face) {
    use(face, 1000f)
    Rect().also { paint.getTextBounds("H", 0, 1, it) }.height() / 1000f
  }

  private val caps = mutableMapOf<String, Float>()

  private fun use(face: String, size: Float) {
    paint.typeface = faces.getOrPut(face) { Typeface.createFromAsset(ctx.assets, "fonts/$face.ttf") }
    paint.textSize = size
  }

  private val faces = mutableMapOf<String, Typeface>()

  private fun bitmap(width: Float, height: Float, sharpness: Float = 1f, draw: () -> Unit): Bitmap {
    val metrics = ctx.resources.displayMetrics
    val density = metrics.density * sharpness
    val pixels = { dp: Float -> ceil(dp * density).toInt().coerceAtLeast(1) }
    return Bitmap.createBitmap(metrics, pixels(width), pixels(height), Bitmap.Config.ARGB_8888).also {
      canvas = Canvas(it)
      canvas.scale(density, density)
      draw()
    }
  }
}
