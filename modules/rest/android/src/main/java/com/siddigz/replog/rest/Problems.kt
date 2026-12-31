package com.siddigz.replog.rest

import android.content.Context
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

private const val MOST = 10

/** Those on the disk that can be read. */
fun readProblems(text: String?): List<JSONObject> {
  val list = try { JSONArray(text ?: "[]") } catch (e: JSONException) { return emptyList() }
  return (0 until list.length()).mapNotNull(list::optJSONObject).filter { it.has("what") && it.has("at") && it.has("lateMs") }
}

/** Beeps that came late and reminders that never came, newest first, for Settings to show. */
object Problems {
  private fun prefs(ctx: Context) = ctx.getSharedPreferences("problems", Context.MODE_PRIVATE)

  @Synchronized
  fun all(ctx: Context): List<JSONObject> {
    return readProblems(prefs(ctx).getString("list", null))
  }

  @Synchronized
  fun add(ctx: Context, what: String, at: Long, lateMs: Long) {
    val one = JSONObject().put("what", what).put("at", at).put("lateMs", lateMs)
    prefs(ctx).edit().putString("list", JSONArray((listOf(one) + all(ctx)).take(MOST)).toString()).apply()
  }
}
