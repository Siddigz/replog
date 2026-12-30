package com.siddigz.replog.rest

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject

private const val DAY = "DAY"
private const val ONCE = "ONCE"
private const val IN_1_HOUR = "IN_1_HOUR"
private const val I_WILL_GO = "I_WILL_GO"
private const val TOMORROW = "TOMORROW"
private const val NOT_THIS_WEEK = "NOT_THIS_WEEK"
private const val DATE = "date"

private const val MINUTE = 60_000L
private const val HOUR = 60 * MINUTE
/** Later than this, a reminder is dropped. */
private const val TOO_LATE = 6 * HOUR
private const val SHOWN_FOR = 12 * HOUR

/**
 * The plan from src/view/reminders.ts, kept on disk. Each planned day has an alarm, which starts the app in the
 * background. Android forgets alarms on a restart, so they are set again from the plan.
 */
object Reminders {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)

  private fun json(ctx: Context, name: String): JSONObject? = prefs(ctx).getString(name, null)?.let(::JSONObject)

  private fun save(ctx: Context, name: String, value: JSONObject?) =
    prefs(ctx).edit().putString(name, value?.toString()).commit()

  private fun days(plan: JSONObject?): List<JSONObject> {
    val list = plan?.optJSONArray("days") ?: JSONArray()
    return (0 until list.length()).map { list.getJSONObject(it) }
  }

  private fun JSONObject.isPlanned() = getBoolean("isPlanned")

  private fun JSONObject.date(): LocalDate = LocalDate.parse(getString(DATE))

  /** On the clock of the place where the phone is now. */
  private fun JSONObject.time(): Long =
    date().atStartOfDay().plusMinutes(getLong("minute")).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

  fun quietUntil(ctx: Context): String? = prefs(ctx).getString("quietUntil", null)

  @Synchronized
  fun replace(ctx: Context, planJson: String) {
    val old = json(ctx, "plan")
    val now = System.currentTimeMillis()
    // One that should have come by now was held back or lost.
    days(old).filter { it.isPlanned() && it.time() < now - MINUTE }
      .forEach { Problems.add(ctx, "reminder", it.time(), now - it.time()) }
    cancelAlarms(ctx, old)
    val plan = JSONObject(planJson)
    save(ctx, "plan", plan)
    val startedAt = if (plan.isNull("startedAt")) 0 else plan.getLong("startedAt")
    if (startedAt > (json(ctx, "once")?.getLong("askedAt") ?: Long.MAX_VALUE)) {
      save(ctx, "once", null)
      Alarms.cancel(ctx, onceAlarm(ctx))
    }
    if (startedAt > prefs(ctx).getLong("shownAt", Long.MAX_VALUE)) Notices.manager(ctx).cancel(Notices.REMINDER_ID)
    setAgain(ctx)
  }

  @Synchronized
  fun remindAt(ctx: Context, at: Long, title: String, text: String) {
    val once = JSONObject().put("at", at).put("askedAt", System.currentTimeMillis()).put("title", title).put("text", text)
    save(ctx, "once", once)
    Alarms.set(ctx, AlarmManager.RTC_WAKEUP, at, onceAlarm(ctx))
  }

  /** Sets every alarm, and shows what should have come a short while ago. */
  @Synchronized
  fun setAgain(ctx: Context) {
    val now = System.currentTimeMillis()
    json(ctx, "once")?.getLong("at")?.let {
      if (it <= now) fireOnce(ctx) else Alarms.set(ctx, AlarmManager.RTC_WAKEUP, it, onceAlarm(ctx))
    }
    val (past, coming) = days(json(ctx, "plan")).filter { it.isPlanned() }.partition { it.time() <= now }
    coming.forEach { Alarms.set(ctx, AlarmManager.RTC_WAKEUP, it.time(), dayAlarm(ctx, it)) }
    past.lastOrNull()?.let { fireDay(ctx, it.getString(DATE)) }
  }

  private fun cancelAlarms(ctx: Context, plan: JSONObject?) =
    days(plan).filter { it.isPlanned() }.forEach { Alarms.cancel(ctx, dayAlarm(ctx, it)) }

  private fun dayAlarm(ctx: Context, day: JSONObject) =
    intent(ctx, DAY, day.date().toEpochDay().toInt(), day.getString(DATE))

  private fun onceAlarm(ctx: Context) = intent(ctx, ONCE, 0, null)

  private fun intent(ctx: Context, action: String, code: Int, date: String?): PendingIntent = PendingIntent.getBroadcast(
    ctx, code, Intent(ctx, ReminderReceiver::class.java).setAction(action).putExtra(DATE, date),
    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  @Synchronized
  fun fireOnce(ctx: Context) {
    val once = json(ctx, "once") ?: return
    save(ctx, "once", null)
    if (isInTime(ctx, once.getLong("at"))) show(ctx, once, emptyList())
  }

  @Synchronized
  fun fireDay(ctx: Context, date: String) {
    val plan = json(ctx, "plan") ?: return
    val day = days(plan).firstOrNull { it.getString(DATE) == date && it.isPlanned() } ?: return
    // Any before it did not come, and there is no use in showing them now.
    days(plan).filter { it.getString(DATE) <= date }.forEach { it.put("isPlanned", false) }
    save(ctx, "plan", plan)
    if (!isInTime(ctx, day.time())) return
    val first = if (day.getBoolean("isEvening")) "I'll go" to I_WILL_GO else "In 1 hour" to IN_1_HOUR
    show(ctx, day, listOf(first, "Tomorrow" to TOMORROW, "Not this week" to NOT_THIS_WEEK).map { (label, action) ->
      NotificationCompat.Action(0, label, intent(ctx, action, 0, date))
    })
  }

  /** False for one that is far too late, or late and at night. */
  private fun isInTime(ctx: Context, due: Long): Boolean {
    val now = System.currentTimeMillis()
    val late = now - due
    Log.i("RepLog", "Reminder due, $late ms late")
    val hour = Instant.ofEpochMilli(now).atZone(ZoneId.systemDefault()).hour
    val isInTime = late <= TOO_LATE && (late <= 10 * MINUTE || hour in 8..21)
    if (!isInTime) Problems.add(ctx, "reminder", due, late)
    return isInTime
  }

  private fun show(ctx: Context, what: JSONObject, buttons: List<NotificationCompat.Action>) {
    Notices.createChannels(ctx)
    val text = what.getString("text")
    val builder = NotificationCompat.Builder(ctx, Notices.REMINDERS)
      .setSmallIcon(R.drawable.ic_replog)
      .setContentTitle(what.getString("title"))
      .setContentText(text.ifEmpty { null })
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(Notices.openApp(ctx, fromRest = false))
      .setAutoCancel(true)
      .setTimeoutAfter(SHOWN_FOR)
    buttons.forEach(builder::addAction)
    prefs(ctx).edit().putLong("shownAt", System.currentTimeMillis()).apply()
    Notices.manager(ctx).notify(Notices.REMINDER_ID, builder.build())
  }

  /** The buttons work without opening the app. [date] is the day of the reminder. */
  @Synchronized
  fun answer(ctx: Context, action: String, date: String) {
    Notices.manager(ctx).cancel(Notices.REMINDER_ID)
    val plan = json(ctx, "plan") ?: return
    when (action) {
      IN_1_HOUR -> plan.getJSONObject("once").let {
        remindAt(ctx, System.currentTimeMillis() + HOUR, it.getString("title"), it.getString("text"))
      }
      TOMORROW -> planDay(ctx, plan, days(plan).firstOrNull { it.getString(DATE) > date })
      NOT_THIS_WEEK -> {
        val until = days(plan).firstOrNull { it.getString(DATE) == date }?.getString("quietUntil") ?: return
        prefs(ctx).edit().putString("quietUntil", until).commit()
        days(plan).filter { it.isPlanned() && it.getString(DATE) < until }.forEach {
          Alarms.cancel(ctx, dayAlarm(ctx, it))
          it.put("isPlanned", false)
        }
        planDay(ctx, plan, days(plan).firstOrNull { it.getString(DATE) >= until && it.getBoolean("isDue") })
      }
    }
  }

  private fun planDay(ctx: Context, plan: JSONObject, day: JSONObject?) {
    day?.put("isPlanned", true)
    save(ctx, "plan", plan)
    day?.let { Alarms.set(ctx, AlarmManager.RTC_WAKEUP, it.time(), dayAlarm(ctx, it)) }
  }
}

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val date = intent.getStringExtra(DATE)
    when (val action = intent.action) {
      ONCE -> Reminders.fireOnce(ctx)
      DAY -> Reminders.fireDay(ctx, date!!)
      IN_1_HOUR, I_WILL_GO, TOMORROW, NOT_THIS_WEEK -> Reminders.answer(ctx, action, date!!)
    }
  }
}

/** After a restart, an update of the app or another clock, alarms are gone or wrong. */
class SystemReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.action) {
      // The clock of the rest starts again with the phone.
      Intent.ACTION_BOOT_COMPLETED -> Rest.clear(ctx)
      Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> {}
      else -> return
    }
    Reminders.setAgain(ctx)
  }
}
