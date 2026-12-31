package com.siddigz.replog.widget

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

private const val WHAT = "com.siddigz.replog.widget.WHAT"
private const val NUMBER = "com.siddigz.replog.widget.NUMBER"

/**
 * Remembers which button of the widget opened the app until the app asks, which can be a while after. Android can give the
 * intent of a tap again, such as when the app is opened from the recent ones much later. So each has a number, which counts
 * once.
 */
object Taps {
  const val START = "start"
  const val REMIND = "remind"

  private var waiting: String? = null
  @Volatile var listener: (() -> Unit)? = null

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)

  /** Opens the app, to do [what] if that is not null. */
  fun open(ctx: Context, what: String?): PendingIntent {
    val intent = Intent()
      .setClassName(ctx.packageName, "${ctx.packageName}.MainActivity")
      // Android tells the intents of the buttons apart by this, and not by what is in them.
      .setAction("com.siddigz.replog.widget.${what ?: "open"}")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(WHAT, what)
      .putExtra(NUMBER, prefs(ctx).getInt("lastTap", 0) + 1)
    return PendingIntent.getActivity(ctx, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  fun note(ctx: Context, intent: Intent?) {
    val what = intent?.getStringExtra(WHAT) ?: return
    val number = intent.getIntExtra(NUMBER, 0)
    synchronized(this) {
      if (number <= prefs(ctx).getInt("lastTap", 0)) return
      prefs(ctx).edit().putInt("lastTap", number).commit()
      waiting = what
    }
    listener?.invoke()
    // Its buttons get the next number.
    Widget.draw(ctx)
  }

  @Synchronized
  fun take(): String? = waiting.also { waiting = null }
}

/** Expo finds this by the name of its file. */
class WidgetPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context) = listOf(
    object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = Taps.note(activity.applicationContext, activity.intent)

      override fun onNewIntent(intent: Intent): Boolean {
        Taps.note(activityContext.applicationContext, intent)
        return false
      }
    },
  )
}
