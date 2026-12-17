package com.israeljulio.music.subtitles

import android.content.Context
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/** The whisper.cpp model file: downloaded once, on the user's request, and kept in the app's private storage. */
object SpeechModel {
    private const val MODEL_URL = "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en-q5_1.bin"
    private const val FILE_NAME = "ggml-tiny.en-q5_1.bin"
    private const val MIN_BYTES = 20L * 1024 * 1024
    private const val MAX_REDIRECTS = 5

    /** Approximate download size, shown before the user agrees to it. */
    const val APPROX_BYTES = 32_000_000L

    fun file(context: Context) = File(File(context.filesDir, "models"), FILE_NAME)

    fun isPresent(context: Context) = file(context).let { it.isFile && it.length() > MIN_BYTES }

    fun delete(context: Context) {
        file(context).delete()
    }

    /**
     * Downloads to a .part file and renames it once it looks like a ggml model.
     * [onProgress] gets 0..1 about every 2%. Returns false if [isCancelled] stopped it.
     */
    fun download(context: Context, onProgress: (Float) -> Unit, isCancelled: () -> Boolean): Boolean {
        val target = file(context)
        target.parentFile?.mkdirs()
        val part = File(target.parentFile, "$FILE_NAME.part")
        var connection: HttpURLConnection? = null
        try {
            connection = open()
            val total = connection.contentLengthLong
            var received = 0L
            var lastPercent = -2
            connection.inputStream.use { input ->
                part.outputStream().use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        if (isCancelled()) {
                            part.delete()
                            return false
                        }
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        received += read
                        if (total > 0) {
                            val percent = (received * 100 / total).toInt()
                            if (percent >= lastPercent + 2) {
                                lastPercent = percent
                                onProgress(percent / 100f)
                            }
                        }
                    }
                }
            }
            if (total > 0 && received != total) throw IOException("The download was cut short")
            // An error page or a truncated file would otherwise be loaded as a model and crash natively.
            if (part.length() <= MIN_BYTES || !hasMagic(part)) throw IOException("The downloaded model is invalid")
            target.delete()
            if (!part.renameTo(target)) throw IOException("Could not save the model")
            return true
        } catch (error: Exception) {
            part.delete()
            throw error
        } finally {
            connection?.disconnect()
        }
    }

    // Hugging Face answers with a redirect to its CDN; they are followed by hand to cap them and to keep https.
    private fun open(): HttpURLConnection {
        var url = URL(MODEL_URL)
        repeat(MAX_REDIRECTS + 1) {
            val connection = url.openConnection() as HttpURLConnection
            connection.connectTimeout = 15_000
            connection.readTimeout = 30_000
            connection.instanceFollowRedirects = false
            val code = connection.responseCode
            if (code in 300..399) {
                val location = connection.getHeaderField("Location")
                connection.disconnect()
                if (location == null) throw IOException("Bad redirect")
                url = URL(url, location)
                if (url.protocol != "https") throw IOException("Insecure redirect")
            } else if (code in 200..299) {
                return connection
            } else {
                connection.disconnect()
                throw IOException("HTTP_$code")
            }
        }
        throw IOException("Too many redirects")
    }

    // "ggml" read as a little-endian int is 0x67676d6c, so the bytes on disk are l m g g.
    private fun hasMagic(file: File): Boolean {
        val head = ByteArray(4)
        val read = file.inputStream().use { it.read(head) }
        return read == 4 && head[0] == 0x6c.toByte() && head[1] == 0x6d.toByte() &&
            head[2] == 0x67.toByte() && head[3] == 0x67.toByte()
    }
}
