package com.siddigz.trace

import android.app.Activity
import android.content.Context
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Expo finds this by its name. */
class TracePackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context) = listOf(
    object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = Trace.start(activity.applicationContext)
      override fun onResume(activity: Activity) = Trace.show(true)
      override fun onPause(activity: Activity) = Trace.show(false)

      override fun onBackPressed(): Boolean {
        Trace.note("back")
        return false
      }
    },
  )
}
