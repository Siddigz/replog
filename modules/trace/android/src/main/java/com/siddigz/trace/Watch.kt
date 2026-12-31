package com.siddigz.trace

private const val STILL = 3000L

/** Older than this, what the script or the main thread said last can be wrong by now. */
private const val FRESH = 1500L

/** Something that should not last. It says so once, and once more when it is over. */
private class Lasting(private val starts: String, private val ends: String) {
  private var since: Long? = null
  private var isSaid = false

  fun look(isSo: Boolean, from: Long, now: Long): String? {
    if (!isSo) {
      val began = since
      val wasSaid = isSaid
      clear()
      return if (wasSaid && began != null) "$ends after ${(now - began) / 1000} s" else null
    }
    val began = since ?: from.also { since = it }
    if (isSaid || now - began < STILL) return null
    isSaid = true
    return starts
  }

  fun clear() {
    since = null
    isSaid = false
  }
}

/** Notices by itself that the app is frozen. All times are in milliseconds since the phone started. */
class Watch {
  private val main = Lasting("main thread stands still", "main thread moves again")
  private val script = Lasting("JavaScript stands still", "JavaScript moves again")
  private val left = Lasting("a window stays without its sheet, and catches every tap", "that window is gone")
  private var isInFront = false
  private var mainAt = 0L
  // Null until the script has started.
  private var scriptAt: Long? = null
  private var sheets = 0
  private var windows = 0

  /** Away from the front nothing has to move. */
  fun show(inFront: Boolean, now: Long) {
    isInFront = inFront
    mainAt = now
    if (scriptAt != null) scriptAt = now
    listOf(main, script, left).forEach { it.clear() }
  }

  /** From the main thread, with how many windows of sheets there are. */
  fun mainMoves(windows: Int, now: Long) {
    mainAt = now
    this.windows = windows
  }

  fun scriptMoves(sheets: Int, now: Long) {
    scriptAt = now
    this.sheets = sheets
  }

  /** To call every second. Gives what there is to note. */
  fun look(now: Long): List<String> {
    if (!isInFront) return emptyList()
    val script = scriptAt ?: now
    return listOfNotNull(
      main.look(now - mainAt >= STILL, mainAt, now),
      this.script.look(now - script >= STILL, script, now),
      if (now - mainAt <= FRESH && now - script <= FRESH) left.look(windows > sheets, now, now) else null,
    )
  }
}
