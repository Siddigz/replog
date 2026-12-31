package com.siddigz.replog.widget

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PicturesTest {
  private val phone = 1080 * 2340
  private val large = 328f to 158f

  private fun bytes(sizes: List<Pair<Float, Float>>, density: Float, sharpness: Float) =
    sizes.sumOf { (width, height) -> 4.0 * width * minOf(height, HIGHEST_PICTURE) * density * density * sharpness * sharpness }

  @Test fun `are sharp upright and on its side, also on a phone that folds`() {
    assertEquals(1f, sharpness(listOf(large, 600f to 90f), 2.8f, phone))
    assertEquals(1f, sharpness(listOf(large, 600f to 90f, 380f to 200f, 700f to 200f), 2.6f, 1812 * 2176))
  }

  @Test fun `a high widget does not make them higher`() {
    assertEquals(sharpness(listOf(328f to HIGHEST_PICTURE), 3f, phone), sharpness(listOf(328f to 900f), 3f, phone))
  }

  /** It is 6 bytes for each pixel of the screen, which can be the small one of a phone that folds. */
  @Test fun `all of them stay under what Android allows, however many and large`() {
    for (sizes in listOf(List(16) { 800f to 700f }, listOf(100_000f to 500f), List(16) { 156f to 126f })) {
      for (density in listOf(1f, 2.6f, 4f)) {
        val sharpness = sharpness(sizes, density, phone)
        assertTrue(sharpness > 0f)
        assertTrue(bytes(sizes, density, sharpness) < 3.0 * phone)
      }
    }
  }

  @Test fun `without any size or screen nothing is divided by zero`() {
    assertEquals(1f, sharpness(emptyList(), 3f, phone))
    assertTrue(sharpness(listOf(large), 3f, 0) > 0f)
  }
}
