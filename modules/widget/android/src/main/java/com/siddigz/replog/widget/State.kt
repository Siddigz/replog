package com.siddigz.replog.widget

import java.time.DateTimeException
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import kotlin.math.sqrt
import org.json.JSONException
import org.json.JSONObject

/** The WidgetSnapshot of src/view/widget.ts. */
class Snapshot(val days: List<LocalDate>, val goal: Int, val open: Open?) {
  class Open(val since: Long, val until: Long, val place: String?)

  companion object {
    /** Null without one, and for one that is damaged: the app makes a new one as soon as it is opened. */
    fun read(text: String?): Snapshot? = try {
      text?.let(::JSONObject)?.let { json ->
        val days = json.getJSONArray("days")
        val open = if (json.isNull("open")) null else json.getJSONObject("open")
        Snapshot(
          (0 until days.length()).map { LocalDate.parse(days.getString(it)) }, json.getInt("goal"),
          open?.let { Open(it.getLong("since"), it.getLong("until"), if (it.isNull("place")) null else it.getString("place")) },
        ).takeIf { it.goal > 0 }
      }
    } catch (e: JSONException) {
      null
    } catch (e: DateTimeException) {
      null
    }
  }
}

enum class Button { START, CONTINUE, OPEN }

/** What the widget says at one moment, by the rules of `readHome` in src/view/home.ts. */
class State(
  /** The days since the last workout, drawn large. */
  val number: Int?,
  /** On one line, or on two where that is too long. */
  val words: List<String>,
  /** Such as "since 5:42 pm", for a workout in progress. */
  val since: String?,
  /** One for each day trained this week, then null for each that is left of the goal. */
  val plates: List<String?>,
  val count: String?,
  val countWords: String?,
  val button: Button,
  /** The time of the reminder that was asked for with "1 h". */
  val remindAt: String?,
) {
  /** For TalkBack. */
  val about: String = listOfNotNull(
    listOfNotNull(number?.toString(), words.joinToString(" "), since).joinToString(" "),
    count?.let { "$it $countWords" },
  ).joinToString(", ")

  companion object {
    fun of(snapshot: Snapshot?, now: Long, zone: ZoneId, remindAt: Long?): State {
      if (snapshot == null) return State(null, listOf("Open RepLog", "once"), null, emptyList(), null, null, Button.OPEN, null)
      val today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate()
      // Travelling west can leave a workout dated after today, which counts as today.
      val trained = snapshot.days.map { minOf(it, today) }.toSortedSet()
      val monday = today.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY))
      val done = trained.filter { it >= monday }.map { it.dayOfWeek.name }
      val letters = if (maxOf(done.size, snapshot.goal) > 5) 2 else 3
      val open = snapshot.open?.takeIf { now < it.until }
      val number = if (open != null || trained.isEmpty()) null else ChronoUnit.DAYS.between(trained.last(), today).toInt()
      return State(
        number,
        words = when {
          open != null -> listOf(when (open.place) { "gym" -> "At the gym"; "home" -> "At home"; else -> "Workout" })
          number == null -> listOf("No workouts", "yet")
          else -> listOf("${if (number == 1) "day" else "days"} since your", "last workout")
        },
        since = open?.let { "since ${timeText(it.since, zone)}" },
        plates = done.map { it[0] + it.substring(1, letters).lowercase() } + List(maxOf(0, snapshot.goal - done.size)) { null },
        count = "${done.size} of ${snapshot.goal}",
        countWords = if (done.size >= snapshot.goal) "goal reached" else "this week",
        button = if (open != null) Button.CONTINUE else Button.START,
        remindAt = remindAt?.takeIf { it > now }?.let { timeText(it, zone) },
      )
    }

    /** When it has to be drawn again without any change in the app. */
    fun nextChange(snapshot: Snapshot?, now: Long, zone: ZoneId, remindAt: Long?): Long {
      val midnight = Instant.ofEpochMilli(now).atZone(zone).toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
      return listOfNotNull(midnight, snapshot?.open?.until, remindAt).filter { it > now }.min()
    }
  }
}

/** Such as "5:42 pm", as `timeText` in src/view/reminders.ts. */
fun timeText(at: Long, zone: ZoneId): String {
  val time = Instant.ofEpochMilli(at).atZone(zone)
  val minutes = if (time.minute == 0) "" else ":${time.minute.toString().padStart(2, '0')}"
  return "${(time.hour + 11) % 12 + 1}$minutes ${if (time.hour < 12) "am" else "pm"}"
}

/** In dp. What stands in a picture never needs more, so a higher widget has it in the middle. */
const val HIGHEST_PICTURE = 200f

/**
 * How sharp the pictures of one update can be, up to 1. Android refuses an update with more than 6 bytes for each pixel of
 * the screen. That can be the small screen of a phone that folds, so this takes half, and leaves some of it for the words.
 */
fun sharpness(sizes: List<Pair<Float, Float>>, density: Float, screenPixels: Int): Float {
  val needed = sizes.sumOf { (width, height) -> 4.0 * width * minOf(height, HIGHEST_PICTURE) * density * density }
  val words = 4.0 * sizes.size * 200 * 48 * density * density
  val room = maxOf(3.0 * screenPixels - words, 0.5 * screenPixels)
  return if (needed <= room) 1f else maxOf(sqrt(room / needed).toFloat(), 0.01f)
}
