package com.siddigz.replog.rest

import android.app.AlarmManager
import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.app.NotificationCompat
import kotlin.concurrent.thread

private const val STOP = "STOP"
private const val ALARM = "ALARM"
private const val BACKUP_AFTER = 1000L
private const val LATE = 2000L

/** The rest that is counted, kept on disk so that it survives the app being ended. */
object Rest {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("rest", Context.MODE_PRIVATE)

  /** When it ends, on the clock that counts since the phone started. 0 when there is none. */
  fun end(ctx: Context): Long = prefs(ctx).getLong("end", 0)

  fun text(ctx: Context, part: String): String = prefs(ctx).getString(part, "")!!

  /** Ends it and gives when it was due, once: the service and the alarm behind it both ask. */
  @Synchronized
  fun take(ctx: Context): Long = end(ctx).also {
    if (it != 0L) prefs(ctx).edit().putLong("end", 0).putString("doneKey", text(ctx, "key")).apply()
  }

  @Synchronized
  private fun set(ctx: Context, key: String, end: Long, title: String, text: String, overTitle: String): Boolean {
    if (text(ctx, "doneKey") == key) return false
    prefs(ctx).edit().putString("key", key).putLong("end", end).putString("title", title).putString("text", text)
      .putString("overTitle", overTitle).apply()
    return true
  }

  @Synchronized
  fun clear(ctx: Context) = prefs(ctx).edit().putLong("end", 0).apply()

  fun start(ctx: Context, key: String, ms: Long, title: String, text: String, overTitle: String): Boolean {
    if (!Notices.manager(ctx).areNotificationsEnabled()) {
      stop(ctx, null)
      return false
    }
    // It has beeped already.
    if (!set(ctx, key, SystemClock.elapsedRealtime() + ms, title, text, overTitle)) return true
    try {
      ctx.startForegroundService(Intent(ctx, RestService::class.java))
    } catch (e: RuntimeException) {
      Log.w("RepLog", "Android refused the rest timer", e)
      clear(ctx)
      return false
    }
    // Set here and not in the service, in case that never gets to run.
    setBackup(ctx)
    return true
  }

  fun stop(ctx: Context, exceptKey: String?) {
    if (end(ctx) == 0L || text(ctx, "key") == exceptKey) return
    clear(ctx)
    Alarms.cancel(ctx, alarm(ctx))
    try {
      // Stopping it from here could come before it has shown its notification, which Android punishes with a crash.
      ctx.startService(Intent(ctx, RestService::class.java).setAction(STOP))
    } catch (e: IllegalStateException) {
      // The app is not in front. The service stops at the end of its time, without a beep.
    }
  }

  /** The alarm only acts when Android has stopped or held back the service, which otherwise cancels it. */
  fun setBackup(ctx: Context) =
    Alarms.set(ctx, AlarmManager.ELAPSED_REALTIME_WAKEUP, end(ctx) + BACKUP_AFTER, alarm(ctx))

  fun cancelBackup(ctx: Context) = Alarms.cancel(ctx, alarm(ctx))

  private fun alarm(ctx: Context): PendingIntent = PendingIntent.getBroadcast(
    ctx, 0, Intent(ctx, RestAlarmReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )
}

/**
 * Runs during a rest. As a foreground service that keeps the processor awake it beeps on time with the screen off, and
 * Android lets it lower the music. Its notification is the countdown on the lock screen.
 */
class RestService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private val fire = Runnable { onTimeUp() }
  private var wakeLock: PowerManager.WakeLock? = null
  private var beeping = false

  override fun onBind(intent: Intent?): IBinder? = null

  // Without an intent, Android had ended the app and started the service again.
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action != STOP && !showCountdown()) return START_NOT_STICKY
    if (intent?.action == ALARM) onTimeUp()
    if (Rest.end(this) != 0L) schedule() else if (!beeping) finish()
    return START_STICKY
  }

  private fun left(): Long = (Rest.end(this) - SystemClock.elapsedRealtime()).coerceAtLeast(0)

  private fun schedule() {
    release()
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "replog:rest")
      .apply { acquire(left() + 30_000) }
    handler.removeCallbacks(fire)
    handler.postDelayed(fire, left())
    Rest.setBackup(this)
  }

  private fun onTimeUp() {
    val due = Rest.take(this)
    if (due == 0L) {
      if (!beeping) finish()
      return
    }
    handler.removeCallbacks(fire)
    Rest.cancelBackup(this)
    noteLate(this, due)
    beeping = true
    Notices.manager(this).notify(Notices.REST_ID, notification(isOver = true))
    beep(this) {
      handler.post {
        beeping = false
        // Another rest may have started during the beep.
        if (Rest.end(this) == 0L) finish()
      }
    }
  }

  private fun finish() {
    handler.removeCallbacks(fire)
    Rest.cancelBackup(this)
    release()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun release() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  override fun onDestroy() {
    handler.removeCallbacks(fire)
    release()
    super.onDestroy()
  }

  /** False when Android refuses. Then the alarm still beeps. */
  private fun showCountdown(): Boolean = try {
    startForeground(
      Notices.REST_ID, notification(isOver = Rest.end(this) == 0L), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
    )
    true
  } catch (e: RuntimeException) {
    Log.w("RepLog", "Android refused the rest timer", e)
    stopSelf()
    false
  }

  private fun notification(isOver: Boolean): Notification {
    Notices.createChannels(this)
    val builder = NotificationCompat.Builder(this, Notices.REST)
      .setSmallIcon(R.drawable.ic_replog)
      .setContentTitle(Rest.text(this, if (isOver) "overTitle" else "title"))
      .setContentText(Rest.text(this, "text").ifEmpty { null })
      .setContentIntent(Notices.openApp(this, fromRest = true))
      .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setRequestPromotedOngoing(true)
      .setShowWhen(!isOver)
      .setWhen(System.currentTimeMillis() + left())
      // Android counts down by itself.
      .setUsesChronometer(!isOver)
      .setChronometerCountDown(!isOver)
    val plain = builder.build()
    if (Build.VERSION.SDK_INT < 36 || plain.hasPromotableCharacteristics()) return plain
    // The first Android 16 only takes coloured ones as live updates. Later ones refuse those, and took the plain one.
    return builder.setColorized(true).setColor(0xFF272E37.toInt()).build()
  }
}

class RestAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    if (Rest.end(ctx) == 0L) return
    try {
      ctx.startForegroundService(Intent(ctx, RestService::class.java).setAction(ALARM))
    } catch (e: RuntimeException) {
      Log.w("RepLog", "Android refused the rest timer", e)
      val due = Rest.take(ctx)
      if (due == 0L) return
      noteLate(ctx, due)
      val pending = goAsync()
      beep(ctx) { pending.finish() }
    }
  }
}

private fun beep(ctx: Context, then: () -> Unit) {
  thread(name = "beep") {
    try {
      Beep.play(ctx)
    } catch (e: Exception) {
      Log.w("RepLog", "The beep failed", e)
    } finally {
      then()
    }
  }
}

private fun noteLate(ctx: Context, due: Long) {
  val late = SystemClock.elapsedRealtime() - due
  Log.i("RepLog", "Rest over, $late ms late")
  if (late > LATE) Problems.add(ctx, "beep", System.currentTimeMillis() - late, late)
}
