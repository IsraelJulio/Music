package com.israeljulio.music.subtitles

/** One line of speech, times relative to the samples passed to transcribe. */
data class SpeechSegment(val startMs: Long, val endMs: Long, val text: String)

class WhisperEngine private constructor(private var handle: Long) : java.io.Closeable {

    companion object {
        const val SAMPLE_RATE = 16_000

        /** False only when the native library fails to load. */
        val isSupported: Boolean by lazy {
            try {
                System.loadLibrary("whisper_jni")
                true
            } catch (e: UnsatisfiedLinkError) {
                false
            }
        }

        /** Returns null when the model cannot be loaded. */
        fun load(modelPath: String): WhisperEngine? {
            if (!isSupported) return null
            val h = nativeInit(modelPath)
            return if (h == 0L) null else WhisperEngine(h)
        }

        @JvmStatic private external fun nativeInit(modelPath: String): Long
        @JvmStatic private external fun nativeFree(ctx: Long)
        @JvmStatic private external fun nativeAbort(ctx: Long)
        @JvmStatic private external fun nativeGeneration(ctx: Long): Int
        @JvmStatic private external fun nativeTranscribe(ctx: Long, samples: FloatArray, threads: Int, generation: Int): Array<String>?

        private val annotation = Regex("""^[\[(].*[\])]$""")
        private val symbolsOnly = Regex("""^[\s♪♫*\-.,!?~#]*$""")
    }

    // Written under the lock in close(), read by abort() without it.
    @Volatile private var closed = false

    /**
     * Abort counter. Read it before checking for cancellation and pass it to transcribe, so an abort()
     * landing in between is not lost and one for an older job never stops a later transcription.
     */
    fun generation(): Int = if (closed) 0 else nativeGeneration(handle)

    /** Blocking; call from a background thread. 16 kHz mono floats in [-1, 1]. Empty list when aborted or nothing was said. */
    @Synchronized
    fun transcribe(samples: FloatArray, generation: Int): List<SpeechSegment> {
        if (closed) return emptyList()
        // Half the cores keeps video playback smooth while this runs.
        val threads = (Runtime.getRuntime().availableProcessors() / 2).coerceIn(2, 4)
        val raw = nativeTranscribe(handle, samples, threads, generation) ?: return emptyList()
        return raw.mapNotNull { parse(it) }
    }

    /** Thread-safe: makes a running transcribe return early. */
    fun abort() {
        // Not synchronized on purpose: transcribe holds the lock while running.
        // Safe because close() waits for transcribe, so the handle is alive here unless already closed.
        if (!closed) nativeAbort(handle)
    }

    @Synchronized
    override fun close() {
        if (closed) return
        closed = true
        nativeFree(handle)
        handle = 0
    }

    private fun parse(line: String): SpeechSegment? {
        val parts = line.split('\t', limit = 3)
        if (parts.size < 3) return null
        val start = parts[0].toLongOrNull() ?: return null
        val end = parts[1].toLongOrNull() ?: return null
        if (end <= start) return null
        val text = parts[2].trim().trim('♪', '♫', ' ').trim()
        if (text.isEmpty() || annotation.matches(text) || symbolsOnly.matches(text)) return null
        return SpeechSegment(start, end, text)
    }
}
