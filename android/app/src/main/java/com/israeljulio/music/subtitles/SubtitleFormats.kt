package com.israeljulio.music.subtitles

/** Parsers for the subtitle formats found next to media files and in LRCLIB answers. */
object SubtitleFormats {
    // A long gap (instrumental break) must not keep the previous line lit.
    private const val MAX_CUE_MS = 10_000L
    private const val LAST_CUE_MS = 6_000L

    private val LRC_TAG = Regex("""\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?]""")
    private val LRC_OFFSET = Regex("""\[offset:\s*([+-]?\d+)\s*]""", RegexOption.IGNORE_CASE)
    private val WORD_TIMING = Regex("""<\d+:\d{1,2}(?:[.:]\d{1,3})?>""")
    private val TIMING = Regex("""(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})""")
    private val MARKUP = Regex("""<[^>]+>|\{\\[^}]*}""")

    /** Picks the parser by file extension (lrc, srt, vtt); `null` for anything else. */
    fun parseByExtension(extension: String, text: String, durationMs: Long = 0): List<Cue>? = when (extension.lowercase()) {
        "lrc" -> parseLrc(text, durationMs)
        "srt" -> parseTimed(text)
        "vtt" -> parseTimed(text)
        else -> null
    }

    /** Each line ends where the next one starts; empty lines only mark a pause. */
    fun parseLrc(text: String, durationMs: Long = 0): List<Cue> {
        // Per the LRC convention a positive offset makes the lyrics appear earlier.
        val offset = LRC_OFFSET.find(text)?.groupValues?.get(1)?.toLongOrNull() ?: 0L
        val entries = ArrayList<Pair<Long, String>>()
        for (raw in text.lineSequence()) {
            val tags = LRC_TAG.findAll(raw).toList()
            if (tags.isEmpty()) continue // metadata such as [ar:...] or plain text
            val line = raw.substring(tags.last().range.last + 1).let { WORD_TIMING.replace(it, "") }.trim()
            for (tag in tags) {
                val (min, sec, frac) = tag.destructured
                entries.add(maxOf(0L, timeMs(0, min.toLong(), sec.toLong(), frac) - offset) to line)
            }
        }
        entries.sortBy { it.first }
        val cues = ArrayList<Cue>()
        for ((i, entry) in entries.withIndex()) {
            val (start, line) = entry
            if (line.isEmpty()) continue
            val last = start + LAST_CUE_MS
            // Duplicated timestamps must not give zero-length cues.
            val next = entries.subList(i + 1, entries.size).firstOrNull { it.first > start }?.first
            val end = if (next != null) {
                minOf(next, start + MAX_CUE_MS)
            } else {
                if (durationMs > start) minOf(last, durationMs) else last
            }
            cues.add(Cue(start, maxOf(end, start), line))
        }
        return cues
    }

    /** SRT and WebVTT share the "start --> end" block layout; VTT only adds a header and cue ids. */
    fun parseTimed(text: String): List<Cue> {
        val cues = ArrayList<Cue>()
        val blocks = text.replace("\r\n", "\n").replace('\r', '\n').removePrefix("﻿").split(Regex("\n{2,}"))
        for (block in blocks) {
            val lines = block.lines()
            val arrow = lines.indexOfFirst { it.contains("-->") }
            if (arrow < 0) continue
            val times = TIMING.findAll(lines[arrow]).toList()
            if (times.size < 2) continue
            val start = timeOf(times[0])
            val end = timeOf(times[1])
            val body = lines.drop(arrow + 1).joinToString("\n") { MARKUP.replace(it, "").trim() }.trim()
            if (body.isNotEmpty()) cues.add(Cue(start, maxOf(end, start), body))
        }
        return cues.sortedBy { it.startMs }
    }

    private fun timeOf(match: MatchResult): Long {
        val (h, m, s, f) = match.destructured
        return timeMs(if (h.isEmpty()) 0 else h.toLong(), m.toLong(), s.toLong(), f)
    }

    // The fraction's length decides its unit: "5" is 500 ms, "50" is 500 ms, "500" is 500 ms.
    private fun timeMs(hours: Long, minutes: Long, seconds: Long, fraction: String): Long {
        val ms = if (fraction.isEmpty()) 0L else fraction.padEnd(3, '0').take(3).toLong()
        return ((hours * 60 + minutes) * 60 + seconds) * 1000 + ms
    }
}
