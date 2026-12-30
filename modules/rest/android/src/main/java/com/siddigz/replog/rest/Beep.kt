package com.siddigz.replog.rest

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.VibratorManager
import kotlin.math.PI
import kotlin.math.min
import kotlin.math.sin

/** Three short beeps where the music plays, with the music lowered meanwhile, and a buzz. */
object Beep {
  private const val RATE = 44_100

  // Media sound goes to the headphones, and the silent switch does not mute it.
  private val attributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_MEDIA)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
    .build()

  /** Returns when it is over, after about 1.5 s. */
  fun play(ctx: Context) {
    vibrate(ctx)
    val audio = ctx.getSystemService(AudioManager::class.java)
    // Lowers other sound without pausing it.
    val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
      .setAudioAttributes(attributes)
      .build()
    audio.requestAudioFocus(focus)
    val samples = samples()
    val track = AudioTrack.Builder()
      .setAudioAttributes(attributes)
      .setAudioFormat(
        AudioFormat.Builder()
          .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
          .setSampleRate(RATE)
          .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
          .build(),
      )
      .setBufferSizeInBytes(samples.size * 2)
      .setTransferMode(AudioTrack.MODE_STATIC)
      .build()
    try {
      track.write(samples, 0, samples.size)
      track.play()
      Thread.sleep(samples.size * 1000L / RATE + 300)
    } finally {
      track.release()
      audio.abandonAudioFocusRequest(focus)
    }
  }

  private fun vibrate(ctx: Context) {
    // As an alarm, so that a phone on silent still buzzes.
    ctx.getSystemService(VibratorManager::class.java).defaultVibrator.vibrate(
      VibrationEffect.createWaveform(longArrayOf(0, 300, 150, 300, 150, 300), -1),
      VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM),
    )
  }

  /** 0.25 s of silence, in which the music dips and Bluetooth wakes up, then three beeps of 1 kHz. */
  private fun samples(): ShortArray {
    val lead = RATE / 4
    val beep = RATE * 18 / 100
    val gap = RATE * 12 / 100
    val fade = RATE / 200
    val out = ShortArray(lead + 3 * (beep + gap))
    for (n in 0 until 3) {
      val start = lead + n * (beep + gap)
      for (i in 0 until beep) {
        val edge = min(1.0, min(i, beep - i) / fade.toDouble())
        out[start + i] = (sin(2 * PI * 1000 * i / RATE) * edge * 0.8 * Short.MAX_VALUE).toInt().toShort()
      }
    }
    return out
  }
}
