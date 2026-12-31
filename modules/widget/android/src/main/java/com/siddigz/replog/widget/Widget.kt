package com.siddigz.replog.widget

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.util.Log
import android.util.SizeF
import android.view.View
import android.widget.RemoteViews
import com.siddigz.replog.rest.Reminders
import java.time.ZoneId
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

private const val CHANGE = "CHANGE"
private const val REMIND = "REMIND"

/**
 * The widget on the home screen. It draws what the app last told it, for the time it is now. It never makes a plan of the
 * reminders or changes one: only the app does, when it is opened.
 */
object Widget {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("widget", Context.MODE_PRIVATE)

  private fun snapshot(ctx: Context) = Snapshot.read(prefs(ctx).getString("snapshot", null))

  private fun manager(ctx: Context) = AppWidgetManager.getInstance(ctx)

  private fun ids(ctx: Context): IntArray = manager(ctx).getAppWidgetIds(ComponentName(ctx, RepLogWidget::class.java))

  fun isPlaced(ctx: Context): Boolean = ids(ctx).isNotEmpty()

  /** Called when the first one is put on the home screen. */
  @Volatile var onPlaced: (() -> Unit)? = null

  /** Null when the app has nothing to say while no widget is there. What it said before is old by the time one is. */
  fun save(ctx: Context, snapshot: String?) {
    prefs(ctx).edit().putString("snapshot", snapshot).commit()
    if (snapshot != null) draw(ctx)
  }

  private val thread = Executors.newSingleThreadExecutor()
  private val asked = AtomicInteger()

  /**
   * Draws every widget there is, and sets the alarm for when it is old. That is done on a thread of its own, and once when it
   * was asked for again meanwhile. A receiver gives [hold], or Android could stop the app before the end.
   */
  fun draw(ctx: Context, hold: BroadcastReceiver.PendingResult? = null) {
    val own = asked.incrementAndGet()
    thread.execute {
      if (own == asked.get()) safely { drawAll(ctx.applicationContext) }
      hold?.finish()
    }
  }

  /** The widget is the smallest part of the app, so what goes wrong here stops nothing else. It then stays as it was. */
  private fun safely(work: () -> Unit) {
    try {
      work()
    } catch (e: Exception) {
      Log.e("RepLog", "The widget was not drawn", e)
    } catch (e: OutOfMemoryError) {
      Log.e("RepLog", "The widget was not drawn", e)
    }
  }

  private fun drawAll(ctx: Context) {
    val alarms = ctx.getSystemService(AlarmManager::class.java)
    val ids = ids(ctx)
    if (ids.isEmpty()) return alarms.cancel(broadcast(ctx, CHANGE))
    val now = System.currentTimeMillis()
    val zone = ZoneId.systemDefault()
    val snapshot = snapshot(ctx)
    val remindAt = Reminders.onceAt(ctx)
    val state = State.of(snapshot, now, zone, remindAt)
    val drawing = Drawing(ctx)
    for (id in ids) safely {
      val sizes = sizes(manager(ctx).getAppWidgetOptions(id))
      val sharpness = ctx.resources.displayMetrics.run {
        sharpness(sizes.map { it.width to it.height - BUTTONS }, density, widthPixels * heightPixels)
      }
      manager(ctx).updateAppWidget(id, RemoteViews(sizes.associateWith { views(ctx, drawing, state, it, sharpness) }))
    }
    // It does not wake the phone: nobody sees the widget then.
    alarms.setExact(AlarmManager.RTC, State.nextChange(snapshot, now, zone, remindAt), broadcast(ctx, CHANGE))
  }

  /** Upright and on its side, and more on a phone that folds. Some home screens only say the smallest and the largest. */
  @Suppress("DEPRECATION")
  private fun sizes(options: Bundle): List<SizeF> {
    val sizes = options.getParcelableArrayList<SizeF>(AppWidgetManager.OPTION_APPWIDGET_SIZES).orEmpty().ifEmpty {
      fun size(width: String, height: String) = SizeF(options.getInt(width).toFloat(), options.getInt(height).toFloat())
      listOf(
        size(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT),
        size(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT),
      )
    }
    return sizes.filter { it.width >= 100 && it.height > BUTTONS + 20 }.distinct().take(MOST_SIZES).ifEmpty { listOf(SizeF(328f, 188f)) }
  }

  private fun views(ctx: Context, drawing: Drawing, state: State, size: SizeF, sharpness: Float): RemoteViews {
    val isLarge = size.width >= LARGE
    val views = RemoteViews(ctx.packageName, R.layout.widget)
    val room = size.height - BUTTONS
    val height = minOf(room, HIGHEST_PICTURE)
    views.setImageViewBitmap(R.id.widget_picture, drawing.picture(state, size.width, height, sharpness))
    views.setViewPadding(R.id.widget_picture, 0, ((room - height) / 2 * ctx.resources.displayMetrics.density).toInt(), 0, 0)
    views.setContentDescription(R.id.widget_picture, state.about)
    views.setOnClickPendingIntent(android.R.id.background, Taps.open(ctx, null))

    val hasBell = isLarge && state.button == Button.START
    val bell = drawing.word(state.remindAt ?: "1 h", STRONG, 15f, TEXT, size.width / 3)
    views.setViewVisibility(R.id.widget_bell, if (hasBell) View.VISIBLE else View.GONE)
    if (hasBell) {
      views.setImageViewBitmap(R.id.widget_bell_word, bell)
      views.setContentDescription(R.id.widget_bell, state.remindAt?.let { "Reminder set for $it. Remind in 1 hour instead" } ?: "Remind in 1 hour")
      // With notifications off nobody would see it, so the app opens and asks for them.
      views.setOnClickPendingIntent(R.id.widget_bell, if (Reminders.areSeen(ctx)) broadcast(ctx, REMIND) else Taps.open(ctx, Taps.REMIND))
    }

    val wide = size.width - 28 - 16 - if (hasBell) 53 + bell.width / ctx.resources.displayMetrics.density else 0f
    val go = when (state.button) {
      Button.START -> if (isLarge && drawing.fits("Start workout", TITLE, 24f, wide)) "Start workout" else "Start"
      Button.CONTINUE -> "Continue"
      Button.OPEN -> "Open"
    }
    views.setImageViewBitmap(R.id.widget_go_word, drawing.word(go, TITLE, 24f, ON_RED, wide))
    views.setContentDescription(R.id.widget_go, if (state.button == Button.OPEN) go else "${go.substringBefore(' ')} workout")
    views.setOnClickPendingIntent(R.id.widget_go, Taps.open(ctx, if (state.button == Button.OPEN) null else Taps.START))
    return views
  }

  private fun broadcast(ctx: Context, action: String): PendingIntent = PendingIntent.getBroadcast(
    ctx, 0, Intent(ctx, WidgetReceiver::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
  )

  /** Android takes no more. */
  private const val MOST_SIZES = 16
}

class RepLogWidget : AppWidgetProvider() {
  override fun onEnabled(ctx: Context) { Widget.onPlaced?.invoke() }
  override fun onUpdate(ctx: Context, manager: AppWidgetManager, ids: IntArray) = Widget.draw(ctx, goAsync())
  override fun onAppWidgetOptionsChanged(ctx: Context, manager: AppWidgetManager, id: Int, options: Bundle) = Widget.draw(ctx, goAsync())
  /** The last one was taken away, and with it goes the alarm. */
  override fun onDisabled(ctx: Context) = Widget.draw(ctx, goAsync())
}

class WidgetReceiver : BroadcastReceiver() {
  override fun onReceive(ctx: Context, intent: Intent) {
    if (intent.action == REMIND) {
      // That tells this receiver, which then draws the time.
      if (Reminders.areSeen(ctx)) return Reminders.remindInOneHour(ctx)
      // Turned off just now. The widget opens the app at the next tap, if Android refuses it here.
      try {
        Taps.open(ctx, Taps.REMIND).send()
      } catch (e: PendingIntent.CanceledException) {
        Log.w("RepLog", "The app did not open", e)
      }
    }
    Widget.draw(ctx, goAsync())
  }
}
