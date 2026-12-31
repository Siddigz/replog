package com.siddigz.replog.rest

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import androidx.core.app.NotificationCompat
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import org.json.JSONObject

private const val DAY = "DAY"
private const val ONCE = "ONCE"
private const val IN_1_HOUR = "IN_1_HOUR"
private const val I_WILL_GO = "I_WILL_GO"
private const val TOMORROW = "TOMORROW"
private const val NOT_THIS_WEEK = "NOT_THIS_WEEK"
private const val DATE = "date"
private const val QUIET_UNTIL = "quietUntil"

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
  /** Sent inside the app when "Remind in 1 h" was asked for, came or was dropped. */
  private const val ONCE_CHANGED = "com.siddigz.replog.rest.ONCE_CHANGED"

  private fun prefs(ctx: Context) = ctx.getSharedPreferences("reminders", Context.MODE_PRIVATE)

  private fun once(ctx: Context): JSONObject? = Plan.readOnce(prefs(ctx).getString("once", null))

  private fun save(ctx: Context, name: String, value: JSONObject?) {
    prefs(ctx).edit().putString(name, value?.toString()).commit()
    // The widget shows its time.
    if (name == "once") ctx.sendBroadcast(Intent(ONCE_CHANGED).setPackage(ctx.packageName))
  }

  private fun plan(ctx: Context): Plan? = Plan.read(prefs(ctx).getString("plan", null))

  /** On the clock of the place where the phone is now. */
  private fun PlanDay.time(): Long = time(ZoneId.systemDefault())

  fun quietUntil(ctx: Context): String? = prefs(ctx).getString("quietUntil", null)

  private fun shown(ctx: Context) =
    prefs(ctx).run { Shown(getString("shownOn", null), getString("quietUntil", null), getLong("askedAt", 0), getLong("onceAt", 0)) }

  @Synchronized
  fun replace(ctx: Context, planJson: String) {
    val now = System.currentTimeMillis()
    // One that should have come by now was held back or lost.
    plan(ctx)?.planned().orEmpty().filter { it.time() < now - MINUTE }
      .forEach { Problems.add(ctx, "reminder", it.time(), now - it.time()) }
    val plan = Plan(JSONObject(planJson))
    val busyAt = if (plan.json.isNull("busyAt")) 0 else plan.json.getLong("busyAt")
    if (busyAt > (once(ctx)?.getLong("askedAt") ?: Long.MAX_VALUE)) {
      save(ctx, "once", null)
      prefs(ctx).edit().remove("askedAt").remove("onceAt").commit()
      Alarms.cancel(ctx, onceAlarm(ctx))
    }
    if (busyAt > prefs(ctx).getLong("shownAt", Long.MAX_VALUE)) {
      Notices.manager(ctx).cancel(Notices.REMINDER_ID)
      Notices.manager(ctx).cancel(Notices.ONCE_ID)
    }
    setAgain(ctx, plan)
  }

  /** Puts [plan] in place of the one on disk, without what must not come after all. */
  private fun change(ctx: Context, plan: Plan) {
    plan(ctx)?.planned()?.forEach { Alarms.cancel(ctx, dayAlarm(ctx, it)) }
    plan.leaveOut(shown(ctx), LocalDate.now(), ZoneId.systemDefault())
    save(ctx, "plan", plan.json)
    val now = System.currentTimeMillis()
    plan.planned().filter { it.time() > now }.forEach { setDay(ctx, it) }
  }

  private fun setDay(ctx: Context, day: PlanDay) = Alarms.set(ctx, AlarmManager.RTC_WAKEUP, day.time(), dayAlarm(ctx, day))

  @Synchronized
  fun remindAt(ctx: Context, at: Long, title: String, text: String) {
    val now = System.currentTimeMillis()
    val once = JSONObject().put("at", at).put("askedAt", now).put("title", title).put("text", text)
    save(ctx, "once", once)
    prefs(ctx).edit().putLong("askedAt", now).putLong("onceAt", at).commit()
    Alarms.set(ctx, AlarmManager.RTC_WAKEUP, at, onceAlarm(ctx))
    // It can take the place of a daily one.
    plan(ctx)?.let { change(ctx, it) }
  }

  /** When "Remind in 1 h" comes, or null. */
  fun onceAt(ctx: Context): Long? = once(ctx)?.getLong("at")

  /** Without the app, with the text of its last plan. It can only take days out of that plan, and never adds one. */
  @Synchronized
  fun remindInOneHour(ctx: Context) {
    val text = plan(ctx)?.json?.getJSONObject("once")
    remindAt(ctx, System.currentTimeMillis() + HOUR, text?.getString("title") ?: "Time to head to the gym", text?.getString("text") ?: "")
  }

  /** Whether a reminder would show: the owner can turn off all notifications, or this kind alone. */
  fun areSeen(ctx: Context): Boolean = Notices.manager(ctx).run {
    areNotificationsEnabled() && getNotificationChannel(Notices.REMINDERS)?.importance != NotificationManager.IMPORTANCE_NONE
  }

  /** Sets every alarm, and shows what should have come a short while ago. */
  @Synchronized
  fun setAgain(ctx: Context, plan: Plan? = plan(ctx)) {
    val now = System.currentTimeMillis()
    once(ctx)?.getLong("at")?.let {
      if (it <= now) fireOnce(ctx) else Alarms.set(ctx, AlarmManager.RTC_WAKEUP, it, onceAlarm(ctx))
    }
    if (plan == null) return
    // Another time zone moves the days, also against what came already.
    change(ctx, plan)
    plan.planned().lastOrNull { it.time() <= now }?.let { fireDay(ctx, it.dateText) }
  }

  private fun dayAlarm(ctx: Context, day: PlanDay) = intent(ctx, DAY, day.date.toEpochDay().toInt(), day.dateText)

  private fun onceAlarm(ctx: Context) = intent(ctx, ONCE, 0, null)

  private fun intent(ctx: Context, action: String, code: Int, date: String?, quietUntil: String? = null): PendingIntent =
    PendingIntent.getBroadcast(
      ctx, code,
      Intent(ctx, ReminderReceiver::class.java).setAction(action).putExtra(DATE, date).putExtra(QUIET_UNTIL, quietUntil),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

  @Synchronized
  fun fireOnce(ctx: Context) {
    val once = once(ctx) ?: return
    save(ctx, "once", null)
    if (isInTime(ctx, once.getLong("at"))) show(ctx, Notices.ONCE_ID, once, emptyList())
  }

  @Synchronized
  fun fireDay(ctx: Context, date: String) {
    val plan = plan(ctx) ?: return
    val day = plan.take(date) ?: return
    save(ctx, "plan", plan.json)
    if (!isInTime(ctx, day.time())) return
    prefs(ctx).edit().putString("shownOn", date).commit()
    val first = if (day.json.getBoolean("isEvening")) "I'll go" to I_WILL_GO else "In 1 hour" to IN_1_HOUR
    // The buttons carry what they need: by the time of the tap, a newer plan can have left this day out.
    val quietUntil = day.json.getString(QUIET_UNTIL)
    show(ctx, Notices.REMINDER_ID, day.json, listOf(first, "Ask again" to TOMORROW, "Not this week" to NOT_THIS_WEEK).map { (label, action) ->
      NotificationCompat.Action(0, label, intent(ctx, action, 0, date, quietUntil))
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

  private fun show(ctx: Context, id: Int, what: JSONObject, buttons: List<NotificationCompat.Action>) {
    Notices.createChannels(ctx)
    val text = what.getString("text")
    val builder = NotificationCompat.Builder(ctx, Notices.REMINDERS)
      .setSmallIcon(R.drawable.ic_replog)
      .setContentTitle(what.getString("title"))
      .setContentText(text.ifEmpty { null })
      .setStyle(NotificationCompat.BigTextStyle().bigText(text))
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(Notices.openApp(ctx, restUntil = 0))
      .setAutoCancel(true)
      .setTimeoutAfter(SHOWN_FOR)
    buttons.forEach(builder::addAction)
    prefs(ctx).edit().putLong("shownAt", System.currentTimeMillis()).apply()
    Notices.manager(ctx).notify(id, builder.build())
  }

  /** The buttons work without opening the app. [date] is the day of the reminder. */
  @Synchronized
  fun answer(ctx: Context, action: String, date: String, quietUntil: String) {
    Notices.manager(ctx).cancel(Notices.REMINDER_ID)
    if (action == NOT_THIS_WEEK) prefs(ctx).edit().putString("quietUntil", quietUntil).commit()
    val plan = plan(ctx) ?: return
    when (action) {
      IN_1_HOUR -> remindInOneHour(ctx)
      TOMORROW -> {
        plan.planAfter(date)
        change(ctx, plan)
      }
      NOT_THIS_WEEK -> {
        plan.silence(quietUntil)
        change(ctx, plan)
      }
    }
  }
}

class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    val date = intent.getStringExtra(DATE)
    when (val action = intent.action) {
      ONCE -> Reminders.fireOnce(ctx)
      DAY -> Reminders.fireDay(ctx, date!!)
      IN_1_HOUR, I_WILL_GO, TOMORROW, NOT_THIS_WEEK -> Reminders.answer(ctx, action, date!!, intent.getStringExtra(QUIET_UNTIL)!!)
    }
  }
}

/** After a restart, an update of the app or another clock, alarms are gone or wrong. */
class SystemReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED, Intent.ACTION_TIME_CHANGED, Intent.ACTION_TIMEZONE_CHANGED -> {}
      else -> return
    }
    Rest.setAgain(ctx)
    Reminders.setAgain(ctx)
  }
}
