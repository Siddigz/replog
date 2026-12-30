package com.siddigz.replog.rest

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the app can ask for, described in index.ts. The other files also work while the app is closed. */
class RestModule : Module() {
  private val ctx: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Rest")
    Events("onOpenRest")

    Function("startRest") { key: String, ms: Double, title: String, text: String, overTitle: String ->
      Rest.start(ctx, key, ms.toLong(), title, text, overTitle)
    }
    Function("stopRest") { exceptKey: String? -> Rest.stop(ctx, exceptKey) }

    AsyncFunction("setReminders") { plan: String -> Reminders.replace(ctx, plan) }
    AsyncFunction("remindAt") { at: Double, title: String, text: String -> Reminders.remindAt(ctx, at.toLong(), title, text) }
    Function("quietUntil") { Reminders.quietUntil(ctx) }

    Function("notificationsOn") { Notices.manager(ctx).areNotificationsEnabled() }
    Function("openSettings") { page: String -> SettingsPages.open(ctx, page) }
    Function("problems") {
      Problems.all(ctx).map {
        mapOf("what" to it.getString("what"), "at" to it.getDouble("at"), "lateMs" to it.getDouble("lateMs"))
      }
    }

    Function("takeOpenRest") { RestTaps.take() }
    OnCreate { RestTaps.listener = { sendEvent("onOpenRest") } }
    OnDestroy { RestTaps.listener = null }
  }
}
