package com.siddigz.updater

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import androidx.core.content.ContextCompat
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

private class InstallException(code: String, message: String?) : CodedException(code, message ?: "No reason given", null)

/** Hands an APK to Android, to install over this app. It knows nothing about what is in it. */
class UpdaterModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val installer: PackageInstaller
    get() = context.packageManager.packageInstaller

  /** What Android holds of the APK. */
  @Volatile private var session: Int? = null

  /** The `commit` that waits for Android, and what hears the answer. */
  private var waiting: CancellableContinuation<Unit>? = null
  private var receiver: BroadcastReceiver? = null

  /** The screen where Android asks the owner, while it waits for an answer. */
  @Volatile private var question: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("Updater")
    Events("asking")

    Constant("app") { context.packageName }

    Constant("version") { context.packageManager.getPackageInfo(context.packageName, 0).longVersionCode.toDouble() }

    Function("isOnWifi") {
      val manager = context.getSystemService(ConnectivityManager::class.java)
      val network = manager.getNetworkCapabilities(manager.activeNetwork)
      network != null &&
        network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) &&
        !network.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
    }

    Function("isAllowed") { context.packageManager.canRequestPackageInstalls() }

    AsyncFunction("readApk") { path: String ->
      context.packageManager.getPackageArchiveInfo(path, 0)?.let {
        mapOf("app" to it.packageName, "version" to it.longVersionCode.toDouble())
      }
    }

    AsyncFunction("prepare") Coroutine { path: String -> prepare(File(path)) }

    AsyncFunction("commit") Coroutine { -> commit() }

    Function("askAgain") { ask() }

    Function("discard") { discard() }
  }

  private suspend fun prepare(apk: File) = withContext(Dispatchers.IO) {
    discard()
    // Left behind if the app was closed half-way.
    installer.mySessions.forEach { abandon(it.sessionId) }
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(context.packageName)
      setSize(apk.length())
      setInstallReason(PackageManager.INSTALL_REASON_USER)
      // Android can still ask, which is handled below.
      setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    val id = try {
      installer.createSession(params)
    } catch (e: IOException) {
      throw InstallException("STORAGE", e.message)
    }
    session = id
    try {
      installer.openSession(id).use { open ->
        open.openWrite("app", 0, apk.length()).use { output ->
          apk.inputStream().use { it.copyTo(output, 1024 * 1024) }
          open.fsync(output)
        }
      }
    } catch (e: IOException) {
      discard(id)
      throw InstallException("STORAGE", e.message)
    }
  }

  /** Ends when Android says how it went, or with `discard`. */
  private suspend fun commit() {
    val id = session ?: throw InstallException("DECLINED", "There is nothing to install")
    try {
      suspendCancellableCoroutine { result ->
        val action = "${context.packageName}.INSTALL_$id"
        val answers = object : BroadcastReceiver() {
          override fun onReceive(receiving: Context, intent: Intent) = hear(intent)
        }
        waiting = result
        receiver = answers
        val application = context.applicationContext
        ContextCompat.registerReceiver(application, answers, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
        // Android fills in the answer, so it has to be able to change this intent. Only this app can receive it.
        val answer = PendingIntent.getBroadcast(
          application, id, Intent(action).setPackage(application.packageName),
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
        )
        installer.openSession(id).use { it.commit(answer.intentSender) }
      }
    } finally {
      discard(id)
    }
  }

  private fun hear(intent: Intent) {
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        question = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
        sendEvent("asking")
        ask()
      }
      PackageInstaller.STATUS_SUCCESS -> finish(null)
      PackageInstaller.STATUS_FAILURE_ABORTED -> finish(InstallException("DECLINED", message))
      PackageInstaller.STATUS_FAILURE_STORAGE -> finish(InstallException("STORAGE", message))
      else -> finish(InstallException("REFUSED", message))
    }
  }

  @Synchronized
  private fun finish(failure: InstallException?) {
    val result = waiting ?: return
    waiting = null
    if (failure == null) result.resume(Unit) else result.resumeWithException(failure)
  }

  /** Leaves a newer session alone, since an old one can end late. */
  @Synchronized
  private fun discard(id: Int) {
    if (session == id) discard()
  }

  @Synchronized
  private fun discard() {
    receiver?.let { context.applicationContext.unregisterReceiver(it) }
    receiver = null
    question = null
    session?.let { abandon(it) }
    session = null
    finish(InstallException("DECLINED", "It was taken back"))
  }

  private fun ask() {
    val screen = question ?: return
    appContext.currentActivity?.startActivity(screen)
  }

  private fun abandon(id: Int) {
    try {
      installer.abandonSession(id)
    } catch (_: SecurityException) {
      // It is over already.
    }
  }
}
