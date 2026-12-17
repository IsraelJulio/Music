package com.israeljulio.music.subtitles

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.israeljulio.music.library.MediaLibrary
import org.json.JSONObject
import java.io.File
import java.security.MessageDigest
import java.util.concurrent.Executors

/**
 * Finds English subtitles for the media being played: cache, then a subtitle file next to it,
 * then synced lyrics from LRCLIB, and last a transcription made on the phone with whisper.cpp.
 * The transcription is a background job that streams its cues through the `progress` event.
 */
@CapacitorPlugin(name = "Subtitles")
class SubtitlesPlugin : Plugin() {

    private class Request(
        val id: String,
        val isVideo: Boolean,
        val path: String,
        val title: String,
        val artist: String,
        val album: String,
        val durationMs: Long,
    )

    private class Result(
        val id: String,
        val status: String,
        val source: String? = null,
        val cues: List<Cue> = emptyList(),
        val progress: Double = 0.0,
        val stage: String? = null,
        val instrumental: Boolean = false,
        val modelBytes: Long = 0,
        val error: String? = null,
    ) {
        fun toJson(): JSObject {
            val json = JSObject()
                .put("id", id)
                .put("status", status)
                .put("source", source ?: JSONObject.NULL)
                .put("cues", cues.toJsonArray())
                .put("progress", progress)
                .put("stage", stage ?: JSONObject.NULL)
                .put("instrumental", instrumental)
                .put("modelBytes", modelBytes)
            if (error != null) json.put("error", error)
            return json
        }
    }

    private class Job(val id: String) {
        @Volatile var cancelled = false
        @Volatile var snapshot = Result(id, "working", stage = "speech")
    }

    // Lookups are short and independent; the transcription is heavy, so only one runs at a time.
    private val lookups = Executors.newCachedThreadPool()
    private val jobs = Executors.newSingleThreadExecutor()
    private val lock = Any()
    private var job: Job? = null
    private var queued = 0 // jobs submitted to the executor and not finished

    // The track the user wants now: a lookup that ends after a skip must not start a transcription.
    @Volatile
    private var latestId: String? = null

    @Volatile
    private var destroyed = false

    @Volatile
    private var engine: WhisperEngine? = null

    override fun handleOnDestroy() {
        destroyed = true
        synchronized(lock) { job?.let { it.cancelled = true } }
        engine?.abort()
        lookups.shutdownNow()
        // Closing waits for a running transcription, so it must not block the main thread.
        try {
            jobs.execute { closeEngine() }
        } catch (_: Exception) {
            // Executor already shut down.
        }
        jobs.shutdown()
    }

    private fun closeEngine() {
        val current = engine ?: return
        engine = null
        current.close()
    }

    @PluginMethod
    fun load(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrEmpty()) return call.reject("id é obrigatório")
        val request = Request(
            id = id,
            isVideo = call.getString("kind") == "video",
            path = call.getString("path") ?: "",
            title = call.getString("title") ?: "",
            artist = call.getString("artist") ?: "",
            album = call.getString("album") ?: "",
            durationMs = (call.data.opt("durationMs") as? Number)?.toLong() ?: 0L,
        )
        val transcribe = call.getBoolean("transcribe", false) == true

        latestId = id
        synchronized(lock) {
            val running = job
            if (running != null) {
                if (running.id == id) return call.resolve(running.snapshot.toJson())
                cancel(running)
            }
        }
        lookups.execute {
            val result = try {
                find(request, transcribe)
            } catch (error: Exception) {
                Result(id, "error", error = error.message ?: "Could not load subtitles")
            }
            call.resolve(result.toJson())
        }
    }

    @PluginMethod
    fun cancel(call: PluginCall) {
        val id = call.getString("id")
        if (latestId == id) latestId = null
        synchronized(lock) { job?.takeIf { it.id == id }?.let(::cancel) }
        call.resolve()
    }

    private fun cancel(target: Job) {
        target.cancelled = true
        engine?.abort()
        if (job === target) job = null
    }

    // --- Sources ---

    private fun find(request: Request, transcribe: Boolean): Result {
        val cache = cacheFile(request)
        readCache(cache, request.id)?.let { return it }

        readSidecar(request)?.let { cues ->
            return Result(request.id, "ready", "file", cues).also { writeCache(cache, it) }
        }

        try {
            Lrclib.find(request.isVideo, request.title, request.artist, request.album, request.durationMs)?.let { match ->
                return Result(request.id, "ready", "lyrics", match.cues, instrumental = match.instrumental)
                    .also { writeCache(cache, it) }
            }
        } catch (error: Exception) {
            // Offline or the server failed: not cached, and the phone can still transcribe.
        }

        // A later app version may bring the native library, so this miss is not cached.
        if (!WhisperEngine.isSupported) return Result(request.id, "none")
        if (!SpeechModel.isPresent(context)) {
            if (!transcribe) return Result(request.id, "needsModel", modelBytes = SpeechModel.APPROX_BYTES)
            return start(request, cache, "model")
        }
        return start(request, cache, "speech")
    }

    private fun start(request: Request, cache: File, stage: String): Result = synchronized(lock) {
        job?.takeIf { it.id == request.id }?.let { return it.snapshot }
        if (destroyed || request.id != latestId) return Result(request.id, "none")
        job?.let(::cancel)
        val started = Job(request.id)
        started.snapshot = Result(request.id, "working", stage = stage)
        job = started
        queued++
        try {
            jobs.execute { run(started, request, cache) }
        } catch (error: Exception) {
            queued--
            job = null
            return Result(request.id, "none")
        }
        started.snapshot
    }

    // --- Transcription job ---

    private fun run(job: Job, request: Request, cache: File) {
        // Whisper's worker threads inherit this, so playback keeps the CPU it needs.
        android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND)
        try {
            if (job.cancelled || destroyed) return
            if (!SpeechModel.isPresent(context)) {
                val finished = SpeechModel.download(
                    context,
                    { publish(job, Result(request.id, "working", progress = it.toDouble(), stage = "model")) },
                    { job.cancelled },
                )
                if (!finished) return
            }
            if (job.cancelled || destroyed) return
            val whisper = engine ?: WhisperEngine.load(SpeechModel.file(context).path)?.also { engine = it }
            if (whisper == null) {
                // A model that does not load is most likely corrupt: drop it so the next try downloads it again.
                SpeechModel.delete(context)
                throw IllegalStateException("Could not load the speech model")
            }

            val cues = ArrayList<Cue>()
            publish(job, Result(request.id, "working", stage = "speech"))
            AudioDecoder.decode(context, MediaLibrary.uri(request.id), CHUNK_MS) { samples, startMs ->
                // Read before the check so a cancel in between still aborts this chunk.
                val generation = whisper.generation()
                if (job.cancelled) return@decode false
                for (segment in whisper.transcribe(samples, generation)) {
                    val text = segment.text.trim()
                    // Whisper marks sounds as "[MUSIC]" or "(applause)": not words to show.
                    if (text.isEmpty() || SOUND_TAG.matches(text)) continue
                    cues.add(Cue(startMs + segment.startMs, startMs + segment.endMs, text))
                }
                if (job.cancelled) return@decode false
                val chunkEnd = startMs + samples.size * 1000L / WhisperEngine.SAMPLE_RATE
                val progress = if (request.durationMs > 0) (chunkEnd.toDouble() / request.durationMs).coerceIn(0.0, 1.0) else 0.0
                publish(job, Result(request.id, "working", "speech", cues.toList(), progress, "speech"))
                true
            }
            if (job.cancelled) return

            val final = if (cues.isEmpty()) {
                Result(request.id, "none")
            } else {
                Result(request.id, "ready", "speech", cues.sortedBy { it.startMs })
            }
            writeCache(cache, final)
            publish(job, final)
        } catch (error: Exception) {
            if (!job.cancelled) publish(job, Result(request.id, "error", error = error.message ?: "Transcription failed"))
        } finally {
            val idle = synchronized(lock) {
                if (this.job === job) this.job = null
                queued--
                queued == 0
            }
            // Frees the model's memory between tracks; reloading it is quick.
            if (idle) closeEngine()
        }
    }

    private fun publish(job: Job, result: Result) {
        job.snapshot = result
        if (!job.cancelled) notifyListeners("progress", result.toJson())
    }

    // --- Sidecar files ---

    private fun readSidecar(request: Request): List<Cue>? {
        if (request.path.isEmpty()) return null
        val media = File(request.path)
        val folder = media.parentFile ?: return null
        val base = media.nameWithoutExtension
        for (name in listOf("$base.lrc", "$base.srt", "$base.vtt", "$base.en.srt", "$base.en.vtt")) {
            try {
                val file = File(folder, name)
                if (!file.isFile) continue
                val cues = SubtitleFormats.parseByExtension(file.extension, file.readText(), request.durationMs)
                if (!cues.isNullOrEmpty()) return cues
            } catch (error: Exception) {
                // Scoped storage may deny the read: the other sources still apply.
            }
        }
        return null
    }

    // --- Cache ---

    private fun cacheFile(request: Request): File {
        val media = File(request.path)
        // The size and date read 0 when scoped storage hides the file, so the duration also tells versions apart.
        val key = "${request.path}|${media.length()}|${media.lastModified()}|${request.durationMs}"
        val hash = MessageDigest.getInstance("SHA-1").digest(key.toByteArray()).joinToString("") { "%02x".format(it) }
        return File(File(context.filesDir, "subtitles"), "$hash.json")
    }

    private fun readCache(file: File, id: String): Result? {
        return try {
            if (!file.isFile) return null
            val json = JSONObject(file.readText())
            if (json.getInt("v") != CACHE_VERSION) return null
            Result(
                id,
                json.getString("status"),
                json.optString("source").takeIf { !json.isNull("source") && it.isNotEmpty() },
                json.getJSONArray("cues").toCues(),
                instrumental = json.optBoolean("instrumental", false),
            )
        } catch (error: Exception) {
            null
        }
    }

    private fun writeCache(file: File, result: Result) {
        try {
            file.parentFile?.mkdirs()
            val json = JSONObject()
                .put("v", CACHE_VERSION)
                .put("status", result.status)
                .put("source", result.source ?: JSONObject.NULL)
                .put("instrumental", result.instrumental)
                .put("cues", result.cues.toJsonArray())
            file.writeText(json.toString())
        } catch (error: Exception) {
            // Losing the cache only costs a new lookup.
        }
    }

    private companion object {
        const val CHUNK_MS = 30_000L
        const val CACHE_VERSION = 1
        val SOUND_TAG = Regex("""^[\[(*♪].*[])*♪]$""")
    }
}
