package com.siddigz.trace

import org.junit.Assert.assertEquals
import org.junit.Test

class WatchTest {
  private val watch = Watch()

  /** Looks every second, as the app does. Gives the second beside each line. */
  private fun run(seconds: IntRange, main: Boolean = true, script: Boolean = true, windows: Int = 0, sheets: Int = 0): List<String> =
    seconds.flatMap { second ->
      val now = second * 1000L
      if (main) watch.mainMoves(windows, now)
      if (script) watch.scriptMoves(sheets, now)
      watch.look(now).map { "$second $it" }
    }

  @Test fun `says nothing while all moves`() {
    watch.show(true, 0)
    assertEquals(emptyList<String>(), run(1..100, windows = 1, sheets = 1))
  }

  @Test fun `says once that the main thread stands still, and when it moves again`() {
    watch.show(true, 0)
    run(1..5)
    assertEquals(listOf("8 main thread stands still"), run(6..20, main = false))
    assertEquals(listOf("21 main thread moves again after 16 s"), run(21..30))
  }

  @Test fun `says that of the script, once it has started`() {
    watch.show(true, 0)
    assertEquals(emptyList<String>(), run(1..9, script = false))
    run(10..11)
    assertEquals(listOf("14 JavaScript stands still"), run(12..40, script = false))
  }

  @Test fun `says that a window stays without its sheet`() {
    watch.show(true, 0)
    run(1..5, windows = 1, sheets = 1)
    // Closing takes a moment.
    assertEquals(emptyList<String>(), run(6..7, windows = 1, sheets = 0))
    assertEquals(emptyList<String>(), run(8..9))
    assertEquals(listOf("13 a window stays without its sheet, and catches every tap"), run(10..20, windows = 1, sheets = 0))
    assertEquals(listOf("21 that window is gone after 11 s"), run(21..22))
    // Under a sheet that is open too.
    assertEquals(listOf("33 a window stays without its sheet, and catches every tap"), run(30..40, windows = 2, sheets = 1))
  }

  @Test fun `blames no window while the count of the sheets is old`() {
    watch.show(true, 0)
    run(1..5)
    // The sheet that opened just before is not counted yet.
    assertEquals(listOf("8 JavaScript stands still"), run(6..12, script = false, windows = 1))
    assertEquals(listOf("13 JavaScript moves again after 8 s"), run(13..20, windows = 1, sheets = 1))
  }

  @Test fun `says when it was left in the middle of it`() {
    watch.show(true, 0)
    run(1..5)
    run(6..12, script = false)
    assertEquals(listOf("JavaScript stands still, and the app was left after 8 s"), watch.show(false, 13_500))
    watch.show(true, 20_000)
    assertEquals(emptyList<String>(), run(21..30))
    // Too short to have been noted.
    run(31..32, script = false)
    assertEquals(emptyList<String>(), watch.show(false, 33_000))
  }

  @Test fun `says that the script never started`() {
    watch.show(true, 0)
    assertEquals(listOf("10 JavaScript has not started"), run(1..15, script = false))
    assertEquals(listOf("16 JavaScript starts after 16 s"), run(16..20))
  }

  @Test fun `waits while the app is away, however long`() {
    watch.show(true, 0)
    run(1..5)
    watch.show(false, 5000)
    assertEquals(emptyList<String>(), run(6..60, main = false, script = false))
    watch.show(true, 100_000)
    assertEquals(emptyList<String>(), run(101..110))
  }
}
