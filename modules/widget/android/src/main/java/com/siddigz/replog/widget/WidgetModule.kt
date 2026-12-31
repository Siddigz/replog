package com.siddigz.replog.widget

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the app can ask for, described in index.ts. The other files also work while the app is closed. */
class WidgetModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Widget")
    Events("onWidgetTap")

    AsyncFunction("setWidget") { snapshot: String -> Widget.save(ctx, snapshot) }
    Function("takeTap") { Taps.take() }
    OnCreate { Taps.listener = { sendEvent("onWidgetTap") } }
    OnDestroy { Taps.listener = null }
  }
}
