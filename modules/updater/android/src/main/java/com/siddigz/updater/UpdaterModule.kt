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

  /** The screen where Android asks the owner, while it waits for an answer. */
  @Volatile private var question: Intent? = null

  override fun definition() = ModuleDefinition {
    Name("Updater")
    Events("progress")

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

    AsyncFunction("install") Coroutine { path: String -> install(File(path)) }

    Function("askAgain") { ask() }
  }

  private suspend fun install(apk: File) {
    val installer = context.packageManager.packageInstaller
    // Left behind if the app was closed half-way.
    installer.mySessions.forEach { abandon(installer, it.sessionId) }
    val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
      setAppPackageName(context.packageName)
      setSize(apk.length())
      setInstallReason(PackageManager.INSTALL_REASON_USER)
      // Android can still ask, which is handled below.
      setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
    }
    var id: Int? = null
    try {
      withContext(Dispatchers.IO) {
        id = installer.createSession(params)
        installer.openSession(id!!).use { copy(apk, it) }
      }
      commit(installer, id!!)
    } catch (e: IOException) {
      throw InstallException("STORAGE", e.message)
    } finally {
      question = null
      id?.let { abandon(installer, it) }
    }
  }

  private fun copy(apk: File, session: PackageInstaller.Session) {
    val size = apk.length()
    session.openWrite("app", 0, size).use { output ->
      apk.inputStream().use { input ->
        val buffer = ByteArray(1024 * 1024)
        var done = 0L
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          output.write(buffer, 0, count)
          done += count
          tell(done.toDouble() / size, false)
        }
      }
      session.fsync(output)
    }
  }

  /** Ends when Android says how it went. */
  private suspend fun commit(installer: PackageInstaller, id: Int) = suspendCancellableCoroutine { result ->
    val action = "${context.packageName}.INSTALL_$id"
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(receiving: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
          question = intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)
          tell(1.0, true)
          ask()
          return
        }
        receiving.unregisterReceiver(this)
        if (!result.isActive) return
        val code = when (status) {
          PackageInstaller.STATUS_SUCCESS -> return result.resume(Unit)
          PackageInstaller.STATUS_FAILURE_ABORTED -> "DECLINED"
          PackageInstaller.STATUS_FAILURE_STORAGE -> "STORAGE"
          else -> "REFUSED"
        }
        result.resumeWithException(InstallException(code, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)))
      }
    }
    val application = context.applicationContext
    ContextCompat.registerReceiver(application, receiver, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
    // Android fills in the answer, so it has to be able to change this intent. Only this app can receive it.
    val answer = PendingIntent.getBroadcast(
      application, id, Intent(action).setPackage(application.packageName),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
    )
    installer.openSession(id).use { it.commit(answer.intentSender) }
  }

  private fun ask() {
    val screen = question ?: return
    appContext.currentActivity?.startActivity(screen)
  }

  private fun abandon(installer: PackageInstaller, id: Int) {
    try {
      installer.abandonSession(id)
    } catch (_: SecurityException) {
      // It is over already.
    }
  }

  private fun tell(share: Double, isAsking: Boolean) {
    sendEvent("progress", mapOf("share" to share, "isAsking" to isAsking))
  }
}
