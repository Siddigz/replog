package com.siddigz.replog.widget

import java.time.LocalDateTime
import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

private val NEW_YORK = ZoneId.of("America/New_York")
private const val HOUR = 3_600_000L

private fun at(time: String, zone: ZoneId = NEW_YORK): Long = LocalDateTime.parse(time).atZone(zone).toInstant().toEpochMilli()

/** March 2026, in which the 2nd is a Monday. */
class StateTest {
  private val thursday = at("2026-03-05T18:00")

  private fun json(vararg days: String, goal: Int = 3, open: String = "null") =
    """{"days":[${days.joinToString { "\"$it\"" }}],"goal":$goal,"open":$open}"""

  private fun open(since: Long, until: Long, place: String? = "gym") =
    """{"since":$since,"until":$until,"place":${place?.let { "\"$it\"" }}}"""

  private fun state(json: String, now: Long = thursday, zone: ZoneId = NEW_YORK, remindAt: Long? = null) =
    State.of(Snapshot.read(json), now, zone, remindAt)

  @Test fun `the days since the last workout and those of this week`() {
    val state = state(json("2026-02-27", "2026-03-02", "2026-03-03"))
    assertEquals(2, state.number)
    assertEquals(listOf("days since your", "last workout"), state.words)
    assertEquals(listOf("Mon", "Tue", null), state.plates)
    assertEquals("2 of 3", state.count)
    assertEquals("this week", state.countWords)
    assertEquals(Button.START, state.button)
    assertEquals("2 days since your last workout, 2 of 3 this week", state.about)
  }

  @Test fun `one day is a day, and none are days`() {
    assertEquals("1 day since your last workout, 1 of 3 this week", state(json("2026-03-04")).about)
    assertEquals("0 days since your last workout, 1 of 3 this week", state(json("2026-03-05")).about)
  }

  @Test fun `the goal is reached`() {
    val state = state(json("2026-03-02", "2026-03-03", "2026-03-04", "2026-03-05"))
    assertEquals(listOf("Mon", "Tue", "Wed", "Thu"), state.plates)
    assertEquals("4 of 3", state.count)
    assertEquals("goal reached", state.countWords)
    assertEquals("goal reached", state(json("2026-03-02", goal = 1)).countWords)
  }

  @Test fun `with six or more plates the names have two letters`() {
    assertEquals(listOf("Mo", null, null, null, null, null, null), state(json("2026-03-02", goal = 7)).plates)
    assertEquals(listOf("Mon", null, null, null, null), state(json("2026-03-02", goal = 5)).plates)
  }

  @Test fun `no workouts yet`() {
    val state = state(json())
    assertNull(state.number)
    assertEquals("No workouts yet, 0 of 3 this week", state.about)
    assertEquals(Button.START, state.button)
  }

  @Test fun `it goes on by itself while the app is closed`() {
    val snapshot = json("2026-03-02", "2026-03-05")
    assertEquals("1 of 3", state(json("2026-03-05"), at("2026-03-08T23:59")).count)
    assertEquals(3, state(snapshot, at("2026-03-08T23:59")).number)
    // Monday, after the night in which the clock went forward.
    assertEquals(4, state(snapshot, at("2026-03-09T00:00")).number)
    assertEquals("0 of 3", state(snapshot, at("2026-03-09T00:00")).count)
    assertEquals(120, state(snapshot, at("2026-07-03T12:00")).number)
  }

  @Test fun `after travelling west, a workout dated tomorrow is one of today`() {
    val state = state(json("2026-02-24", "2026-03-02"), at("2026-03-02T01:00"), ZoneId.of("America/Los_Angeles"))
    assertEquals(0, state.number)
    assertEquals(listOf("Tue", "Sun", null), state.plates)
  }

  @Test fun `a workout in progress, until 2 hours after its last set`() {
    val since = at("2026-03-05T17:42")
    val snapshot = json("2026-03-02", "2026-03-05", open = open(since, thursday + HOUR))
    val state = state(snapshot)
    assertEquals(listOf("At the gym"), state.words)
    assertEquals("since 5:42 pm", state.since)
    assertNull(state.number)
    assertEquals(Button.CONTINUE, state.button)
    assertEquals("At the gym since 5:42 pm, 2 of 3 this week", state.about)
    val later = state(snapshot, thursday + HOUR)
    assertEquals(0, later.number)
    assertNull(later.since)
    assertEquals(Button.START, later.button)
  }

  @Test fun `where the workout is`() {
    fun words(place: String?) = state(json(open = open(thursday, thursday + HOUR, place))).words
    assertEquals(listOf("At home"), words("home"))
    assertEquals(listOf("Workout"), words(null))
  }

  @Test fun `the time of a reminder, until it comes`() {
    assertEquals("6:42 pm", state(json(), remindAt = at("2026-03-05T18:42")).remindAt)
    assertNull(state(json(), remindAt = thursday).remindAt)
    assertNull(state(json()).remindAt)
  }

  @Test fun `times as in the app`() {
    assertEquals(listOf("12 am", "9:05 am", "12:30 pm", "11 pm"),
      listOf("00:00", "09:05", "12:30", "23:00").map { timeText(at("2026-03-05T$it"), NEW_YORK) })
  }

  @Test fun `without a snapshot it asks to open the app`() {
    val state = State.of(null, thursday, NEW_YORK, null)
    assertEquals("Open RepLog once", state.about)
    assertEquals(Button.OPEN, state.button)
    assertEquals(emptyList<String>(), state.plates)
  }

  @Test fun `a damaged snapshot is none`() {
    assertNotNull(Snapshot.read(json("2026-03-02", open = open(1, 2))))
    for (text in listOf(null, "", "{", "[]", "{}", json("2 March"), json(goal = 0), json(open = "{}"), json().dropLast(8))) {
      assertNull(text, Snapshot.read(text))
    }
  }

  private fun next(json: String?, now: Long, zone: ZoneId = NEW_YORK, remindAt: Long? = null) = State.nextChange(Snapshot.read(json), now, zone, remindAt)

  @Test fun `it changes at midnight on the clock of the phone`() {
    assertEquals(at("2026-03-06T00:00"), next(json(), thursday))
    assertEquals(at("2026-03-06T00:00"), next(null, thursday))
    // A day of 23 hours.
    assertEquals(23 * HOUR, next(json(), at("2026-03-08T00:00")) - at("2026-03-08T00:00"))
    val london = ZoneId.of("Europe/London")
    assertEquals(at("2026-03-06T00:00", london), next(json(), thursday, london))
    // Here the clock skips midnight itself.
    val beirut = ZoneId.of("Asia/Beirut")
    assertEquals(at("2026-03-29T01:00", beirut), next(json(), at("2026-03-28T20:00", beirut), beirut))
  }

  @Test fun `it changes when the workout runs out or the reminder comes, if that is sooner`() {
    val snapshot = json(open = open(thursday, thursday + 2 * HOUR))
    assertEquals(thursday + 2 * HOUR, next(snapshot, thursday))
    assertEquals(thursday + HOUR, next(snapshot, thursday, remindAt = thursday + HOUR))
    assertEquals(at("2026-03-06T00:00"), next(snapshot, thursday + 2 * HOUR, remindAt = thursday))
    assertEquals(at("2026-03-06T00:00"), next(json(open = open(thursday, thursday + 9 * HOUR)), thursday))
  }
}
