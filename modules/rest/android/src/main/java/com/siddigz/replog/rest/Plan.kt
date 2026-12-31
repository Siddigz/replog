package com.siddigz.replog.rest

import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeParseException
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

private const val HOUR = 3_600_000L

/** What came or was asked for, which the app does not know when it makes a plan. */
class Shown(
  /** The day of the last daily reminder. */
  val shownOn: String? = null,
  /** From "Not this week". */
  val quietUntil: String? = null,
  /** When "Remind in 1 h" was last pressed, and when it comes. */
  val askedAt: Long = 0,
  val onceAt: Long = 0,
)

class PlanDay(val json: JSONObject) {
  val dateText: String get() = json.getString("date")
  val date: LocalDate get() = LocalDate.parse(dateText)
  val isDue: Boolean get() = json.getBoolean("isDue")
  var isPlanned: Boolean
    get() = json.getBoolean("isPlanned")
    set(value) { json.put("isPlanned", value) }

  fun time(zone: ZoneId): Long = date.atStartOfDay().plusMinutes(json.getLong("minute")).atZone(zone).toInstant().toEpochMilli()
}

/** The plan from src/view/reminders.ts. Its dates compare as text. */
class Plan(val json: JSONObject) {
  private val days = (json.optJSONArray("days") ?: JSONArray()).let { list ->
    (0 until list.length()).map { PlanDay(list.getJSONObject(it)) }
  }

  fun planned(): List<PlanDay> = days.filter { it.isPlanned }

  /** The planned day, once. Any before it did not come, and there is no use in showing them after it. */
  fun take(date: String): PlanDay? {
    val day = planned().firstOrNull { it.dateText == date } ?: return null
    unplan { it.dateText <= date }
    return day
  }

  /** "Not this week". */
  fun silence(until: String) {
    unplan { it.dateText < until }
    days.firstOrNull { it.dateText >= until && it.isDue }?.isPlanned = true
  }

  /** "Ask tomorrow". */
  fun planAfter(date: String) {
    days.firstOrNull { it.dateText > date }?.isPlanned = true
  }

  /** What must not come after all. */
  fun leaveOut(shown: Shown, today: LocalDate, zone: ZoneId) {
    // Travelling west can put it a day ahead. Further ahead, the clock was wrong when it came.
    shown.shownOn?.takeIf { it <= today.plusDays(1).toString() }?.let { last -> unplan { it.dateText <= last } }
    shown.quietUntil?.let { until -> unplan { it.dateText < until } }
    unplan { it.time(zone) in shown.askedAt..shown.onceAt + 2 * HOUR }
  }

  companion object {
    /**
     * A plan from the disk with all that is read from it later, or null. One that an older version of the app wrote, or
     * that is damaged, must not stop the app in the background. The app makes a new one as soon as it is opened.
     */
    fun read(text: String?): Plan? = readOrNull(text) { json ->
      Plan(json).apply {
        days.forEach {
          it.date
          it.isDue
          it.isPlanned
          it.json.getLong("minute")
          it.json.getBoolean("isEvening")
          LocalDate.parse(it.json.getString("quietUntil"))
          checkText(it.json)
        }
        checkText(json.getJSONObject("once"))
      }
    }

    /** What "Remind in 1 h" asked for, or null. */
    fun readOnce(text: String?): JSONObject? = readOrNull(text) { json ->
      json.getLong("at")
      json.getLong("askedAt")
      json.also(::checkText)
    }

    private fun checkText(json: JSONObject) {
      json.getString("title")
      json.getString("text")
    }

    private fun <T> readOrNull(text: String?, read: (JSONObject) -> T): T? = try {
      text?.let { read(JSONObject(it)) }
    } catch (e: JSONException) {
      null
    } catch (e: DateTimeParseException) {
      null
    }
  }

  private fun unplan(which: (PlanDay) -> Boolean) = days.filter(which).forEach { it.isPlanned = false }
}
