package com.siddigz.trace

import java.io.File

/** A file of lines that holds the last `keep` of them, and for a while up to twice as many. */
class Lines(private val file: File, private val keep: Int) {
  private var count = if (file.exists()) read().size else 0

  fun read(): List<String> = if (file.exists()) file.readLines() else emptyList()

  fun add(line: String) {
    file.appendText(line.replace(Regex("\\s+"), " ").take(200) + "\n")
    count++
    if (count < 2 * keep) return
    // In place of the old one at once, so that a stop in the middle loses nothing.
    val short = File(file.path + ".new")
    val last = read().takeLast(keep)
    short.writeText(last.joinToString("") { "$it\n" })
    if (short.renameTo(file)) count = last.size
  }
}
