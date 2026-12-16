package com.israeljulio.music.playback

import android.content.Context
import android.util.AtomicFile
import com.israeljulio.music.library.Track
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * What survives a process death: the queue with its full track data (so it does not
 * depend on the library being loaded), and the play history. Writes go through one
 * thread, so they land in the order they were requested.
 */
class PlaybackStore(context: Context) {

    class Snapshot(
        val tracks: List<Track>,
        val index: Int,
        val positionMs: Long,
        val shuffleOrder: IntArray,
        val shuffle: Boolean,
        val repeat: Int,
        val videoEnabled: Boolean,
    )

    class Plays(val count: Int, val lastAt: Long)

    private val queueFile = AtomicFile(File(context.filesDir, "queue.json"))
    private val historyFile = AtomicFile(File(context.filesDir, "history.json"))
    private val writer = Executors.newSingleThreadExecutor()
    private val plays = HashMap<String, Plays>()

    init {
        readHistory()
    }

    /** Blocking, meant for service start. `null` when nothing was saved or the file is unreadable. */
    fun load(): Snapshot? = try {
        val json = JSONObject(queueFile.readFully().toString(Charsets.UTF_8))
        val tracks = json.getJSONArray("tracks")
        val order = json.getJSONArray("shuffleOrder")
        Snapshot(
            tracks = List(tracks.length()) { Track.fromJson(tracks.getJSONObject(it)) },
            index = json.getInt("index"),
            positionMs = json.getLong("positionMs"),
            shuffleOrder = IntArray(order.length()) { order.getInt(it) },
            shuffle = json.getBoolean("shuffle"),
            repeat = json.getInt("repeat"),
            videoEnabled = json.getBoolean("videoEnabled"),
        ).takeIf { it.tracks.isNotEmpty() }
    } catch (_: Exception) {
        // Missing on first run, or cut short by a crash: either way there is nothing to restore.
        null
    }

    fun save(snapshot: Snapshot) {
        writer.execute {
            val json = JSONObject()
                .put("tracks", JSONArray().apply { snapshot.tracks.forEach { put(it.toJson()) } })
                .put("index", snapshot.index)
                .put("positionMs", snapshot.positionMs)
                .put("shuffleOrder", JSONArray().apply { snapshot.shuffleOrder.forEach { put(it) } })
                .put("shuffle", snapshot.shuffle)
                .put("repeat", snapshot.repeat)
                .put("videoEnabled", snapshot.videoEnabled)
            write(queueFile, json)
        }
    }

    fun history(): Map<String, Plays> = synchronized(plays) { HashMap(plays) }

    fun recordPlay(id: String, at: Long) {
        val json = synchronized(plays) {
            plays[id] = Plays((plays[id]?.count ?: 0) + 1, at)
            historyJson()
        }
        writer.execute { write(historyFile, json) }
    }

    /** Waits for pending writes; the service calls it as it dies. */
    fun close() {
        writer.shutdown()
        writer.awaitTermination(3, TimeUnit.SECONDS)
    }

    private fun readHistory() {
        try {
            val json = JSONObject(historyFile.readFully().toString(Charsets.UTF_8))
            for (id in json.keys()) {
                val entry = json.getJSONObject(id)
                plays[id] = Plays(entry.getInt("count"), entry.getLong("lastAt"))
            }
        } catch (_: Exception) {
            // Same as load(): nothing saved yet, or unreadable.
        }
    }

    private fun historyJson() = JSONObject().apply {
        for ((id, entry) in plays) put(id, JSONObject().put("count", entry.count).put("lastAt", entry.lastAt))
    }

    private fun write(file: AtomicFile, json: JSONObject) {
        val stream = file.startWrite()
        try {
            stream.write(json.toString().toByteArray(Charsets.UTF_8))
            file.finishWrite(stream)
        } catch (_: IOException) {
            file.failWrite(stream)
        }
    }
}
