package com.siddigz.trace

import android.app.ApplicationExitInfo

/** One time that the app ended, as Android wrote it down. */
data class End(val at: Long, val reason: Int, val wasInFront: Boolean) {
  fun text(): String {
    val why = when (reason) {
      ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "it crashed"
      ApplicationExitInfo.REASON_ANR -> "it did not answer"
      ApplicationExitInfo.REASON_LOW_MEMORY -> "the phone needed memory"
      ApplicationExitInfo.REASON_USER_REQUESTED -> "closed by the owner"
      ApplicationExitInfo.REASON_PACKAGE_UPDATED -> "it was updated"
      else -> "reason $reason"
    }
    return "$why, ${if (wasInFront) "in front" else "in the background"}"
  }
}

/** All since the last start, oldest first: a reminder can start and end the app without its screen, after a crash. */
fun endsSince(ends: List<End>, start: Long): List<End> = ends.filter { it.at > start }.sortedBy { it.at }
