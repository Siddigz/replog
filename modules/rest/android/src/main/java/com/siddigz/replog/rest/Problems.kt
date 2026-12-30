package com.siddigz.replog.rest

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

private const val MOST = 10

/** Beeps that came late and reminders that never came, newest first, for Settings to show. */
object Problems {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("problems", Context.MODE_PRIVATE)

  @Synchronized
  fun all(ctx: Context): List<JSONObject> {
    val list = JSONArray(prefs(ctx).getString("list", "[]"))
    return (0 until list.length()).map { list.getJSONObject(it) }
  }

  @Synchronized
  fun add(ctx: Context, what: String, at: Long, lateMs: Long) {
    val one = JSONObject().put("what", what).put("at", at).put("lateMs", lateMs)
    prefs(ctx).edit().putString("list", JSONArray((listOf(one) + all(ctx)).take(MOST)).toString()).apply()
  }
}
