package com.siddigz.replog.rest

/** An alarm may come this much too soon. A rest that ends later than that is another one. */
private const val EARLY = 200L

/**
 * What decides when to beep. [end] is on the clock that counts since the phone started, and 0 when nothing is counted.
 * [doneKey] is the last rest that has beeped.
 */
data class Count(val key: String = "", val end: Long = 0, val doneKey: String = "") {
  companion object {
    /**
     * The one on the disk, whatever an older version of the app wrote there. [end] is on the clock that starts again
     * with the phone, so it only counts while [boot], how often the phone was started, is the same.
     */
    fun read(saved: Map<String, *>, boot: Int): Count = Count(
      saved["key"] as? String ?: "",
      if (saved["boot"] == boot) saved["end"] as? Long ?: 0 else 0,
      saved["doneKey"] as? String ?: "",
    )
  }

  /** Null when that rest has beeped already. */
  fun started(key: String, end: Long): Count? = if (key == doneKey) null else copy(key = key, end = end)

  /** Null when there is nothing to beep for now: a new rest may have started just as the one before it ended. */
  fun taken(now: Long): Count? = if (end == 0L || end > now + EARLY) null else copy(end = 0, doneKey = key)

  /** After Android refused to start the service for [next]: the same rest is still counted as before, another one is not. */
  fun refused(next: Count): Count = if (key == next.key) this else next.copy(end = 0)
}
