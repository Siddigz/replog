package com.siddigz.trace

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.View
import android.view.WindowManager
import android.view.inspector.WindowInspector
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

private const val KEEP = 400
private const val EVERY = 1000L
private val TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss.SSS")

/** Writes and watches on a thread of its own, so that no tap waits for it. A log that fails must never stop the app. */
object Trace {
  private val own = Handler(HandlerThread("trace").apply { start() }.looper)
  private val main = Handler(Looper.getMainLooper())
  private val watch = Watch()
  private var lines: Lines? = null
  private var isAsking = false
  private var isStarted = false

  fun start(ctx: Context) {
    if (isStarted) return
    isStarted = true
    quietly {
      lines = Lines(File(ctx.filesDir, "trace.txt"), KEEP)
      val back = if (Settings.Secure.getInt(ctx.contentResolver, "navigation_mode", 0) == 2) "swipe" else "button"
      val version = ctx.packageManager.getPackageInfo(ctx.packageName, 0).longVersionCode
      lastEnd(ctx)?.let { write(it, System.currentTimeMillis()) }
      write("started, version $version, Android ${Build.VERSION.RELEASE}, back by $back", System.currentTimeMillis())
    }
  }

  fun note(line: String) {
    val at = System.currentTimeMillis()
    quietly { write(line, at) }
  }

  fun show(inFront: Boolean) {
    note(if (inFront) "to the front" else "away")
    quietly {
      watch.show(inFront, SystemClock.uptimeMillis())
      own.removeCallbacks(look)
      if (inFront) own.postDelayed(look, EVERY)
    }
  }

  fun alive(sheets: Int) = quietly { watch.scriptMoves(sheets, SystemClock.uptimeMillis()) }

  /** After all that was noted before. */
  fun read(done: (List<String>) -> Unit) {
    own.post { done(runCatching { lines?.read() }.getOrNull() ?: emptyList()) }
  }

  private val look = object : Runnable {
    override fun run() {
      quietly { watch.look(SystemClock.uptimeMillis()).forEach { write(it, System.currentTimeMillis()) } }
      if (!isAsking) {
        isAsking = true
        main.post {
          val windows = runCatching { sheetWindows() }.getOrDefault(0)
          own.post {
            isAsking = false
            watch.mainMoves(windows, SystemClock.uptimeMillis())
          }
        }
      }
      own.postDelayed(this, EVERY)
    }
  }

  /** Each sheet has a window above that of the app. Menus and the like are of another type. */
  private fun sheetWindows(): Int = WindowInspector.getGlobalWindowViews().count {
    it.visibility == View.VISIBLE && (it.layoutParams as? WindowManager.LayoutParams)?.type == WindowManager.LayoutParams.TYPE_APPLICATION
  }

  /** Only on the own thread. */
  private fun write(line: String, at: Long) {
    lines?.add("${TIME.format(Instant.ofEpochMilli(at).atZone(ZoneId.systemDefault()))} $line")
  }

  private fun quietly(work: () -> Unit) {
    own.post { runCatching(work) }
  }

  /** How Android says that the app ended the last time. */
  private fun lastEnd(ctx: Context): String? {
    val end = ctx.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(null, 0, 1).firstOrNull() ?: return null
    val why = when (end.reason) {
      ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "it crashed"
      ApplicationExitInfo.REASON_ANR -> "it did not answer"
      ApplicationExitInfo.REASON_LOW_MEMORY -> "the phone needed memory"
      ApplicationExitInfo.REASON_USER_REQUESTED -> "closed by the owner"
      ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "it was updated"
      else -> "reason ${end.reason}"
    }
    return "ended before this at ${TIME.format(Instant.ofEpochMilli(end.timestamp).atZone(ZoneId.systemDefault()))}: $why"
  }
}
