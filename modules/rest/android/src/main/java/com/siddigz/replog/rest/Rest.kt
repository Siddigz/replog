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
import android.provider.Settings
import android.util.Log
import androidx.core.app.NotificationCompat
import kotlin.concurrent.thread

private const val STOP = "STOP"
private const val ALARM = "ALARM"
private const val BACKUP_AFTER = 1000L
private const val LATE = 2000L
private const val FORGET_AFTER = 60_000L

/**
 * The rest that is counted, kept on disk so that it survives the app being ended. The app starts and stops it on its own
 * thread while the service ends it, so each step sets the rest and its alarm together.
 */
object Rest {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("rest", Context.MODE_PRIVATE)

  private fun boot(ctx: Context) = Settings.Global.getInt(ctx.contentResolver, Settings.Global.BOOT_COUNT, 0)

  private fun count(ctx: Context) = Count.read(prefs(ctx).all, boot(ctx))

  private fun save(ctx: Context, count: Count) = prefs(ctx).edit()
    .putString("key", count.key).putLong("end", count.end).putString("doneKey", count.doneKey).putInt("boot", boot(ctx)).apply()

  /** When it ends, on the clock that counts since the phone started. 0 when there is none. */
  fun end(ctx: Context): Long = count(ctx).end

  fun text(ctx: Context, part: String): String = prefs(ctx).all[part] as? String ?: ""

  /** Ends it and gives when it was due, once: the service and the alarm behind it both ask. 0 when nothing is due yet. */
  @Synchronized
  fun take(ctx: Context): Long {
    val before = count(ctx)
    save(ctx, before.taken(SystemClock.elapsedRealtime()) ?: return 0)
    Alarms.cancel(ctx, alarm(ctx))
    return before.end
  }

  @Synchronized
  fun clear(ctx: Context) {
    save(ctx, count(ctx).copy(end = 0))
    Alarms.cancel(ctx, alarm(ctx))
  }

  /** Without permission for notifications Android only hides the countdown. */
  @Synchronized
  fun start(ctx: Context, key: String, ms: Long, title: String, text: String, overTitle: String): Boolean {
    val before = count(ctx)
    // It has beeped already.
    val next = before.started(key, SystemClock.elapsedRealtime() + ms) ?: return true
    save(ctx, next)
    prefs(ctx).edit().putString("title", title).putString("text", text).putString("overTitle", overTitle).apply()
    try {
      ctx.startForegroundService(Intent(ctx, RestService::class.java))
    } catch (e: RuntimeException) {
      Log.w("RepLog", "Android refused the rest timer", e)
      val left = before.refused(next)
      save(ctx, left)
      if (left.end == 0L) Alarms.cancel(ctx, alarm(ctx))
      return left.end != 0L
    }
    // Set here and not in the service, in case that never gets to run.
    setBackup(ctx)
    return true
  }

  @Synchronized
  fun stop(ctx: Context, exceptKey: String?) {
    val count = count(ctx)
    if (count.end == 0L || count.key == exceptKey) return
    clear(ctx)
    try {
      // Stopping it from here could come before it has shown its notification, which Android punishes with a crash.
      ctx.startService(Intent(ctx, RestService::class.java).setAction(STOP))
    } catch (e: IllegalStateException) {
      // The app is not in front. The service stops at the end of its time, without a beep.
    }
  }

  /** The alarm only acts when Android has stopped or held back the service, which otherwise cancels it. */
  @Synchronized
  fun setBackup(ctx: Context) {
    val end = end(ctx)
    if (end != 0L) Alarms.set(ctx, AlarmManager.ELAPSED_REALTIME_WAKEUP, end + BACKUP_AFTER, alarm(ctx))
  }

  /** After an update of the app, which ends the service and its alarm. A rest that was over long before is dropped. */
  @Synchronized
  fun setAgain(ctx: Context) {
    val end = end(ctx)
    if (end != 0L && end < SystemClock.elapsedRealtime() - FORGET_AFTER) clear(ctx) else setBackup(ctx)
  }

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
  private var isShown = false
  private var lastStart = 0
  private var isDestroyed = false

  override fun onBind(intent: Intent?): IBinder? = null

  // Without an intent, Android had ended the app and started the service again.
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    lastStart = startId
    if (intent?.action != STOP) {
      // When it is refused for a rest that follows another one, the service stays as it was.
      isShown = showCountdown() || isShown
      // Without the countdown it cannot stay, so the alarm beeps, and this only goes on for as long as that takes.
      if (!isShown && intent?.action != ALARM) {
        stopSelfResult(startId)
        return START_NOT_STICKY
      }
    }
    if (intent?.action == ALARM) onTimeUp() else goOn()
    return START_STICKY
  }

  private fun left(): Long = (Rest.end(this) - SystemClock.elapsedRealtime()).coerceAtLeast(0)

  /** Counts the rest there is. Without one it ends, after a beep that is still sounding. */
  private fun goOn() {
    // A beep can end after Android has stopped this. The alarm, or the next service, has the rest from there.
    if (isDestroyed) return
    if (Rest.end(this) != 0L) schedule() else if (!beeping) finish()
  }

  private fun stayAwake(ms: Long) {
    release()
    wakeLock = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "replog:rest")
      .apply { acquire(ms) }
  }

  private fun schedule() {
    stayAwake(left() + 30_000)
    handler.removeCallbacks(fire)
    handler.postDelayed(fire, left())
    Rest.setBackup(this)
  }

  private fun onTimeUp() {
    val due = Rest.take(this)
    // Stopped, or another rest has started just now.
    if (due == 0L) return goOn()
    handler.removeCallbacks(fire)
    // Also when the alarm has started this, without a rest that was scheduled here.
    stayAwake(30_000)
    noteLate(this, due)
    beeping = true
    if (isShown) Notices.manager(this).notify(Notices.REST_ID, notification(isOver = true))
    beep(this) {
      handler.post {
        beeping = false
        // Another rest may have started during the beep.
        goOn()
      }
    }
  }

  /** Android refuses this when another start is on its way. That one goes on from here, or ends it. */
  private fun finish() {
    if (!stopSelfResult(lastStart)) return
    handler.removeCallbacks(fire)
    release()
    stopForeground(STOP_FOREGROUND_REMOVE)
  }

  private fun release() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  override fun onDestroy() {
    isDestroyed = true
    handler.removeCallbacksAndMessages(null)
    release()
    super.onDestroy()
  }

  /** False when Android refuses. */
  private fun showCountdown(): Boolean = try {
    startForeground(
      Notices.REST_ID, notification(isOver = Rest.end(this) == 0L), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
    )
    true
  } catch (e: RuntimeException) {
    Log.w("RepLog", "Android refused the rest timer", e)
    false
  }

  private fun notification(isOver: Boolean): Notification {
    Notices.createChannels(this)
    val builder = NotificationCompat.Builder(this, Notices.REST)
      .setSmallIcon(R.drawable.ic_replog)
      .setContentTitle(Rest.text(this, if (isOver) "overTitle" else "title"))
      .setContentText(Rest.text(this, "text").ifEmpty { null })
      .setContentIntent(Notices.openApp(this, restUntil = SystemClock.elapsedRealtime() + left() + 5000))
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
      if (due == 0L) return Rest.setBackup(ctx)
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
