package com.siddigz.replog.rest

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Remembers a tap on the countdown until the app asks, which can be a while after the tap has started it. */
object RestTaps {
  private var isWaiting = false
  @Volatile var listener: (() -> Unit)? = null

  fun note(intent: Intent?) {
    if (intent == null || intent.getLongExtra(Notices.REST_UNTIL, 0) < SystemClock.elapsedRealtime()) return
    // Android gives it again when it makes the screen anew.
    intent.removeExtra(Notices.REST_UNTIL)
    synchronized(this) { isWaiting = true }
    listener?.invoke()
  }

  @Synchronized
  fun take(): Boolean = isWaiting.also { isWaiting = false }
}

/** Expo finds this by its name. */
class RestPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context) = listOf(
    object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = RestTaps.note(activity.intent)

      override fun onNewIntent(intent: Intent): Boolean {
        RestTaps.note(intent)
        return false
      }
    },
  )
}
