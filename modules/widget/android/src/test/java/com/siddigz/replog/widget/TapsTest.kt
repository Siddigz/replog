package com.siddigz.replog.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TapsTest {
  private fun counts(what: String? = Taps.START, secret: String? = "ours", number: Int = 8, own: String? = "ours", last: Int = 7) =
    Taps.counts(what, secret, number, own, last)

  @Test fun `the next tap of the widget counts`() {
    assertTrue(counts())
    assertTrue(counts(what = Taps.REMIND))
  }

  @Test fun `the same tap does not count again, nor an earlier one`() {
    assertFalse(counts(number = 7))
    assertFalse(counts(number = 1))
  }

  @Test fun `a number further on does not count, as it would block all taps before it`() {
    assertFalse(counts(number = 9))
    assertFalse(counts(number = Int.MAX_VALUE))
  }

  @Test fun `a tap without the secret does not count, also before there is one`() {
    assertFalse(counts(secret = null))
    assertFalse(counts(secret = "theirs"))
    assertFalse(counts(secret = null, own = null))
  }

  @Test fun `nor does one for something else`() {
    assertFalse(counts(what = null))
    assertFalse(counts(what = "erase"))
  }

  @Test fun `each secret is another one, and long`() {
    val some = List(20) { Taps.newSecret() }.toSet()
    assertEquals(20, some.size)
    assertTrue(some.all { it.length == 32 })
  }
}
