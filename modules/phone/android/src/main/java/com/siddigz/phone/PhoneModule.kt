package com.siddigz.phone

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PersistableBundle
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest
import java.security.SecureRandom

private const val SHARE = 7301
private const val CHOSEN = "com.siddigz.phone.CHOSEN"
private const val CODE = "code"
private const val CHOICE_COMES_WITHIN = 500L

class PhoneModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("Phone")
    Events("online")

    Function("hasNotifications") {
      context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
    }

    Function("silencedKinds") {
      context.getSystemService(NotificationManager::class.java).notificationChannels
        .filter { it.importance == NotificationManager.IMPORTANCE_NONE }.map { it.id }
    }

    Function("isUnrestricted") { isUnrestricted() }

    Function("open") { page: String -> open(page) }

    AsyncFunction("share") { uri: String, mimeType: String, title: String, promise: Promise ->
      // Android does not always tell that a list has closed, so a new one takes the place of one that waits.
      answer(code, false)
      code = SHARE + (code - SHARE + 1) % 100
      sharing = promise
      try {
        share(Uri.parse(uri), mimeType, title)
      } catch (e: Exception) {
        sharing = null
        throw e
      }
    }

    Function("randomHex") { bytes: Int -> hex(ByteArray(bytes).also { SecureRandom().nextBytes(it) }) }

    Function("sha256") { text: String -> hex(MessageDigest.getInstance("SHA-256").digest(text.toByteArray())) }

    Function("copy") { label: String, text: String, isSecret: Boolean ->
      val clip = ClipData.newPlainText(label, text)
      // Android then does not show it in the small preview of what was copied.
      if (isSecret) clip.description.extras = PersistableBundle().apply { putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true) }
      context.getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
    }

    OnStartObserving("online") {
      val manager = context.getSystemService(ConnectivityManager::class.java)
      isOnline = canReach(manager.getNetworkCapabilities(manager.activeNetwork))
      manager.registerDefaultNetworkCallback(network)
    }
    OnStopObserving("online") { context.getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network) }

    OnActivityResult { _, (requestCode) ->
      // Android can tell of the choice a moment after its list has closed.
      Handler(Looper.getMainLooper()).postDelayed({ answer(requestCode, false) }, CHOICE_COMES_WITHIN)
    }

    OnCreate {
      ContextCompat.registerReceiver(context, onChosen, IntentFilter(CHOSEN), ContextCompat.RECEIVER_NOT_EXPORTED)
    }
    OnDestroy { appContext.reactContext?.unregisterReceiver(onChosen) }
  }

  // Whether the internet was reached with the network in use. Android looks after each change of it.
  private var isOnline = false
  private val network = object : ConnectivityManager.NetworkCallback() {
    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
      val wasOnline = isOnline
      isOnline = canReach(capabilities)
      if (isOnline && !wasOnline) sendEvent("online")
    }

    override fun onLost(network: Network) {
      isOnline = false
    }
  }

  private fun canReach(capabilities: NetworkCapabilities?) =
    capabilities?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true

  private fun hex(bytes: ByteArray) = bytes.joinToString("") { "%02x".format(it) }

  // The last one, until it is known whether an app was chosen, and its number, since an answer can be about one before it.
  private var sharing: Promise? = null
  private var code = SHARE
  private val onChosen = object : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) = answer(intent.getIntExtra(CODE, 0), true)
  }

  @Synchronized
  private fun answer(about: Int, wasChosen: Boolean) {
    if (about != code) return
    sharing?.resolve(wasChosen)
    sharing = null
  }

  private fun share(uri: Uri, mimeType: String, title: String) {
    val send = Intent(Intent.ACTION_SEND).setType(mimeType).putExtra(Intent.EXTRA_STREAM, uri)
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    // The other app may only read what the clip names.
    send.clipData = ClipData.newRawUri(title, uri)
    val chosen = PendingIntent.getBroadcast(
      context, code, Intent(CHOSEN).setPackage(context.packageName).putExtra(CODE, code), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    appContext.throwingActivity.startActivityForResult(Intent.createChooser(send, title, chosen.intentSender), code)
  }

  private fun isUnrestricted(): Boolean =
    context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName)

  /** Opens the first page that this phone has. */
  private fun open(page: String) {
    val app = Uri.fromParts("package", context.packageName, null)
    val own = when (page) {
      "notifications" -> listOf(
        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
      )
      "updates" -> listOf(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app))
      // Android's own question, since "Unrestricted" is hard to find on its pages. Once allowed, the page of this app, and
      // else the list of all apps.
      "battery" -> listOfNotNull(
        if (isUnrestricted()) null else Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app),
        Intent("android.settings.VIEW_ADVANCED_POWER_USAGE_DETAIL", app),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      )
      // "Never sleeping apps", as in developer.samsung.com/mobile/app-management.html
      "sleep" -> listOf(
        Intent("com.samsung.android.sm.ACTION_OPEN_CHECKABLE_LISTACTIVITY")
          .setPackage("com.samsung.android.lool").putExtra("activity_type", 2),
        Intent().setClassName("com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"),
        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
      )
      // Android has no page for the location of one app.
      else -> emptyList()
    }
    for (intent in own + Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app)) {
      try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return
      } catch (e: ActivityNotFoundException) {
        // Not on this phone.
      } catch (e: SecurityException) {
        // Closed to other apps.
      }
    }
  }
}
