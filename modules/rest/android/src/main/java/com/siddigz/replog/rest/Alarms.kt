package com.siddigz.replog.rest

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context

object Alarms {
  /** An alarm that also goes off on time in deep sleep. [type] is one of AlarmManager's clocks. */
  fun set(ctx: Context, type: Int, at: Long, intent: PendingIntent) =
    manager(ctx).setExactAndAllowWhileIdle(type, at, intent)

  fun cancel(ctx: Context, intent: PendingIntent) = manager(ctx).cancel(intent)

  private fun manager(ctx: Context) = ctx.getSystemService(AlarmManager::class.java)
}
