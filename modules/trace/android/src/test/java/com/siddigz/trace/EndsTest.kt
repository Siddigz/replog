package com.siddigz.trace

import android.app.ApplicationExitInfo.REASON_CRASH
import android.app.ApplicationExitInfo.REASON_OTHER
import android.app.ApplicationExitInfo.REASON_USER_REQUESTED
import org.junit.Assert.assertEquals
import org.junit.Test

class EndsTest {
  @Test fun `gives all since the last start, oldest first`() {
    // Android gives the newest first. A reminder can start the app without its screen after a crash.
    val ends = listOf(End(900, REASON_OTHER, false), End(700, REASON_CRASH, true), End(500, REASON_USER_REQUESTED, true))
    assertEquals(listOf(700L, 900L), endsSince(ends, 600).map { it.at })
    assertEquals(emptyList<End>(), endsSince(ends, 900))
  }

  @Test fun `says why, and whether it was on screen`() {
    assertEquals("it crashed, in front", End(700, REASON_CRASH, true).text())
    assertEquals("reason 13, in the background", End(900, REASON_OTHER, false).text())
  }
}
