package com.israeljulio.music.subtitles

import org.json.JSONArray
import org.json.JSONObject

/** One caption line, shown from [startMs] until [endMs] of the playback. */
data class Cue(val startMs: Long, val endMs: Long, val text: String) {
    fun toJson(): JSONObject = JSONObject().put("startMs", startMs).put("endMs", endMs).put("text", text)

    companion object {
        fun fromJson(json: JSONObject) = Cue(json.getLong("startMs"), json.getLong("endMs"), json.getString("text"))
    }
}

fun List<Cue>.toJsonArray(): JSONArray = JSONArray().also { array -> forEach { array.put(it.toJson()) } }

fun JSONArray.toCues(): List<Cue> = List(length()) { Cue.fromJson(getJSONObject(it)) }
