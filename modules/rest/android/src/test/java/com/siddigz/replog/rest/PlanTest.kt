package com.siddigz.replog.rest

import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

private val ZONE = ZoneId.of("America/New_York")

/** March 2026, in which the 9th is a Monday. Reminders come at 8 pm. */
class PlanTest {
  private fun plan(from: Int, planned: Set<Int>, due: IntRange = 1..31, minute: Int = 1200) = Plan(
    JSONObject().put("days", JSONArray((from..31).map {
      JSONObject().put("date", date(it)).put("minute", minute).put("isPlanned", it in planned).put("isDue", it in due)
    })),
  )

  private fun date(day: Int): String = LocalDate.of(2026, 3, day).toString()
  private fun time(day: Int, hour: Int, minute: Int = 0): Long =
    LocalDateTime.of(2026, 3, day, hour, minute).atZone(ZONE).toInstant().toEpochMilli()
  private fun Plan.plannedDays() = planned().map { it.date.dayOfMonth }

  @Test fun `Not this week works when the newest plan no longer has the day it was asked on`() {
    // The reminder came on the 6th, and then the app was opened.
    val plan = plan(from = 7, planned = setOf(7, 8, 9, 16))
    plan.silence(date(9))
    assertEquals(listOf(9, 16), plan.plannedDays())
  }

  @Test fun `Not this week plans the first due day after it`() {
    val plan = plan(from = 7, planned = setOf(7, 8), due = 11..31)
    plan.silence(date(9))
    assertEquals(listOf(11), plan.plannedDays())
  }

  @Test fun `Tomorrow plans the day after, also when that was not planned`() {
    val plan = plan(from = 9, planned = setOf(15))
    plan.planAfter(date(8))
    assertEquals(listOf(9, 15), plan.plannedDays())
  }

  @Test fun `there is never a second one on a day`() {
    // It came at 5 pm on the 6th. Then the time was changed to 8 pm, or the phone went west.
    val plan = plan(from = 6, planned = setOf(6, 7, 8))
    plan.leaveOut(Shown(shownOn = date(6)), LocalDate.of(2026, 3, 6), ZONE)
    assertEquals(listOf(7, 8), plan.plannedDays())
  }

  @Test fun `one that came while the clock was far ahead does not count`() {
    val plan = plan(from = 6, planned = setOf(6, 7, 8))
    plan.leaveOut(Shown(shownOn = "2027-03-06"), LocalDate.of(2026, 3, 6), ZONE)
    assertEquals(listOf(6, 7, 8), plan.plannedDays())
  }

  @Test fun `Not this week also holds for a plan made just before it`() {
    val plan = plan(from = 6, planned = setOf(6, 7, 8, 15))
    plan.leaveOut(Shown(quietUntil = date(9)), LocalDate.of(2026, 3, 6), ZONE)
    assertEquals(listOf(15), plan.plannedDays())
  }

  @Test fun `Remind in 1 h replaces a daily one from the press until 2 hours after it comes`() {
    fun left(askedAt: Long): List<Int> = plan(from = 6, planned = setOf(6, 7))
      .apply { leaveOut(Shown(askedAt = askedAt, onceAt = askedAt + 3_600_000), LocalDate.of(2026, 3, 6), ZONE) }.plannedDays()
    assertEquals(listOf(6, 7), left(time(6, 16, 59)))
    assertEquals(listOf(7), left(time(6, 17)))
    assertEquals(listOf(7), left(time(6, 19, 30)))
    assertEquals(listOf(7), left(time(6, 20)))
    assertEquals(listOf(6, 7), left(time(6, 20, 1)))
  }

  @Test fun `one that comes ends those before it`() {
    val plan = plan(from = 6, planned = setOf(6, 7, 8))
    assertEquals(date(7), plan.take(date(7))!!.dateText)
    assertEquals(listOf(8), plan.plannedDays())
    assertNull(plan.take(date(7)))
  }
}
