package com.siddigz.replog.rest

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CountTest {
  private val first = Count().started("a", 90_000)!!

  @Test fun `beeps once for a rest`() {
    val over = first.taken(90_000)!!
    assertEquals(Count("a", 0, "a"), over)
    assertNull(over.taken(90_000))
    assertNull(over.started("a", 91_000))
  }

  @Test fun `the end of the rest before does not end the new one`() {
    val second = first.started("b", 180_000)!!
    assertNull(second.taken(90_000))
    assertNull(second.taken(179_000))
    assertEquals("b", second.taken(179_900)!!.doneKey)
  }

  @Test fun `a refused start of the same rest keeps the count`() {
    val again = first.started("a", 89_500)!!
    assertEquals(first, first.refused(again))
  }

  @Test fun `a refused start of another rest ends the count without a beep`() {
    val other = first.started("b", 180_000)!!
    assertEquals(Count("b", 0, ""), first.refused(other))
    assertEquals(0L, Count().refused(first).end)
  }
}
