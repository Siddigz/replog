package com.siddigz.labels

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.res.AssetManager
import android.graphics.Bitmap
import android.graphics.Color
import androidx.core.graphics.scale
import java.nio.FloatBuffer
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin

/** `left`, `right` and `y`, its middle, are turned so that the label is level. */
class ReadLine(val text: String, val left: Double, val right: Double, val y: Double, val height: Double)

/** A turned rectangle with text: its middle, its sides, and the direction in which the text runs. */
private class Box(val x: Double, val y: Double, val width: Double, val height: Double, val angle: Double) {
  /** The same rectangle, with text that runs as near to this direction as its sides allow. */
  fun along(direction: Double): Box {
    val quarters = ((direction - angle) / (PI / 2)).roundToInt()
    val isTurned = quarters % 2 != 0
    return Box(x, y, if (isTurned) height else width, if (isTurned) width else height, angle + quarters * PI / 2)
  }
}

private class Text(val text: String, val sure: Float)

/** Reads text with the two models of PP-OCRv6 tiny. The numbers are those that the models come with. */
class LabelReader(assets: AssetManager) : AutoCloseable {
  private val environment = OrtEnvironment.getEnvironment()
  // The first one stands for no letter, and the last one is a space.
  private val letters = listOf("") + assets.open("labels/letters.txt").bufferedReader().use { it.readText() }.split("\n") + " "
  private val finder = session(assets, "find.onnx")
  private val reader = try {
    session(assets, "read.onnx")
  } catch (error: Throwable) {
    finder.close()
    throw error
  }

  private fun session(assets: AssetManager, name: String): OrtSession =
    environment.createSession(assets.open("labels/$name").use { it.readBytes() })

  override fun close() {
    finder.close()
    reader.close()
  }

  fun read(photo: Bitmap): List<ReadLine> {
    val boxes = findText(photo).sortedByDescending { it.height }.take(MOST_BOXES)
    if (boxes.isEmpty()) return emptyList()
    val pixels = IntArray(photo.width * photo.height)
    photo.getPixels(pixels, 0, photo.width, 0, 0, photo.width, photo.height)
    val read = { box: Box -> readLine(pixels, photo.width, photo.height, box) }

    // The longest texts show how the label is turned, and reading them both ways shows whether it is upside down.
    val longest = boxes.sortedByDescending { it.width }.take(3)
    val level = longest.first().angle
    val sure = { direction: Double -> longest.sumOf { read(it.along(direction)).sure.toDouble() } }
    val turned = if (sure(level) >= sure(level + PI)) level else level + PI

    return boxes.map { it.along(turned) }.mapNotNull { box ->
      val line = read(box)
      if (line.text.isEmpty() || line.sure < IS_SURE) return@mapNotNull null
      val middle = box.x * cos(turned) + box.y * sin(turned)
      ReadLine(line.text, middle - box.width / 2, middle + box.width / 2, box.y * cos(turned) - box.x * sin(turned), box.height)
    }.sortedBy { it.y }
  }

  private fun <T> run(session: OrtSession, values: FloatArray, height: Int, width: Int, use: (OnnxTensor) -> T): T {
    val shape = longArrayOf(1, 3, height.toLong(), width.toLong())
    return OnnxTensor.createTensor(environment, FloatBuffer.wrap(values), shape).use { input ->
      session.run(mapOf(session.inputNames.first() to input)).use { use(it.get(0) as OnnxTensor) }
    }
  }

  private fun findText(photo: Bitmap): List<Box> {
    val scale = FIND_SIDE.toDouble() / max(photo.width, photo.height)
    // The model needs sides that are a multiple of 32.
    val width = max(1, (photo.width * scale / 32).roundToInt()) * 32
    val height = max(1, (photo.height * scale / 32).roundToInt()) * 32
    val pixels = IntArray(width * height)
    photo.scale(width, height).getPixels(pixels, 0, width, 0, 0, width, height)
    val values = FloatArray(3 * pixels.size)
    for (at in pixels.indices) {
      values[at] = (Color.blue(pixels[at]) / 255f - 0.485f) / 0.229f
      values[at + pixels.size] = (Color.green(pixels[at]) / 255f - 0.456f) / 0.224f
      values[at + 2 * pixels.size] = (Color.red(pixels[at]) / 255f - 0.406f) / 0.225f
    }
    val chance = run(finder, values, height, width) { output -> FloatArray(pixels.size).also { output.floatBuffer.get(it) } }

    val boxes = mutableListOf<Box>()
    val seen = BooleanArray(chance.size)
    val spot = IntArray(chance.size)
    for (start in chance.indices) {
      if (seen[start] || chance[start] <= IS_TEXT) continue
      // Everything that hangs together with it.
      var count = 0
      spot[count++] = start
      seen[start] = true
      var next = 0
      var sum = 0.0
      while (next < count) {
        val at = spot[next++]
        sum += chance[at]
        for (y in max(0, at / width - 1)..min(height - 1, at / width + 1)) for (x in max(0, at % width - 1)..min(width - 1, at % width + 1)) {
          val other = y * width + x
          if (seen[other] || chance[other] <= IS_TEXT) continue
          seen[other] = true
          spot[count++] = other
        }
      }
      if (count < SMALLEST || sum / count < IS_BOX) continue
      boxes += around(spot, count, width, photo.width.toDouble() / width, photo.height.toDouble() / height)
    }
    return boxes
  }

  /** The smallest rectangle around the spots, a little wider since the model marks only the middle of the text. */
  private fun around(spots: IntArray, count: Int, width: Int, scaleX: Double, scaleY: Double): Box {
    // The ends of each row are enough.
    val left = HashMap<Int, Int>()
    val right = HashMap<Int, Int>()
    for (i in 0 until count) {
      val x = spots[i] % width
      val y = spots[i] / width
      left[y] = min(left[y] ?: x, x)
      right[y] = max(right[y] ?: x, x)
    }
    val points = left.map { (y, x) -> x * scaleX to y * scaleY } + right.map { (y, x) -> (x + 1) * scaleX to y * scaleY } +
      left.map { (y, x) -> x * scaleX to (y + 1) * scaleY } + right.map { (y, x) -> (x + 1) * scaleX to (y + 1) * scaleY }

    var best: Box? = null
    for (degrees in -45 until 45) {
      val angle = degrees * PI / 180
      val along = points.map { (x, y) -> x * cos(angle) + y * sin(angle) }
      val across = points.map { (x, y) -> y * cos(angle) - x * sin(angle) }
      val boxWidth = along.max() - along.min()
      val boxHeight = across.max() - across.min()
      if (best != null && boxWidth * boxHeight >= best.width * best.height) continue
      val u = (along.max() + along.min()) / 2
      val v = (across.max() + across.min()) / 2
      best = Box(u * cos(angle) - v * sin(angle), u * sin(angle) + v * cos(angle), boxWidth, boxHeight, angle)
    }
    val (x, y) = best!!.x to best.y
    // Text that is higher than wide runs along the other side.
    val stands = best.height > best.width * 1.5
    val boxWidth = if (stands) best.height else best.width
    val boxHeight = if (stands) best.width else best.height
    val angle = if (!stands) best.angle else if (best.angle < 0) best.angle + PI / 2 else best.angle - PI / 2
    val more = boxWidth * boxHeight * WIDEN / (boxWidth + boxHeight)
    return Box(x, y, boxWidth + more, boxHeight + more, angle)
  }

  private fun readLine(pixels: IntArray, photoWidth: Int, photoHeight: Int, box: Box): Text {
    val width = (LINE * box.width / box.height).roundToInt().coerceIn(16, LONGEST)
    val stepX = box.width / width
    val stepY = box.height / LINE
    // Large text is made smaller by taking the average of more pixels.
    val more = ceil(max(stepX, stepY)).toInt().coerceIn(1, 8)
    val values = FloatArray(3 * LINE * width)
    for (row in 0 until LINE) for (column in 0 until width) {
      var red = 0
      var green = 0
      var blue = 0
      for (i in 0 until more) for (j in 0 until more) {
        val along = (column + (j + 0.5) / more) * stepX - box.width / 2
        val across = (row + (i + 0.5) / more) * stepY - box.height / 2
        val x = (box.x + along * cos(box.angle) - across * sin(box.angle)).toInt().coerceIn(0, photoWidth - 1)
        val y = (box.y + along * sin(box.angle) + across * cos(box.angle)).toInt().coerceIn(0, photoHeight - 1)
        val pixel = pixels[y * photoWidth + x]
        red += Color.red(pixel)
        green += Color.green(pixel)
        blue += Color.blue(pixel)
      }
      val at = row * width + column
      val all = more * more * 127.5f
      values[at] = blue / all - 1
      values[at + LINE * width] = green / all - 1
      values[at + 2 * LINE * width] = red / all - 1
    }
    return run(reader, values, LINE, width) { output ->
      val (steps, choices) = output.info.shape.let { it[1].toInt() to it[2].toInt() }
      val chance = FloatArray(steps * choices).also { output.floatBuffer.get(it) }
      val text = StringBuilder()
      var sure = 0f
      var count = 0
      var before = 0
      for (step in 0 until steps) {
        var most = 0
        for (choice in 1 until choices) if (chance[step * choices + choice] > chance[step * choices + most]) most = choice
        if (most != 0 && most != before) {
          text.append(letters[most])
          sure += chance[step * choices + most]
          count++
        }
        before = most
      }
      Text(text.toString().trim(), if (count > 0) sure / count else 0f)
    }
  }

  private companion object {
    const val FIND_SIDE = 960
    const val IS_TEXT = 0.2f
    const val IS_BOX = 0.4
    const val WIDEN = 1.4
    const val SMALLEST = 20
    const val MOST_BOXES = 40
    const val LINE = 48
    const val LONGEST = 1600
    const val IS_SURE = 0.5f
  }
}
