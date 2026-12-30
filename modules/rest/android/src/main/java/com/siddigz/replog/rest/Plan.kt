package com.siddigz.replog.rest

import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONArray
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

  /** "Tomorrow". */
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

  private fun unplan(which: (PlanDay) -> Boolean) = days.filter(which).forEach { it.isPlanned = false }
}
