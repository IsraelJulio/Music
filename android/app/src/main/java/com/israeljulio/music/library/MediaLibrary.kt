package com.israeljulio.music.library

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import org.json.JSONObject
import java.io.File

/** A song or video on the phone. Mirrors `Track` in music.plugin.ts. */
data class Track(
    /** `a<MediaStore id>` for audio, `v<MediaStore id>` for video. */
    val id: String,
    val video: Boolean,
    val title: String,
    val artist: String,
    val album: String,
    val albumId: String,
    val trackNumber: Int,
    val durationMs: Long,
    val path: String,
    val folder: String,
    val addedAt: Long,
    val width: Int,
    val height: Int,
) {
    val uri: Uri get() = MediaLibrary.uri(id)

    /** Both the bridge payload and the persisted form. */
    fun toJson(): JSObject = JSObject()
        .put("id", id)
        .put("kind", if (video) "video" else "audio")
        .put("title", title)
        .put("artist", artist)
        .put("album", album)
        .put("albumId", albumId)
        .put("trackNumber", trackNumber)
        .put("durationMs", durationMs)
        .put("path", path)
        .put("folder", folder)
        .put("addedAt", addedAt)
        .put("width", width)
        .put("height", height)

    companion object {
        fun fromJson(json: JSONObject) = Track(
            id = json.getString("id"),
            video = json.getString("kind") == "video",
            title = json.getString("title"),
            artist = json.getString("artist"),
            album = json.getString("album"),
            albumId = json.getString("albumId"),
            trackNumber = json.getInt("trackNumber"),
            durationMs = json.getLong("durationMs"),
            path = json.getString("path"),
            folder = json.getString("folder"),
            addedAt = json.getLong("addedAt"),
            width = json.getInt("width"),
            height = json.getInt("height"),
        )
    }
}

/** Reads audio and video from MediaStore and keeps the last result, so the plugin can resolve ids. */
class MediaLibrary(private val context: Context) {

    @Volatile
    private var byId: Map<String, Track>? = null

    private val handler = Handler(Looper.getMainLooper())
    private var observer: ContentObserver? = null

    val hasAudio get() = granted(context, AUDIO_PERMISSION)
    /** Full access. Android 14+ may also give only the videos the person picked, see [load]. */
    val hasVideo get() = granted(context, VIDEO_PERMISSION)

    /** Queries MediaStore. Blocking: call it off the main thread. */
    fun load(): List<Track> {
        val tracks = buildList {
            if (hasAudio) addAll(queryAudio())
            if (hasVideo || SELECTED_VIDEO_PERMISSION?.let { granted(context, it) } == true) addAll(queryVideo())
        }
        byId = tracks.associateBy { it.id }
        return tracks
    }

    /** One entry per id, `null` for those not on the phone. Blocking while the library is not loaded. */
    fun find(ids: List<String>): List<Track?> {
        val tracks = byId ?: run {
            load()
            byId!!
        }
        return ids.map { tracks[it] }
    }

    /** Forgets the loaded result, so the next [find] reads MediaStore again. */
    fun invalidate() {
        byId = null
    }

    /** Calls [onChange] once the media index has been quiet for 2 s (a scan fires many events). */
    fun observe(onChange: () -> Unit) {
        val fire = Runnable {
            invalidate()
            onChange()
        }
        val observer = object : ContentObserver(handler) {
            override fun onChange(selfChange: Boolean) {
                handler.removeCallbacks(fire)
                handler.postDelayed(fire, 2_000)
            }
        }
        this.observer = observer
        context.contentResolver.registerContentObserver(AUDIO_URI, true, observer)
        context.contentResolver.registerContentObserver(VIDEO_URI, true, observer)
    }

    fun stopObserving() {
        observer?.let { context.contentResolver.unregisterContentObserver(it) }
        observer = null
        handler.removeCallbacksAndMessages(null)
    }

    @Suppress("DEPRECATION") // DATA is the only way to get the folder; it still works with media permission.
    private fun queryAudio(): List<Track> {
        val projection = arrayOf(
            MediaStore.Audio.Media._ID,
            MediaStore.Audio.Media.TITLE,
            MediaStore.Audio.Media.ARTIST,
            MediaStore.Audio.Media.ALBUM,
            MediaStore.Audio.Media.ALBUM_ID,
            MediaStore.Audio.Media.TRACK,
            MediaStore.Audio.Media.DURATION,
            MediaStore.Audio.Media.DATA,
            MediaStore.Audio.Media.DATE_ADDED,
        )
        return query(AUDIO_URI, projection, "${MediaStore.Audio.Media.IS_MUSIC} != 0 AND ${MediaStore.Audio.Media.DURATION} > 0") { cursor ->
            val path = cursor.getString(7).orEmpty()
            if (isVoiceNote(path)) return@query null
            Track(
                id = "a${cursor.getLong(0)}",
                video = false,
                title = cursor.getString(1).orEmpty(),
                artist = tag(cursor.getString(2)),
                album = tag(cursor.getString(3)),
                albumId = cursor.getLong(4).toString(),
                // Multi-disc albums store the disc in the thousands (2005 = disc 2, track 5).
                trackNumber = cursor.getInt(5) % 1000,
                durationMs = cursor.getLong(6),
                path = path,
                folder = File(path).parentFile?.name.orEmpty(),
                addedAt = cursor.getLong(8),
                width = 0,
                height = 0,
            )
        }
    }

    @Suppress("DEPRECATION") // See queryAudio.
    private fun queryVideo(): List<Track> {
        val projection = listOfNotNull(
            MediaStore.Video.Media._ID,
            MediaStore.Video.Media.DISPLAY_NAME,
            MediaStore.Video.Media.ARTIST,
            MediaStore.Video.Media.ALBUM,
            MediaStore.Video.Media.DURATION,
            MediaStore.Video.Media.DATA,
            MediaStore.Video.Media.DATE_ADDED,
            MediaStore.Video.Media.WIDTH,
            MediaStore.Video.Media.HEIGHT,
            MediaStore.MediaColumns.ORIENTATION.takeIf { Build.VERSION.SDK_INT >= 29 },
        ).toTypedArray()
        return query(VIDEO_URI, projection, "${MediaStore.Video.Media.DURATION} > 0") { cursor ->
            val path = cursor.getString(5).orEmpty()
            if (isVoiceNote(path)) return@query null
            // Phones record upright videos as landscape plus a rotation, and the index keeps the raw size.
            val sideways = cursor.columnCount > 9 && cursor.getInt(9) % 180 != 0
            Track(
                id = "v${cursor.getLong(0)}",
                video = true,
                title = cursor.getString(1).orEmpty().substringBeforeLast('.'),
                artist = tag(cursor.getString(2)),
                album = tag(cursor.getString(3)),
                albumId = "",
                trackNumber = 0,
                durationMs = cursor.getLong(4),
                path = path,
                folder = File(path).parentFile?.name.orEmpty(),
                addedAt = cursor.getLong(6),
                width = cursor.getInt(if (sideways) 8 else 7),
                height = cursor.getInt(if (sideways) 7 else 8),
            )
        }
    }

    private fun query(
        uri: Uri,
        projection: Array<String>,
        selection: String,
        read: (Cursor) -> Track?,
    ): List<Track> {
        val tracks = ArrayList<Track>()
        context.contentResolver.query(uri, projection, selection, null, null)?.use { cursor ->
            while (cursor.moveToNext()) read(cursor)?.let(tracks::add)
        }
        return tracks
    }

    private fun isVoiceNote(path: String) = path.contains("/WhatsApp Voice Notes/")

    private fun tag(value: String?) = if (value == null || value == "<unknown>") "" else value

    companion object {
        private val AUDIO_URI: Uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
        private val VIDEO_URI: Uri = MediaStore.Video.Media.EXTERNAL_CONTENT_URI

        val AUDIO_PERMISSION =
            if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO else Manifest.permission.READ_EXTERNAL_STORAGE
        val VIDEO_PERMISSION =
            if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_VIDEO else Manifest.permission.READ_EXTERNAL_STORAGE

        /** Declared so that a partial choice lasts; without it Android grants full access and takes it back later. */
        val SELECTED_VIDEO_PERMISSION =
            if (Build.VERSION.SDK_INT >= 34) Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED else null

        fun granted(context: Context, permission: String) =
            ContextCompat.checkSelfPermission(context, permission) == PackageManager.PERMISSION_GRANTED

        /** The content:// address of a track id (`a123` or `v45`). */
        fun uri(trackId: String): Uri {
            val base = if (trackId.startsWith('v')) VIDEO_URI else AUDIO_URI
            return ContentUris.withAppendedId(base, trackId.substring(1).toLong())
        }
    }
}
