package com.siddigz.replog.rest

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

/** The kinds of notifications, as Android's settings list them, and the tap that opens the app. */
object Notices {
  const val REST = "rest"
  const val REMINDERS = "reminders"

  const val REST_ID = 1
  const val REMINDER_ID = 2

  /** On the intent of the countdown. */
  const val FROM_REST = "com.siddigz.replog.rest.FROM_REST"

  fun manager(ctx: Context): NotificationManager = ctx.getSystemService(NotificationManager::class.java)

  /** Does nothing for those that are there already. */
  fun createChannels(ctx: Context) {
    // Default importance but without a sound: "silent" ones can be hidden from the lock screen.
    val rest = NotificationChannel(REST, "Rest timer", NotificationManager.IMPORTANCE_DEFAULT).apply {
      setSound(null, null)
      enableVibration(false)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      setShowBadge(false)
    }
    val reminders = NotificationChannel(REMINDERS, "Reminders", NotificationManager.IMPORTANCE_HIGH).apply {
      enableVibration(true)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager(ctx).createNotificationChannels(listOf(rest, reminders))
  }

  fun openApp(ctx: Context, fromRest: Boolean): PendingIntent {
    val intent = Intent()
      .setClassName(ctx.packageName, "${ctx.packageName}.MainActivity")
      .setAction("com.siddigz.replog.OPEN")
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      .putExtra(FROM_REST, fromRest)
    return PendingIntent.getActivity(
      ctx, if (fromRest) REST_ID else REMINDER_ID, intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
