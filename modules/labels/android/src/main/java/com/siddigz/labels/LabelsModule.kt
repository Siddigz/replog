package com.siddigz.labels

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.provider.MediaStore
import androidx.core.content.FileProvider
import androidx.core.net.toUri
import expo.modules.kotlin.activityresult.AppContextActivityResultContract
import expo.modules.kotlin.activityresult.AppContextActivityResultLauncher
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The longest side of a photo, which is enough to read a small label. */
private const val PHOTO_SIDE = 1920

/** A provider of its own, since two with one name cannot be in an app. */
class LabelPhotoProvider : FileProvider()

/** Opens the camera app, which needs no permission. Gives whether it took a photo. */
private class TakePhoto : AppContextActivityResultContract<String, Boolean> {
  override fun createIntent(context: Context, input: String) =
    Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, input.toUri())
      // The camera app may use this one file. The flags only count for what is in the clip.
      .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
      .apply { clipData = ClipData.newRawUri(null, input.toUri()) }

  override fun parseResult(input: String, resultCode: Int, intent: Intent?) = resultCode == Activity.RESULT_OK
}

class LabelsModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val folder get() = File(context.cacheDir, "labels")
  private lateinit var takePhoto: AppContextActivityResultLauncher<String, Boolean>

  override fun definition() = ModuleDefinition {
    Name("Labels")

    // A photo is left when Android closes the app while the camera is open.
    OnCreate { folder.deleteRecursively() }

    RegisterActivityContracts { takePhoto = registerForActivityResult(TakePhoto()) }

    AsyncFunction("photographLabel") Coroutine { -> photographLabel() }

    AsyncFunction("readLicence") { file: String ->
      context.assets.open("labels/licences/$file").bufferedReader().use { it.readText() }
    }
  }

  private suspend fun photographLabel(): List<Map<String, Any>>? {
    // Opening it in vain leaves a "cancelled" behind, which the next photo would get for its own.
    checkNotNull(Intent(MediaStore.ACTION_IMAGE_CAPTURE).resolveActivity(context.packageManager)) { "There is no camera app" }
    // Each has a name of its own, so that a late one of before is never taken for it.
    val file = File(folder, "${UUID.randomUUID()}.jpg")
    val photo = try {
      folder.mkdirs()
      val address = FileProvider.getUriForFile(context, "${context.packageName}.labels", file)
      if (!takePhoto.launch(address.toString())) return null
      withContext(Dispatchers.IO) { open(file) }
    } finally {
      // Not the folder, where another photo can be on its way.
      file.delete()
    }
    return withContext(Dispatchers.Default) {
      try {
        LabelReader(context.assets).use { it.read(photo) }
      } finally {
        photo.recycle()
      }
    }.map { mapOf("text" to it.text, "left" to it.left, "right" to it.right, "y" to it.y, "height" to it.height) }
  }

  /** The photo the right way up. */
  private fun open(file: File): Bitmap = ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
    val scale = PHOTO_SIDE.toDouble() / max(info.size.width, info.size.height)
    if (scale < 1) decoder.setTargetSize((info.size.width * scale).roundToInt(), (info.size.height * scale).roundToInt())
  }
}
