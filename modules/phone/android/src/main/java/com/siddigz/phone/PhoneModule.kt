package com.siddigz.phone

import android.app.NotificationManager
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PhoneModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Phone")

    Function("hasNotifications") {
      context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    }

    Function("silencedKinds") {
      context.getSystemService(NotificationManager::class.java).notificationChannels
        .filter { it.importance == NotificationManager.IMPORTANCE_NONE }.map { it.id }
    }

    Function("isUnrestricted") {
      context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)
    }

    Function("open") { page: String -> open(page) }
  }

  /** Opens the first page that this phone has. */
  private fun open(page: String) {
    val app = Uri.fromParts("package", context.packageName, null)
    val own = when (page) {
      "notifications" -> listOf(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
      )
      "updates" -> listOf(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app))
      // The page of this app, where "Unrestricted" is, and else the list of all apps.
      "battery" -> listOf(
        Intent("android.settings.VIEW_ADVANCED_POWER_USAGE_DETAIL", app),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      )
      // "Never sleeping apps", as in developer.samsung.com/mobile/app-management.html
      "sleep" -> listOf(
        Intent("com.samsung.android.sm.ACTION_OPEN_CHECKABLE_LISTACTIVITY")
          .setPackage("com.samsung.android.lool").putExtra("activity_type", 2),
        Intent().setClassName("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      )
      // Android has no page for the location of one app.
      else -> emptyList()
    }
    for (intent in own + Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)) {
      try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
      } catch (e: ActivityNotFoundException) {
        // Not on this phone.
      } catch (e: SecurityException) {
        // Closed to other apps.
      }
    }
  }
}
