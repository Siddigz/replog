package com.siddigz.trace

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class LinesTest {
  @get:Rule val folder = TemporaryFolder()

  private fun file() = File(folder.root, "trace.txt")

  @Test fun `keeps the last ones, also for the next start`() {
    val lines = Lines(file(), 10)
    (1..9).forEach { lines.add("line $it") }
    assertEquals(9, Lines(file(), 10).read().size)
    val later = Lines(file(), 10)
    (10..1005).forEach { later.add("line $it") }
    val left = Lines(file(), 10).read()
    assertTrue(left.size in 10 until 20)
    assertEquals("line 1005", left.last())
    assertEquals("line ${1005 - left.size + 1}", left.first())
  }

  @Test fun `writes one line at a time, and no long one`() {
    val lines = Lines(file(), 10)
    lines.add("one\ntwo")
    lines.add("x".repeat(5000))
    assertEquals(listOf("one two", "x".repeat(200)), lines.read())
  }
}
