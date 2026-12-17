package com.israeljulio.music.subtitles

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.math.abs

/** Client for LRCLIB (https://lrclib.net), a free source of time-synced lyrics. */
object Lrclib {
    private const val BASE = "https://lrclib.net/api"
    private const val USER_AGENT = "Music Android app (https://github.com)"
    private const val AUDIO_TOLERANCE_MS = 4_000L
    private const val VIDEO_TOLERANCE_MS = 5_000L

    class Match(val cues: List<Cue>, val instrumental: Boolean)

    private val EXTENSION = Regex("""\.(mp3|m4a|flac|wav|ogg|opus|aac|wma|mp4|mkv|webm|avi|mov|3gp)$""", RegexOption.IGNORE_CASE)
    private val NOISE = Regex(
        """\s*[(\[][^)\]]*(official|video|lyric|audio|visuali[sz]er|\bhd\b|4k|remaster)[^)\]]*[)\]]""",
        RegexOption.IGNORE_CASE,
    )
    private val FEATURING = Regex("""\s*[(\[]?\s*\b(feat|ft|featuring)\b\.?\s.*$""", RegexOption.IGNORE_CASE)

    /**
     * `null` when nothing matches. Throws [IOException] (or a JSON error) when the network
     * or the server failed, so the caller does not cache a miss that may be temporary.
     */
    fun find(isVideo: Boolean, title: String, artist: String, album: String, durationMs: Long): Match? {
        var name = clean(title)
        var by = clean(artist)
        // Videos are only worth a lookup when the name looks like "Artist - Song".
        if (isVideo && " - " !in name) return null
        if (by.isEmpty() && " - " in name) {
            by = name.substringBefore(" - ").trim()
            name = name.substringAfter(" - ").trim()
        }
        if (name.isEmpty()) return null
        val tolerance = if (isVideo) VIDEO_TOLERANCE_MS else AUDIO_TOLERANCE_MS

        if (!isVideo && by.isNotEmpty()) {
            val query = "artist_name=${enc(by)}&track_name=${enc(name)}&album_name=${enc(clean(album))}" +
                (if (durationMs > 0) "&duration=${durationMs / 1000}" else "")
            get("$BASE/get?$query")?.let { body -> toMatch(JSONObject(body), durationMs)?.let { return it } }
        }
        val search = if (by.isNotEmpty()) "track_name=${enc(name)}&artist_name=${enc(by)}" else "q=${enc(name)}"
        val body = get("$BASE/search?$search") ?: return null
        val results = JSONArray(body)
        for (i in 0 until results.length()) {
            val record = results.optJSONObject(i) ?: continue
            if (durationMs > 0 && abs(record.optDouble("duration", 0.0) * 1000 - durationMs) > tolerance) continue
            toMatch(record, durationMs)?.let { return it }
        }
        return null
    }

    private fun toMatch(record: JSONObject, durationMs: Long): Match? {
        if (record.optBoolean("instrumental", false)) return Match(emptyList(), true)
        if (record.isNull("syncedLyrics")) return null
        val cues = SubtitleFormats.parseLrc(record.optString("syncedLyrics"), durationMs)
        return if (cues.isEmpty()) null else Match(cues, false)
    }

    /** Strips what people add to file names but that is not part of the song's name. */
    private fun clean(raw: String): String {
        var s = raw.trim().replace('_', ' ')
        s = EXTENSION.replace(s, "")
        s = NOISE.replace(s, "")
        s = FEATURING.replace(s, "")
        return s.replace(Regex("""\s+"""), " ").trim()
    }

    private fun enc(value: String) = URLEncoder.encode(value, "UTF-8")

    /** The body, or `null` for 404 (not found is a normal answer, not a failure). */
    private fun get(url: String): String? {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 8_000
        connection.readTimeout = 8_000
        connection.setRequestProperty("User-Agent", USER_AGENT)
        try {
            val code = connection.responseCode
            if (code == 404) return null
            if (code !in 200..299) throw IOException("HTTP_$code")
            return connection.inputStream.bufferedReader().use { it.readText() }
        } finally {
            connection.disconnect()
        }
    }
}
